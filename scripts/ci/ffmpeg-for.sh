#!/usr/bin/env bash
# 这批单测里有要真 ffmpeg 的（引了 tests/helpers/ffmpeg），就装 ubuntu 自带的包；没有就什么都不做。只给 GitHub 的机器用。
#   bash scripts/ci/ffmpeg-for.sh <测试文件…>
# 按文件内容认，不写死片号。要在拨钟之前跑：钟拨走了 apt 会认为软件源过期。
set -u
[ $# -gt 0 ] && grep -qsE 'helpers/ffmpeg"' "$@" || { echo "这批没有要 ffmpeg 的用例"; exit 0; }
have() { command -v ffmpeg > /dev/null && command -v ffprobe > /dev/null; }
have && { echo "ffmpeg 已经有了"; exit 0; }
for i in 1 2 3; do
  # 先直接装（前面装浏览器那步刚更新过软件源）；不成再更新一次
  { [ "$i" = 1 ] || sudo apt-get update -q; } && sudo apt-get install -y -q --no-install-recommends ffmpeg && break
  [ "$i" = 3 ] || { echo "ffmpeg 第 $i 次没装上，15 秒后重试"; sleep 15; }
done
have || { echo "✗ ffmpeg 装不上：这批里有录音用例，不能跳过着跑。看上面 apt 的报错，多半是软件源一时连不上，重跑这一片"; exit 1; }
