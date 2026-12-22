-- T-0219 历史留存项目划转申请表 EntLegacyTransfer（说明见 prisma/schema.prisma）。只加、IF NOT EXISTS、不建外键，可重复跑。
CREATE TABLE IF NOT EXISTS "EntLegacyTransfer" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "byUserId" TEXT NOT NULL,
    "approverId" TEXT,
    "fromPhase" TEXT NOT NULL,
    "fromNode" TEXT NOT NULL,
    "fromResult" TEXT,
    "toPhase" TEXT NOT NULL,
    "toNode" TEXT NOT NULL,
    "toResult" TEXT,
    "reason" TEXT NOT NULL,
    "signDate" DATETIME,
    "status" TEXT NOT NULL DEFAULT '待审核',
    "offlineMarked" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT,
    "decidedById" TEXT,
    "decidedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "EntLegacyTransfer_projectId_status_idx" ON "EntLegacyTransfer"("projectId", "status");
CREATE INDEX IF NOT EXISTS "EntLegacyTransfer_status_approverId_idx" ON "EntLegacyTransfer"("status", "approverId");
CREATE INDEX IF NOT EXISTS "EntLegacyTransfer_byUserId_status_idx" ON "EntLegacyTransfer"("byUserId", "status");
-- 同一个项目同时只有一条待审核：由库挡住（连点两下、两个进程同时写），已处理过的不限条数
CREATE UNIQUE INDEX IF NOT EXISTS "EntLegacyTransfer_project_pending_uq" ON "EntLegacyTransfer"("projectId") WHERE "status" = '待审核';
