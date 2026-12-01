-- 跟进计划从谁手里接手带来（2026-12-01，客户 E-597 四.3）：同 195，说明见 prisma/schema.prisma 的 FollowPlan.carriedFrom。
-- 和 195 分开放：一个文件只放一句 ADD COLUMN（README 第 4 条，一句抛了同文件后面的全跳过）
ALTER TABLE "FollowPlan" ADD COLUMN "carriedFrom" TEXT;
