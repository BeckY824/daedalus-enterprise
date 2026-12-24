-- T-1025 删除申请表 EntDeleteRequest（说明见 prisma/schema.prisma）。只加、IF NOT EXISTS、不建外键、不写数据，可重复跑。
CREATE TABLE IF NOT EXISTS "EntDeleteRequest" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "batchId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "targetName" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "byUserId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT '待处理',
    "note" TEXT,
    "decidedById" TEXT,
    "decidedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "EntDeleteRequest_status_createdAt_idx" ON "EntDeleteRequest"("status", "createdAt");
CREATE INDEX IF NOT EXISTS "EntDeleteRequest_byUserId_status_idx" ON "EntDeleteRequest"("byUserId", "status");
CREATE INDEX IF NOT EXISTS "EntDeleteRequest_kind_targetId_status_idx" ON "EntDeleteRequest"("kind", "targetId", "status");
-- 同一位客户 / 同一个项目同时只有一条待处理：由库挡住（连点两下、两个进程同时写），已处理过的不限条数
CREATE UNIQUE INDEX IF NOT EXISTS "EntDeleteRequest_target_pending_uq" ON "EntDeleteRequest"("kind", "targetId") WHERE "status" = '待处理';
