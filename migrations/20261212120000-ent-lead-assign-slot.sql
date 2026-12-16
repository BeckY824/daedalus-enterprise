-- 分配记录记分配那一刻的时段（2026-12-12，E-1141 / E-1243 / E-1240：夜间、休息日接到的线索占额度、不占轮次）。
-- 日常 / 夜间 / 休息日，分配时记下、不事后按日历推；老行默认「日常」，行为不变。说明见 prisma/schema.prisma 的 EntLeadAssign.slot。
-- 只放 ADD COLUMN（README 第 4 条）。
ALTER TABLE "EntLeadAssign" ADD COLUMN "slot" TEXT NOT NULL DEFAULT '日常';
