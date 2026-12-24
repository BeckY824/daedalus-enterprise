#!/usr/bin/env bash
# CI 单测一片里分两路并行：界面用例（*.ui.test.ts）在当前目录跑，其他用例复制一份工作目录同时跑。
#   bash scripts/ci/unit-lanes.sh <片号> <测试文件…>
# 为什么要两份目录：用例共用 prisma/test.db、串行、互相清库（vitest.config.ts），同一目录不能并发。
# 只有一类文件时不复制、照原样跑。任一路红，整步红；其他用例那一路的输出放在后面整段打。
set -u
n=$1; shift
ui=(); rest=()
for f in "$@"; do
  case $f in *.ui.test.ts) ui+=("$f") ;; *) rest+=("$f") ;; esac
done
# 文件清单空着时 vitest 会跑全部：这里直接停
[ $(( ${#ui[@]} + ${#rest[@]} )) -gt 0 ] || { echo "这片没有文件"; exit 0; }
run_lane() { # <报告名> <文件…>（变量名、函数名用英文：老 bash 不认中文名）
  local name=$1; shift
  npx vitest run "$@" --passWithNoTests --reporter=dot --reporter=json --outputFile.json="test-results/$name.json"
}
if [ ${#ui[@]} -eq 0 ]; then run_lane "vitest-timing-$n" "${rest[@]}"; exit; fi
if [ ${#rest[@]} -eq 0 ]; then run_lane "vitest-timing-$n" "${ui[@]}"; exit; fi

here=$(pwd -P)
two=$here-lane2
[ -e "$two" ] && { echo "✗ $two 已经在了"; exit 1; }
mkdir "$two" || exit 1
for e in "$here"/* "$here"/.[!.]*; do
  [ -e "$e" ] || continue
  [ "${e##*/}" = node_modules ] && continue
  cp -a "$e" "$two/" || exit 1
done
# 依赖只做硬链接，不占时间和磁盘
cp -al "$here/node_modules" "$two/node_modules" || exit 1

echo "两路并行：界面 ${#ui[@]} 个文件（本目录），其他 ${#rest[@]} 个文件（${two}）"
( cd "$two" && run_lane "vitest-timing-$n-b" "${rest[@]}" ) > "$two.log" 2>&1 &
other=$!
run_lane "vitest-timing-$n" "${ui[@]}"; rc_ui=$?
wait "$other"; rc_rest=$?
echo "===== 其他用例那一路（退出码 ${rc_rest}） ====="
cat "$two.log"
mkdir -p "$here/test-results"
cp "$two/test-results/vitest-timing-$n-b.json" "$here/test-results/" || echo "（那一路没有耗时报告）"
echo "界面那一路退出码 ${rc_ui}，其他那一路退出码 $rc_rest"
[ "$rc_ui" -eq 0 ] && [ "$rc_rest" -eq 0 ]
