-- 企业版冷项目三选一（1213A-cold180，客户 E-908 / E-989；机制表 M-公海-22）：负责人选「继续跟」= 下一次三选一顺延 30 天，最多 3 次。
-- deferCount：已顺延几次，默认 0；deferNext：下一次出卡的没动静天数（选那天的没动静天数 + 30，空 = 没选过）；说明见 prisma/schema.prisma 的 EntProjectCold.deferCount、lib/enterprise/cold-choice.ts。只放 ADD COLUMN（两列）。
-- 回滚：不需要删列。代码退回上一版即不再读它（列留着无害）；要清零次数可 UPDATE "EntProjectCold" SET "deferCount" = 0, "deferNext" = NULL。
ALTER TABLE "EntProjectCold" ADD COLUMN "deferCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "EntProjectCold" ADD COLUMN "deferNext" INTEGER;
