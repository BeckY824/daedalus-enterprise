#!/usr/bin/env bash
# 把整台机器的钟往后拨 N 天跑一条命令，跑完拨回；退出码照传。只许在 GitHub 的一次性机器上用。
#   bash scripts/ci/with-clock.sh <天数> <命令…>
# 为什么拨整台：LD_PRELOAD 只拨得到 node，数据库引擎自动填的时间还是真的，两边差 N 天会整片假红（12-31 试出）。
set -u
days=$1; shift
[ "${GITHUB_ACTIONS:-}" = true ] || { echo "✗ 会改系统时间，只许在 GitHub 的机器上跑"; exit 1; }
sudo timedatectl set-ntp false 2>/dev/null
sudo systemctl stop systemd-timesyncd chrony 2>/dev/null
real=$(date +%s); up=$(cut -d. -f1 /proc/uptime)
# 按开机时长算出此刻的真时间，再拨回去
back() { sudo date -s "@$((real + $(cut -d. -f1 /proc/uptime) - up))" > /dev/null; }
trap back EXIT
# 检查被取消时本脚本会被直接杀掉，来不及拨回，机器就和 GitHub 失去联系、卡住后面的推送：另起一个看门的，本脚本一没就拨回
sudo setsid bash -c "tail --pid=$$ -f /dev/null; date -s \"@\$(($real + \$(cut -d. -f1 /proc/uptime) - $up))\"" > /dev/null 2>&1 < /dev/null &
sudo date -s "@$((real + days * 86400))" > /dev/null || { echo "✗ 钟拨不动"; exit 1; }
# 先自检：node 和 SQLite 看到的时间都真的拨过去了，没拨到就别拿绿当结论
AIM_SEC=$((real + days * 86400)) node --experimental-sqlite -e '
  const { DatabaseSync } = require("node:sqlite");
  const aim = Number(process.env.AIM_SEC) * 1000, js = Date.now();
  const db = Number(new DatabaseSync(":memory:").prepare("select unixepoch() as t").get().t) * 1000;
  console.log("钟拨到", new Date(js).toISOString(), "SQLite", new Date(db).toISOString());
  if (Math.abs(js - aim) > 3600e3 || Math.abs(db - aim) > 3600e3) { console.error("✗ 钟没拨过去"); process.exit(1); }
' || exit 1
"$@"; rc=$?
# 中途被校时服务拨回去，后半截就没拨到：跑完再核一次，不对就红
[ "$(date +%s)" -ge $((real + days * 86400)) ] || { echo "✗ 跑到一半钟被拨回了，这一段不算数"; exit 1; }
exit "$rc"
