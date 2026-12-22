#!/usr/bin/env bash
# 开通脚本冒烟（2.1）：空库建表 → ent-provision → 临时 next 实例 → 登录页 200 → 总管理账号登录成功 → 再跑一次 ent-provision 报「已开通」。
# 在实例代码目录根跑（3704 / 新服务器复跑同一份）。口令只走环境变量，不进命令行、不打印。
#
#   read -rs ENT_PROVISION_PASSWORD && export ENT_PROVISION_PASSWORD   # 先交互输入，不进命令行；冒烟别用客户真实初始口令
#   bash scripts/ent-provision-smoke.sh [--dir <工作目录>] [--port 3790] [--org 冒烟甲] [--admin boss] [--license <授权文件>] [--mode dev|start]
#     --dir     放空库的目录（必须是空的或不存在；默认 $TMPDIR 下新建）。库文件 <dir>/crm.db
#     --mode    start = 用现成的 .next 构建（next start，要先 build）；dev = next dev（不用先构建，慢一些）；默认有 .next/BUILD_ID 用 start，否则 dev
# 退出码：0 全过；1 某一步没过；2 用法不对。只按自己起的 pid 停进程。
set -euo pipefail
DIR="" PORT=3790 ORG="冒烟甲" ADMIN="boss" LIC="" MODE=""
while [ $# -gt 0 ]; do
  case "$1" in
    --dir) DIR="$2"; shift 2 ;; --port) PORT="$2"; shift 2 ;; --org) ORG="$2"; shift 2 ;;
    --admin) ADMIN="$2"; shift 2 ;; --license) LIC="$2"; shift 2 ;; --mode) MODE="$2"; shift 2 ;;
    *) echo "不认识的参数 $1" >&2; exit 2 ;;
  esac
done
[ -n "${ENT_PROVISION_PASSWORD:-}" ] || { echo "要设环境变量 ENT_PROVISION_PASSWORD" >&2; exit 2; }
ROOT="$(cd "$(dirname "$0")/.." && pwd)"; cd "$ROOT"
TMPD=0
if [ -z "$DIR" ]; then DIR="$(mktemp -d "${TMPDIR:-/tmp}/ent-prov.XXXXXX")"; TMPD=1; fi
mkdir -p "$DIR"; [ -z "$(ls -A "$DIR")" ] || { echo "$DIR 不是空目录，换一个（本脚本只在空库上跑）" >&2; exit 1; }
[ -n "${MODE}" ] || { if [ -f .next/BUILD_ID ]; then MODE=start; else MODE=dev; fi; }
export DATABASE_URL="file:$DIR/crm.db" CRM_ENTERPRISE=1 COOKIE_SECURE=false
# 冒烟不用任何真实第三方账号（开通脚本会要求核对指纹）
for v in $(compgen -e | grep -E '^ENT_(TENCENT|DINGTALK|FEISHU)_' || true); do unset "$v"; done
export AUTH_SECRET="${AUTH_SECRET:-smoke-$(openssl rand -hex 16)}"
URL="http://127.0.0.1:${PORT}"
say() { printf '▶ %s\n' "$*"; }
ok() { printf '✅ %s\n' "$*"; }
fail() { printf '❌ %s\n' "$*" >&2; exit 1; }
PID=""
cleanup() { rc=$?; if [ -n "$PID" ]; then kill "$PID" 2>/dev/null || true; fi; if [ "$TMPD" = 1 ]; then rm -rf "$DIR"; fi; exit "${rc}"; }
trap cleanup EXIT

say "1. 空库建表（prisma migrate diff → schema.sql，和 ent-deploy 首装同一做法）"
CHECKPOINT_DISABLE=1 node_modules/.bin/prisma migrate diff --from-empty --to-schema-datamodel prisma/schema.prisma --script > "$DIR/schema.sql"
node --experimental-sqlite -e "const {DatabaseSync}=require('node:sqlite');const fs=require('node:fs');const d=new DatabaseSync(process.argv[1]);d.exec(fs.readFileSync(process.argv[2],'utf8'));d.close()" "$DIR/crm.db" "$DIR/schema.sql" 2>/dev/null
ok "库已建：$DIR/crm.db"

