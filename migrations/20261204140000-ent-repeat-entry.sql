-- E-850 重复咨询判重改存结构化录入人（说明见 prisma/schema.prisma 的 EntRepeatEntry）：沟通正文不再带「录入人ID」。
-- 规矩同 174：只加表、IF NOT EXISTS、每次启动整个重跑。
CREATE TABLE IF NOT EXISTS "EntRepeatEntry" (
    "followUpId" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "EntRepeatEntry_userId_customerId_createdAt_idx" ON "EntRepeatEntry"("userId", "customerId", "createdAt");
