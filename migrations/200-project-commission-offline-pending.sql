-- commissionOfflinePendingAt：「待判定」标记时刻（E-566，三态：无 / 待判定 / 提成已线下结清；和 SettledAt 互斥，空 = 没打）。
-- 待判定的项目底价照填、不固定实际提成；结局推到交付结清时提醒销售管理选「线下已结清」或「系统算」。
-- 单独一个文件只放 ADD COLUMN（README 第 4 条）：不能追加在线下结清那个文件（原 196，现 20261203100000）里，跑过旧版的库第一句 duplicate 被吞后同文件后面整句跳过。
ALTER TABLE "Project" ADD COLUMN "commissionOfflinePendingAt" DATETIME;
