-- 企业版冷项目 180 天三选一（2026-12-06，客户 E-908；机制表 M-公海-22）：负责人选「继续跟」= 第 210 天顺延 30 天，最多 3 次。
-- deferCount：已顺延几次，默认 0；第 n 次三选一卡在 180+30n 天出、推条线总管理在 210+30n 天（n 满 3 不再出卡）。
-- 说明见 prisma/schema.prisma 的 EntProjectCold.deferCount、lib/enterprise/cold-project-choice.ts。只放 ADD COLUMN（README 第 4 条）。
-- 回滚：不需要删列。把代码退回上一版即不再读它（列留着无害）；要清零次数可 UPDATE "EntProjectCold" SET "deferCount" = 0。
ALTER TABLE "EntProjectCold" ADD COLUMN "deferCount" INTEGER NOT NULL DEFAULT 0;
