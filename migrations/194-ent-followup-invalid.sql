-- 企业版有效沟通二期 · 「这条沟通不算有效沟通」的标记（2026-12-01，P-沟通-16 统计分列）：保存 / 改内容时判，有这一行 = 不算有效沟通（只给统计数数用）。
-- 没有这一行 = 有效或没判过，所以迁移里不回填、不许 INSERT（存量走 scripts/ent-meaningless-invalid-backfill.ts，正式库另走流程）。说明见 prisma/schema.prisma 的 EntFollowUpInvalid。
-- 规矩同 088 / 193：只加表、IF NOT EXISTS、每次启动整个重跑。沟通删了随沟通级联。
CREATE TABLE IF NOT EXISTS "EntFollowUpInvalid" (
    "followUpId" TEXT NOT NULL PRIMARY KEY,
    "reason" TEXT NOT NULL,
    "at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "EntFollowUpInvalid_followUpId_fkey" FOREIGN KEY ("followUpId") REFERENCES "FollowUp" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
