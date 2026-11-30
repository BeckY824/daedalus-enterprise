-- 企业版有效沟通二期 · 24 小时内和自己上一条沟通一字不差的标记（2026-12-01，P-沟通-16 ③）：保存沟通时判，有这一行 = 不算有效沟通（不拨钟、不重置额度）。
-- 没有这一行 = 不是重复，所以不回填、迁移里也不许 INSERT。说明见 prisma/schema.prisma 的 EntFollowUpDup。各版本都建这张表；沟通删了随沟通级联。
-- 规矩同 088：只加表、IF NOT EXISTS、每次启动整个重跑。
CREATE TABLE IF NOT EXISTS "EntFollowUpDup" (
    "followUpId" TEXT NOT NULL PRIMARY KEY,
    "prevId" TEXT NOT NULL,
    "at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "EntFollowUpDup_followUpId_fkey" FOREIGN KEY ("followUpId") REFERENCES "FollowUp" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
