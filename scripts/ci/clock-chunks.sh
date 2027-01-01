#!/usr/bin/env bash
# 拨钟跑一批单测，切成小段：每段拨过去跑、拨回来歇一会儿再跑下一段。
#   bash scripts/ci/clock-chunks.sh <天数|月末> <名字> <测试文件…>
#   环境变量 CLOCK_HOUR（北京几点，见 with-clock.sh）：每一段开跑前都重新定到这个点
# 只拨 40 天这一档常用；拨 400 天切了段照样有机器失联（12-31），别拿它当结论。
# 为什么切段：钟拨出去几百天，GitHub 的证书在这台机器看来全过期，跑测试的机器和 GitHub 断了联系；一口气跑久了，
# 那台就再也接不上，停不掉也不报错（12-31：拨 400 天有 3 台这样卡死）。每段估 5 分钟内，超过 13 分钟直接算红；
# 单份就估 9 分钟以上的自成一段，时限放到 25 分钟（01-01：ent-project-detail 一份要 14–17 分钟，被 13 分钟掐断，怎么重跑都红）。
set -u
days=$1; name=$2; shift 2
# 钟点填错一开始就退，不照旧跑
[ -z "${CLOCK_HOUR:-}" ] || bash "$(dirname "$0")/clock-aim.sh" "$days" "$CLOCK_HOUR" 0 > /dev/null || exit 1
[ $# -gt 0 ] || { echo "这一份没有要跑的文件"; exit 0; }
list=$(mktemp)
node - "$@" > "$list" <<'JS' || exit 1
const t = JSON.parse(require("node:fs").readFileSync("scripts/ci/unit-timing.json", "utf8")).秒;
const LIMIT = 300, chunks = [];
const secs = (f) => (typeof t[f] === "number" ? t[f] : f.endsWith(".ui.test.ts") ? 60 : 8) + 2;
// 界面和其他两路并行，各自不超过 5 分钟；没登记过耗时的界面用例按 60 秒、其他按 8 秒算
for (const f of process.argv.slice(2).sort((a, b) => secs(b) - secs(a))) {
  const lane = f.endsWith(".ui.test.ts") ? 0 : 1;
  let c = chunks.find((x) => x.s[lane] + secs(f) <= LIMIT);
  if (!c) chunks.push((c = { s: [0, 0], f: [] }));
  c.s[lane] += secs(f);
  c.f.push(f);
}
for (const c of chunks) console.log(Math.max(...c.s) > 540 ? 1500 : 780, c.f.join(" ")); // 每行开头是这段的时限（秒）
JS
mapfile -t chunks < "$list"
total=${#chunks[@]}; bad=0
[ "$(wc -w < "$list")" -eq $(($# + total)) ] || { echo "✗ 切段后份数对不上"; exit 1; }
for ((i = 1; i <= total; i++)); do
  read -r cap rest <<< "${chunks[i-1]}"
  read -r -a files <<< "$rest"
  [ "$i" -gt 1 ] && sleep 75 # 让这台机器用真时间和 GitHub 重新接上
  echo "===== 第 $i / $total 段（${#files[@]} 份） ====="
  rm -rf "$PWD-lane2" "$PWD-lane2.log"
  bash scripts/ci/with-clock.sh "$days" timeout -k 20 "$cap" bash scripts/ci/unit-lanes.sh "$name-$i" "${files[@]}"
  rc=$?
  [ "$rc" -eq 124 ] && echo "✗ 第 $i 段超过 $((cap / 60)) 分钟"
  [ "$rc" -eq 0 ] || bad=1
done
[ "$bad" -eq 0 ] && echo "共 $total 段，全绿" || echo "共 $total 段，有红"
exit "$bad"
