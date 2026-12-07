#!/usr/bin/env sh
# 12-07：同一副本里已有 vitest / 另一个 pre-push 在跑就拦下（并发全套会互相抢库、抢内存）。
# 用法：hooks/busy-check.sh <副本目录>；有在跑的打印原因并 exit 1，没有 exit 0。
# 判断：ps 命令行含「本副本路径」且是 vitest 或 hooks/pre-push；排除自己和祖先进程（git push 等）。
# 测试用：BUSY_CHECK_PS_FILE=文件 代替 ps 输出（每行「pid 命令行」）。
HERE=${1:-$(pwd -P)}
SELF=$$
# 祖先链（含自己）
SKIP=" $SELF "
p=$SELF
while [ -n "$p" ] && [ "$p" -gt 1 ] 2>/dev/null; do
  p=$(ps -o ppid= -p "$p" 2>/dev/null | tr -d ' ')
  [ -n "$p" ] && SKIP="$SKIP$p "
done
if [ -n "$BUSY_CHECK_PS_FILE" ]; then LIST=$(cat "$BUSY_CHECK_PS_FILE"); else LIST=$(ps -axo pid=,command=); fi
HIT=$(printf '%s\n' "$LIST" | awk -v here="$HERE" -v skip="$SKIP" '
  { pid=$1; if (index(skip, " " pid " ")) next
    if (index($0, here "/") == 0 && index($0, here " ") == 0) next
    if ($0 ~ /vitest/ || $0 ~ /hooks\/pre-push/) print }' | grep -v 'busy-check' | head -5)
if [ -n "$HIT" ]; then
  echo "✗ 预推送：本副本（$HERE）已有 vitest / 另一个 pre-push 在跑，先等它结束再推（并发会抢库、抢内存）：" >&2
  printf '%s\n' "$HIT" | cut -c1-160 >&2
  exit 1
fi
exit 0
