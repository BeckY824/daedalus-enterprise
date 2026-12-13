-- 企业版共享确认（1213A-H10）：自建项目用了别人客户时「待客户负责人确认」的一行。新表，不动现有任何表、不回填。
-- 说明见 prisma/schema.prisma 的 EntShareConfirm。规矩同 123：只加表、IF NOT EXISTS、每次启动整个重跑；项目删了随项目级联，首条沟通删了置空。
CREATE TABLE IF NOT EXISTS "EntShareConfirm" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "followUpId" TEXT,
    "customerId" TEXT NOT NULL,
    "creatorId" TEXT NOT NULL,
    "contactId" TEXT,
    "state" TEXT NOT NULL DEFAULT '待确认',
    "createdAt" DATETIME NOT NULL,
    "remindedAt" DATETIME,
    "decidedAt" DATETIME,
    "decidedById" TEXT,
    "reason" TEXT,
    "termNote" TEXT,
    CONSTRAINT "EntShareConfirm_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "EntShareConfirm_followUpId_fkey" FOREIGN KEY ("followUpId") REFERENCES "FollowUp" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "EntShareConfirm_projectId_key" ON "EntShareConfirm"("projectId");
CREATE INDEX IF NOT EXISTS "EntShareConfirm_state_createdAt_idx" ON "EntShareConfirm"("state", "createdAt");
CREATE INDEX IF NOT EXISTS "EntShareConfirm_customerId_idx" ON "EntShareConfirm"("customerId");
CREATE INDEX IF NOT EXISTS "EntShareConfirm_followUpId_idx" ON "EntShareConfirm"("followUpId");
