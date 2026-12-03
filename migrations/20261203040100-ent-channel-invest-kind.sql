-- 企业版渠道投入分「消耗」「充值」（4.2，2026-12-03）。不拆表，加一列。
-- 老行默认「消耗」：产出比、投入合计和加列前是同一批数。
-- 说明见 prisma/schema.prisma 的 EntChannelInvest.kind。
-- 只放一句 ADD COLUMN（README 第 4 条）。SQLite 没有 ADD COLUMN IF NOT EXISTS，
-- 第二次执行抛 duplicate column name，各 runner 当预期跳过。同文件没有后续语句，不会被连带跳过。
ALTER TABLE "EntChannelInvest" ADD COLUMN "kind" TEXT NOT NULL DEFAULT '消耗';
