-- 企业版有效沟通二期 · E-562 客户待定的 4 个入口带出的沟通标记（2026-12-01，口径 2）：有这一行 = 这条沟通永远不记「不算有效沟通」（EntFollowUpInvalid）。
-- 没有这一行 = 照常判，所以迁移里不回填、不许 INSERT。说明见 prisma/schema.prisma 的 EntFollowUpP2Pending。各版本都建这张表；沟通删了随沟通级联。
-- 规矩同 088 / 193 / 194：只加表、IF NOT EXISTS、每次启动整个重跑。
CREATE TABLE IF NOT EXISTS "EntFollowUpP2Pending" (
    "followUpId" TEXT NOT NULL PRIMARY KEY,
    "entry" TEXT,
    "at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "EntFollowUpP2Pending_followUpId_fkey" FOREIGN KEY ("followUpId") REFERENCES "FollowUp" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
