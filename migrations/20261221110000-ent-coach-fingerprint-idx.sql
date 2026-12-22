-- T-0747：教练名单开着时，每次提交后的下一次读组织都要读「已结项转手」的轻指纹（coach-scope-closed.ts 现指纹），其中已结束项目那句原来整表扫 Project。这条覆盖索引让它只扫索引。只加索引、幂等。
-- 做成部分索引：条件不含 closedAt 的查询用不上它（schema 写不出部分索引，见 prisma/schema.prisma 的 Project 注释）。
-- 列序不能把 deletedAt 放最前：应用里的查询都带 deletedAt IS NULL，带 closedAt 条件的（数据页结局落段、首页 AI 查单人已结束项目）会拿它当等值前缀改走这条、几万行乱序回表，正式库副本 90 天那句 19–23 -> 52–138 毫秒。
-- deletedAt 放最后只为覆盖；指纹那句写 +"deletedAt" IS NULL，免得没有 stat4 的库改走 Project_deletedAt_idx 逐行回表。
-- 留痕表不加 (kind, at)：按 kind 过滤再连项目表的查询会改走它、按时间乱序回表，正式库副本 124 -> 715 毫秒
CREATE INDEX IF NOT EXISTS "Project_closed_updatedAt_idx" ON "Project"("updatedAt", "closedAt", "deletedAt") WHERE "closedAt" IS NOT NULL;
