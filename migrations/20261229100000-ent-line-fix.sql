-- T-0435 分错业务线申请表 EntLineFix（说明见 prisma/schema.prisma）。只加、IF NOT EXISTS、不建外键、不写数据，可重复跑。
CREATE TABLE IF NOT EXISTS "EntLineFix" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "customerId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "customerName" TEXT NOT NULL,
    "fromLine" TEXT NOT NULL,
    "toLine" TEXT NOT NULL,
    "byUserId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT '待确认',
    "note" TEXT,
    "decidedById" TEXT,
    "decidedAt" DATETIME,
    "toUserId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "EntLineFix_status_createdAt_idx" ON "EntLineFix"("status", "createdAt");
CREATE INDEX IF NOT EXISTS "EntLineFix_customerId_status_idx" ON "EntLineFix"("customerId", "status");
CREATE INDEX IF NOT EXISTS "EntLineFix_projectId_status_idx" ON "EntLineFix"("projectId", "status");
-- 同一位客户同时只有一条待确认：由库挡住（连点两下、两个进程同时写），已处理过的不限条数
CREATE UNIQUE INDEX IF NOT EXISTS "EntLineFix_customer_pending_uq" ON "EntLineFix"("customerId") WHERE "status" = '待确认';
