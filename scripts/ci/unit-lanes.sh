#!/usr/bin/env bash
# CI 单测一片里分两路并行：界面用例（*.ui.test.ts）在当前目录跑，其他用例复制一份工作目录同时跑。
#   bash scripts/ci/unit-lanes.sh <片号> <测试文件…>
# 为什么要两份目录：用例共用 prisma/test.db、串行、互相清库（vitest.config.ts），同一目录不能并发。
# 只有一类文件时不复制、照原样跑。任一路红，整步红；其他用例那一路的输出放在后面整段打。
# 路数 UNIT_LANES（1–8，默认 2 = 上面这样）。别的值：不分界面 / 其他，按 unit-timing.json 均分成这么多路（unit-shards.mjs --lanes），
# 第一路在当前目录，其余每路各复制一份目录（测试库 prisma/test.db、暂存目录、仓库内的固定路径都跟着分开），系统临时目录也各用各的。
# 卡毫秒数的用例（下面 solo 那几份）不进两路：等两路都跑完，在当前目录单独跑，旁边没有别的用例抢处理器。
# 没跑到不能算绿：清单空着红；每路跑完拿 json 报告对传入的文件，少一份就红；几路实跑合计要等于传入份数。
set -u
n=$1; shift
total=$#
ui=(); rest=(); solo=()
for f in "$@"; do
  case $f in
    tests/perf-85k-market-follow-hide.test.ts) solo+=("$f") ;;
    *.ui.test.ts) ui+=("$f") ;;
    *) rest+=("$f") ;;
  esac
done
lanes=${UNIT_LANES:-2}
case $lanes in
  [1-8]) ;;
  *) echo "✗ UNIT_LANES 只能是 1–8，收到 ${lanes}"; exit 1 ;;
esac
# 能走到这步说明这片该有文件：清单空是分片出了错
[ "$total" -gt 0 ] || { echo "✗ 这片的文件清单是空的"; exit 1; }
echo "这片应跑 ${total} 份：界面 ${#ui[@]}，其他 ${#rest[@]}，独跑 ${#solo[@]}"

# 对报告：传入的每份都要在 testResults 里，实跑份数写进 <报告名>.ran
check_report() { # <报告名> <文件…>
  node - "$@" <<'JS'
const fs = require("node:fs");
const path = require("node:path");
const [name, ...want] = process.argv.slice(2);
let ran;
try {
  ran = JSON.parse(fs.readFileSync(`test-results/${name}.json`, "utf8")).testResults.map((r) => path.relative(process.cwd(), r.name));
} catch {
  console.log(`✗ ${name}：没有可读的 json 报告，传入的 ${want.length} 份不知道跑没跑`);
  process.exit(1);
}
fs.writeFileSync(`test-results/${name}.ran`, String(ran.length));
const missing = want.filter((f) => !ran.includes(f));
if (missing.length || ran.length !== want.length) {
  console.log(`✗ ${name}：传入 ${want.length} 份，实跑 ${ran.length} 份。没跑到的：${missing.join(" ") || "无（实跑里多出了别的文件）"}`);
  process.exit(1);
}
console.log(`${name}：传入 ${want.length} 份，实跑 ${ran.length} 份`);
JS
}
run_lane() { # <报告名> <文件…>（变量名、函数名用英文：老 bash 不认中文名）
  local name=$1; shift
  mkdir -p test-results
  : > "test-results/$name.json"
  echo 0 > "test-results/$name.ran"
  npx vitest run "$@" --reporter=dot --reporter=json --outputFile.json="test-results/$name.json"
  local rc=$?
  check_report "$name" "$@"
  local checked=$?
  [ "$rc" -ne 0 ] && return "$rc"
  return "$checked"
}

here=$(pwd -P)
copy_tree() { # <目标目录>
  [ -e "$1" ] && { echo "✗ $1 已经在了"; exit 1; }
  mkdir "$1" || exit 1
  local e
  for e in "$here"/* "$here"/.[!.]*; do
    [ -e "$e" ] || continue
    [ "${e##*/}" = node_modules ] && continue
    cp -a "$e" "$1/" || exit 1
  done
  # 依赖只做硬链接，不占时间和磁盘
  cp -al "$here/node_modules" "$1/node_modules" || exit 1
}

