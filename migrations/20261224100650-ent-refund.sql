-- 财务板块底座（T-1056）：只加新表，不动现有表、不回填。说明见 prisma/schema.prisma 的 EntRefund。
CREATE TABLE IF NOT EXISTS "EntRefund" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "contractChangeId" TEXT,
    "amount" REAL NOT NULL,
    "currency" TEXT NOT NULL,
    "reason" TEXT,
    "status" TEXT NOT NULL DEFAULT '待确认',
    "byUserId" TEXT NOT NULL,
    "confirmedById" TEXT,
    "confirmedAt" DATETIME,
    "returnReason" TEXT,
    "refundedAt" DATETIME,
    "receiptNo" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "EntRefund_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "EntRefund_projectId_status_idx" ON "EntRefund"("projectId", "status");
CREATE INDEX IF NOT EXISTS "EntRefund_paymentId_idx" ON "EntRefund"("paymentId");
CREATE INDEX IF NOT EXISTS "EntRefund_status_createdAt_idx" ON "EntRefund"("status", "createdAt");
