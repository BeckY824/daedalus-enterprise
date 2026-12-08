-- 企业版冷项目三选一（2026-12-06，客户 E-908；机制表 M-公海-22；12-08 按 E-989 改节奏：43 天起三选一，选「继续跟」顺延 30 天，最多 3 次）。
-- deferCount：已顺延几次，默认 0；第 n 次三选一卡在 43+30n 天出（n 满 3 仍出卡，只剩结束 / 放回）。列含义不变，已写入的值不动。
-- 说明见 prisma/schema.prisma 的 EntProjectCold.deferCount、lib/enterprise/cold-project-choice.ts。只放 ADD COLUMN（README 第 4 条）。
-- 回滚：不需要删列。把代码退回上一版即不再读它（列留着无害）；要清零次数可 UPDATE "EntProjectCold" SET "deferCount" = 0。
ALTER TABLE "EntProjectCold" ADD COLUMN "deferCount" INTEGER NOT NULL DEFAULT 0;
