#!/usr/bin/env bash
# 部署包内容检查：包里的应用目录（部署脚本的 <包>/app）必须带着发票识别要的两个线程文件，少了就报错停下。
# 用法：check-pkg.sh <包里的应用目录>。0 = 齐；非 0 = 缺（缺哪个写在 stderr）。部署脚本打完包、传出去之前调一次。
set -u
APP="${1:-}"
[[ -n "$APP" && -d "$APP" ]] || { echo "用法：check-pkg.sh <包里的应用目录>（目录不存在：${APP:-空}）" >&2; exit 2; }
missing=0
for f in ocr-server/pdf-worker.mjs ocr-server/worker.mjs; do
  if [[ ! -s "$APP/$f" ]]; then echo "包里没有 ${f}（发票 / 名片识别要它；先在构建目录跑 node scripts/build-ocr.mjs 再打包）" >&2; missing=1; fi
done
exit $missing
