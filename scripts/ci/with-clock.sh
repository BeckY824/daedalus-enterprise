#!/usr/bin/env bash
# 把整台机器的钟往后拨 N 天跑一条命令，跑完拨回；退出码照传。只许在 GitHub 的一次性机器上用。
#   bash scripts/ci/with-clock.sh <天数|月末> <命令…>
#   环境变量 CLOCK_HOUR（北京几点 0–23，空＝不定点）：拨到 N 天后那天的北京该点整，可以比现在早；不能和「月末」并用
#   月末 = 最近一个月的最后一天伦敦 18 点（北京已是下月 1 号凌晨 2 点）：伦敦和北京差一个月的那 8 小时，按错时区算「这个月 / 下个月」的只在这时红
#         （12-31：拨 40 天全绿的一份用例，跨年那晚红了）
# 为什么拨整台：LD_PRELOAD 只拨得到 node，数据库引擎自动填的时间还是真的，两边差 N 天会整片假红（12-31 试出）。
set -u
days=$1; shift
[ "${GITHUB_ACTIONS:-}" = true ] || { echo "✗ 会改系统时间，只许在 GitHub 的机器上跑"; exit 1; }
sudo timedatectl set-ntp false 2>/dev/null
sudo systemctl stop systemd-timesyncd chrony 2>/dev/null
real=$(date +%s); up=$(cut -d. -f1 /proc/uptime)
hour=${CLOCK_HOUR:-}
if [ -n "$hour" ]; then
  aim=$(bash "$(dirname "$0")/clock-aim.sh" "$days" "$hour" "$real") || exit 1
elif [ "$days" = 月末 ]; then
  first=$(date -u +%Y-%m-01)
  aim=$(($(date -u -d "$first +1 month" +%s) - 21600))
  [ "$aim" -gt $((real + 3600)) ] || aim=$(($(date -u -d "$first +2 month" +%s) - 21600))
else aim=$((real + days * 86400)); fi
# 按开机时长算出此刻的真时间，再拨回去
back() { sudo date -s "@$((real + $(cut -d. -f1 /proc/uptime) - up))" > /dev/null; }
trap back EXIT
# 检查被取消时本脚本会被直接杀掉，来不及拨回，机器就和 GitHub 失去联系、卡住后面的推送：另起一个看门的，本脚本一没就拨回
sudo setsid bash -c "tail --pid=$$ -f /dev/null; date -s \"@\$(($real + \$(cut -d. -f1 /proc/uptime) - $up))\"" > /dev/null 2>&1 < /dev/null &
sudo date -s "@$aim" > /dev/null || { echo "✗ 钟拨不动"; exit 1; }
# 先自检：node 和 SQLite 看到的时间都真的拨过去了，没拨到就别拿绿当结论
AIM_SEC=$aim node --experimental-sqlite -e '
  const { DatabaseSync } = require("node:sqlite");
  const aim = Number(process.env.AIM_SEC) * 1000, js = Date.now();
  const db = Number(new DatabaseSync(":memory:").prepare("select unixepoch() as t").get().t) * 1000;
  console.log("钟拨到", new Date(js).toISOString(), "SQLite", new Date(db).toISOString(), "北京", new Date(js + 8 * 3600e3).toISOString().slice(11, 16));
  if (Math.abs(js - aim) > 3600e3 || Math.abs(db - aim) > 3600e3) { console.error("✗ 钟没拨过去"); process.exit(1); }
' || exit 1
set_up=$(cut -d. -f1 /proc/uptime)
"$@"; rc=$?
# 中途被校时服务拨回去，后半截就没拨到：跑完再核一次，不对就红
now=$(date +%s)
[ "$now" -ge "$aim" ] || { echo "✗ 跑到一半钟被拨回了，这一段不算数"; exit 1; }
# 定点可能把钟往回拨，被校时拨回真时间后反而更晚：再按开机时长核一次，多走少走都不许超过 2 分钟
drift=$((now - aim - ($(cut -d. -f1 /proc/uptime) - set_up)))
[ -z "$hour" ] || [ "${drift#-}" -le 120 ] || { echo "✗ 跑到一半钟被拨走了，这一段不算数"; exit 1; }
exit "$rc"