say "2. ent-provision（第一次）"
ARGS=(--org "$ORG" --admin "${ADMIN}")
if [ -n "$LIC" ]; then ARGS+=(--license "$LIC"); fi
rc=0; npx tsx scripts/ent-provision.ts "${ARGS[@]}" || rc=$?
[ "${rc}" = 0 ] || fail "第一次开通退出码 ${rc}（要 0）"
ok "开通成功（退出码 0）"

say "3. 起临时 next 实例（${MODE}，端口 ${PORT}）"
if [ "${MODE}" = start ]; then env -u ENT_PROVISION_PASSWORD npx next start -p "${PORT}" -H 127.0.0.1 >"$DIR/next.log" 2>&1 & else env -u ENT_PROVISION_PASSWORD npx next dev -p "${PORT}" -H 127.0.0.1 >"$DIR/next.log" 2>&1 & fi
PID=$!
# 等端口起来：curl 自己重试（不写等待循环）
curl -s -o /dev/null --retry 90 --retry-delay 2 --retry-connrefused --retry-all-errors --max-time 120 "$URL/login" || { tail -20 "$DIR/next.log" >&2; fail "next 没起来"; }
code="$(curl -s -o "$DIR/login.html" -w '%{http_code}' --max-time 120 "$URL/login")"
[ "${code}" = 200 ] || fail "登录页 HTTP ${code}（要 200）"
ok "登录页 200"

say "4. 总管理账号登录（server action，和 deploy/enterprise/tools/smoke.sh 同一条路）"
JAR="$DIR/jar"; : > "$JAR"
MAN=""; if [ -f .next/server/server-reference-manifest.json ]; then MAN=.next/server/server-reference-manifest.json; fi
ID=""
for c in $(grep -o '/_next/static/chunks/[^"\\]*\.js' "$DIR/login.html" | sort -u); do
  body="$(curl -s "$URL$c")"
  ID="$(printf '%s' "$body" | grep -o 'createServerReference)("[0-9a-f]\{40,\}",[^)]*,"login")' | head -1 | cut -d'"' -f2 || true)"
  if [ -z "$ID" ]; then ID="$(printf '%s' "$body" | grep -o '"[0-9a-f]\{40,\}":{"name":"login"}' | head -1 | cut -d'"' -f2 || true)"; fi
  if [ -n "$ID" ]; then break; fi
done
if [ -z "$ID" ] && [ -n "$MAN" ]; then
  ID="$(awk -v want=login '/^    "[0-9a-f]+": \{/ { gsub(/[" :{]/, ""); cur=$0 } /"exportedName":/ { v=$0; sub(/.*"exportedName": "/,"",v); sub(/".*/,"",v); if (v==want && cur!="") { print cur; exit } }' "$MAN")"
fi
[ -n "$ID" ] || fail "找不到登录 action（试试 --mode start）"
js() { printf '%s' "$1" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g'; }
code="$(printf '["%s","%s"]' "$(js "${ADMIN}")" "$(js "$ENT_PROVISION_PASSWORD")" | curl -sS --max-time 60 -o "$DIR/resp" -w '%{http_code}' -b "$JAR" -c "$JAR" -X POST "$URL/login" -H "Next-Action: $ID" -H 'Accept: text/x-component' -H 'Content-Type: text/plain;charset=UTF-8' -H "Origin: $URL" --data-binary @-)"
{ [ "${code}" = 200 ] && grep -q '"ok":true' "$DIR/resp"; } || fail "总管理账号 ${ADMIN} 登录失败（HTTP ${code}）"
grep -q crm_session "$JAR" || fail "登录返回成功但没拿到会话 cookie"
ok "总管理账号 ${ADMIN} 登录成功"

say "5. ent-provision（第二次，要报已开通）"
rc=0; npx tsx scripts/ent-provision.ts "${ARGS[@]}" || rc=$?
[ "${rc}" = 3 ] || fail "第二次退出码 ${rc}（要 3 = 已开通）"
ok "第二次报「已开通」（退出码 3）"
echo "冒烟通过：开通 → 登录页 200 → 总管理登录 → 重跑已开通"