rc_ui=0; rc_rest=0; rc_solo=0
names=()
rc_lanes=()
if [ "$lanes" -ne 2 ]; then
  parts=()
  mixed=(${ui[@]+"${ui[@]}"} ${rest[@]+"${rest[@]}"})
  if [ ${#mixed[@]} -gt 0 ]; then
    plan=$(node "$here/scripts/ci/unit-shards.mjs" --lanes "$lanes" "${mixed[@]}") || { echo "✗ 分路出错"; exit 1; }
    while IFS= read -r line; do
      [ -n "$line" ] && parts+=("$line")
    done <<< "$plan"
  fi
  # 先全部复制好再开跑：边跑边复制会把第一路正在写的测试库拷过去
  i=1
  while [ "$i" -lt "${#parts[@]}" ]; do
    copy_tree "$here-lane$((i + 1))"
    i=$((i + 1))
  done
  pids=()
  i=1
  while [ "$i" -lt "${#parts[@]}" ]; do
    dir=$here-lane$((i + 1))
    tmp=$(mktemp -d "${TMPDIR:-/tmp}/unit-lane-XXXXXX") || exit 1
    read -ra files <<< "${parts[$i]}"
    echo "第 $((i + 1)) 路：${#files[@]} 个文件（${dir}）"
    ( cd "$dir" && TMPDIR=$tmp run_lane "vitest-timing-$n-l$((i + 1))" "${files[@]}" ) > "$dir.log" 2>&1 &
    pids+=($!)
    i=$((i + 1))
  done
  names=()
  if [ ${#parts[@]} -gt 0 ]; then
    read -ra files <<< "${parts[0]}"
    echo "第 1 路：${#files[@]} 个文件（本目录）"
    run_lane "vitest-timing-$n" "${files[@]}"; rc_lanes+=($?)
    names+=("vitest-timing-$n")
  fi
  i=1
  while [ "$i" -lt "${#parts[@]}" ]; do
    dir=$here-lane$((i + 1))
    name=vitest-timing-$n-l$((i + 1))
    wait "${pids[$((i - 1))]}"; rc=$?
    rc_lanes+=("$rc")
    echo "===== 第 $((i + 1)) 路（退出码 ${rc}） ====="
    cat "$dir.log"
    mkdir -p "$here/test-results"
    cp "$dir/test-results/$name.json" "$dir/test-results/$name.ran" "$here/test-results/" || echo "（那一路没有耗时报告）"
    names+=("$name")
    i=$((i + 1))
  done
elif [ ${#ui[@]} -gt 0 ] && [ ${#rest[@]} -gt 0 ]; then
  two=$here-lane2
  copy_tree "$two"

  echo "两路并行：界面 ${#ui[@]} 个文件（本目录），其他 ${#rest[@]} 个文件（${two}）"
  ( cd "$two" && run_lane "vitest-timing-$n-b" "${rest[@]}" ) > "$two.log" 2>&1 &
  other=$!
  run_lane "vitest-timing-$n" "${ui[@]}"; rc_ui=$?
  wait "$other"; rc_rest=$?
  echo "===== 其他用例那一路（退出码 ${rc_rest}） ====="
  cat "$two.log"
  mkdir -p "$here/test-results"
  cp "$two/test-results/vitest-timing-$n-b.json" "$two/test-results/vitest-timing-$n-b.ran" "$here/test-results/" || echo "（那一路没有耗时报告）"
  names=("vitest-timing-$n" "vitest-timing-$n-b")
elif [ ${#ui[@]} -gt 0 ]; then
  echo "其他用例这一路 0 份"
  run_lane "vitest-timing-$n" "${ui[@]}"; rc_ui=$?
  names=("vitest-timing-$n")
elif [ ${#rest[@]} -gt 0 ]; then
  echo "界面这一路 0 份"
  run_lane "vitest-timing-$n" "${rest[@]}"; rc_rest=$?
  names=("vitest-timing-$n")
else
  echo "界面和其他两路都是 0 份"
fi
if [ ${#solo[@]} -gt 0 ]; then
  echo "===== 独跑（两路都结束后） ====="
  run_lane "vitest-timing-$n-c" "${solo[@]}"; rc_solo=$?
  names+=("vitest-timing-$n-c")
fi

sum=0
for name in "${names[@]}"; do
  got=$(cat "$here/test-results/$name.ran" 2>/dev/null)
  sum=$(( sum + ${got:-0} ))
done
if [ "$lanes" -ne 2 ]; then
  echo "退出码：各路 ${rc_lanes[*]-无}，独跑 ${rc_solo}；实跑合计 ${sum} / 应跑 ${total}"
  for rc in ${rc_lanes[@]+"${rc_lanes[@]}"}; do
    [ "$rc" -eq 0 ] || rc_rest=$rc
  done
else
  echo "退出码：界面 ${rc_ui}，其他 ${rc_rest}，独跑 ${rc_solo}；实跑合计 ${sum} / 应跑 ${total}"
fi
[ "$sum" -eq "$total" ] || { echo "✗ 实跑合计和应跑份数不等"; exit 1; }
[ "$rc_ui" -eq 0 ] && [ "$rc_rest" -eq 0 ] && [ "$rc_solo" -eq 0 ]
