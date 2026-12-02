-- 客户终止凭证（2026-12-01，E-637 新口径）：说明见 prisma/schema.prisma 的 EntInvalidProof、lib/enterprise/invalid-attach-gate.ts。
-- 规矩同 178：只加表、IF NOT EXISTS、每次启动整个重跑；customerId / projectId / createdById 不建外键
CREATE TABLE IF NOT EXISTS "EntInvalidProof" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "customerId" TEXT NOT NULL,
    "projectId" TEXT,
    "attachmentId" TEXT NOT NULL,
    "reason" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "usedAt" DATETIME
);
CREATE UNIQUE INDEX IF NOT EXISTS "EntInvalidProof_attachmentId_key" ON "EntInvalidProof"("attachmentId");
CREATE INDEX IF NOT EXISTS "EntInvalidProof_customerId_idx" ON "EntInvalidProof"("customerId");
CREATE INDEX IF NOT EXISTS "EntInvalidProof_projectId_idx" ON "EntInvalidProof"("projectId");
CREATE INDEX IF NOT EXISTS "EntInvalidProof_usedAt_createdAt_idx" ON "EntInvalidProof"("usedAt", "createdAt");
