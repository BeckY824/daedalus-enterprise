-- 11-30 客户 E-612：放回公海单人单日 20 条上限，超出的挂「待直属上级审批」。说明见 prisma/schema.prisma 的 EntReleaseCap。
-- 规矩同 109：只加表、IF NOT EXISTS、每次启动整个重跑；userId 不建外键（账号停用不删）。
CREATE TABLE IF NOT EXISTS "EntReleaseCap" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "reason" TEXT,
    "opts" TEXT,
    "approverId" TEXT,
    "decidedById" TEXT,
    "decidedAt" DATETIME,
    "note" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "EntReleaseCap_userId_day_status_idx" ON "EntReleaseCap"("userId", "day", "status");
CREATE INDEX IF NOT EXISTS "EntReleaseCap_status_approverId_idx" ON "EntReleaseCap"("status", "approverId");
CREATE INDEX IF NOT EXISTS "EntReleaseCap_kind_targetId_status_idx" ON "EntReleaseCap"("kind", "targetId", "status");
