-- P2-L1 阶段 2 · 企业版点数账本（总表 8.1 / 8.3）：说明见 prisma/schema.prisma 的 EntCreditAccount。
-- 规矩同 164：只加表、IF NOT EXISTS、每次启动整个重跑；指向人、冻结的列都不建外键。
CREATE TABLE IF NOT EXISTS "EntCreditAccount" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "balance" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" DATETIME NOT NULL
);
CREATE TABLE IF NOT EXISTS "EntCreditGrant" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "accountId" TEXT NOT NULL DEFAULT 'pool',
    "points" INTEGER NOT NULL,
    "source" TEXT NOT NULL,
    "note" TEXT,
    "operatorId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "EntCreditGrant_accountId_createdAt_idx" ON "EntCreditGrant"("accountId", "createdAt");
CREATE TABLE IF NOT EXISTS "EntCreditHold" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "accountId" TEXT NOT NULL DEFAULT 'pool',
    "entry" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "points" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT '冻结中',
    "ledgerOnly" BOOLEAN NOT NULL DEFAULT false,
    "requestKey" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" DATETIME
);
CREATE UNIQUE INDEX IF NOT EXISTS "EntCreditHold_requestKey_key" ON "EntCreditHold"("requestKey");
CREATE INDEX IF NOT EXISTS "EntCreditHold_status_createdAt_idx" ON "EntCreditHold"("status", "createdAt");
CREATE INDEX IF NOT EXISTS "EntCreditHold_userId_createdAt_idx" ON "EntCreditHold"("userId", "createdAt");
CREATE TABLE IF NOT EXISTS "EntCreditSettle" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "holdId" TEXT NOT NULL,
    "entry" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "points" INTEGER NOT NULL,
    "frozen" INTEGER NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS "EntCreditSettle_holdId_key" ON "EntCreditSettle"("holdId");
CREATE INDEX IF NOT EXISTS "EntCreditSettle_userId_createdAt_idx" ON "EntCreditSettle"("userId", "createdAt");
CREATE TABLE IF NOT EXISTS "EntCreditRefund" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "holdId" TEXT NOT NULL,
    "entry" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "points" INTEGER NOT NULL,
    "reason" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS "EntCreditRefund_holdId_key" ON "EntCreditRefund"("holdId");
CREATE INDEX IF NOT EXISTS "EntCreditRefund_userId_createdAt_idx" ON "EntCreditRefund"("userId", "createdAt");
