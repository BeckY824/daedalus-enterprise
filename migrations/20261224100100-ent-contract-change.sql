-- 财务板块底座（T-1056）：只加新表，不动现有表、不回填。说明见 prisma/schema.prisma 的 EntContractChange。
CREATE TABLE IF NOT EXISTS "EntContractChange" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "contractId" TEXT,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT '待审',
    "oldAmount" REAL,
    "oldCurrency" TEXT,
    "newAmount" REAL,
    "newCurrency" TEXT,
    "contractNo" TEXT,
    "reason" TEXT NOT NULL,
    "byUserId" TEXT NOT NULL,
    "reviewedById" TEXT,
    "reviewedAt" DATETIME,
    "reviewNote" TEXT,
    "signedAmount" REAL,
    "signedCurrency" TEXT,
    "effectiveById" TEXT,
    "effectiveAt" DATETIME,
    "withdrawnById" TEXT,
    "withdrawnAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "EntContractChange_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "EntContractChange_projectId_status_idx" ON "EntContractChange"("projectId", "status");
CREATE INDEX IF NOT EXISTS "EntContractChange_status_createdAt_idx" ON "EntContractChange"("status", "createdAt");
CREATE INDEX IF NOT EXISTS "EntContractChange_contractId_idx" ON "EntContractChange"("contractId");
