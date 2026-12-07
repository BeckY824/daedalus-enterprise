#!/usr/bin/env sh
# 12-07：同一副本里已有 vitest / 另一个 pre-push 在跑就拦下（并发全套会互相抢库、抢内存）。
# 用法：hooks/busy-check.sh <副本目录>；有在跑的打印原因并 exit 1，没有 exit 0。
# 判断：ps 命令行含「本副本路径」且是 vitest 或 hooks/pre-push；且是在「执行」它（解释器 + hooks/pre-push，或直接以它开头）；排除自己和祖先进程（git push 等）。
# 相对路径：git 以 hooksPath=hooks 调钩子时命令行是相对的 hooks/pre-push，此时按进程 cwd 等于本副本根判断
#   （macOS：lsof -a -p <pid> -d cwd -Fn；取不到 cwd 就只认绝对路径）。
# BUSY_CHECK_SKIP=1 直接放行（确认没有真在跑、只是误判时用）。
# 测试用：BUSY_CHECK_PS_FILE=文件 代替 ps 输出（每行「pid 命令行」）；BUSY_CHECK_CWD_FILE=文件 代替 lsof（每行「pid 目录」）。
[ "$BUSY_CHECK_SKIP" = "1" ] && exit 0
HERE=${1:-$(pwd -P)}
SELF=$$
# 只认「执行」pre-push 的进程：命令行以 hooks/pre-push 开头，或解释器（sh/bash/zsh/dash，可带选项）后面直接跟它；
# vim hooks/pre-push、grep hooks/pre-push 之类不算。
PREPUSH_RE='^ *[0-9]+ +(([^ ]*/)?(sh|bash|zsh|dash)( +-[^ ]+)* +)?[^ ]*hooks/pre-push( |$)'
# 祖先链（含自己）
SKIP=" $SELF "
p=$SELF
while [ -n "$p" ] && [ "$p" -gt 1 ] 2>/dev/null; do
  p=$(ps -o ppid= -p "$p" 2>/dev/null | tr -d ' ')
  [ -n "$p" ] && SKIP="$SKIP$p "
done
if [ -n "$BUSY_CHECK_PS_FILE" ]; then LIST=$(cat "$BUSY_CHECK_PS_FILE"); else LIST=$(ps -axo pid=,command=); fi
HIT=$(printf '%s\n' "$LIST" | awk -v here="$HERE" -v skip="$SKIP" -v PP="$PREPUSH_RE" '
  { pid=$1; if (index(skip, " " pid " ")) next
    if (index($0, here "/") == 0 && index($0, here " ") == 0) next
    if ($0 ~ /vitest/ || $0 ~ PP) print }' | grep -v 'busy-check' | head -5)
if [ -z "$HIT" ]; then
  # 相对路径的 hooks/pre-push：不含本副本路径，按 cwd 判断
  for pid in $(printf '%s\n' "$LIST" | awk -v skip="$SKIP" -v PP="$PREPUSH_RE" '
    { if (index(skip, " " $1 " ")) next
      if ($0 ~ PP && $0 !~ /busy-check/) print $1 }'); do
    if [ -n "$BUSY_CHECK_CWD_FILE" ]; then
      cwd=$(awk -v p="$pid" '$1 == p { print $2 }' "$BUSY_CHECK_CWD_FILE")
    else
      cwd=$(lsof -a -p "$pid" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p' | head -1)
    fi
    if [ -n "$cwd" ] && [ "$cwd" = "$HERE" ]; then
      HIT=$(printf '%s\n' "$LIST" | awk -v p="$pid" '$1 == p' | head -1)
      break
    fi
  done
fi
if [ -n "$HIT" ]; then
  echo "✗ 预推送：本副本（${HERE}）已有 vitest / 另一个 pre-push 在跑，先等它结束再推（并发会抢库、抢内存）：" >&2
  printf '%s\n' "$HIT" | cut -c1-160 >&2
  exit 1
fi
exit 0
