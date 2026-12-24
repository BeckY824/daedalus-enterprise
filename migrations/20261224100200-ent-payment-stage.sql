-- 财务板块底座（T-1056）：只加新表，不动现有表、不回填。说明见 prisma/schema.prisma 的 EntPaymentStage / EntPaymentAlloc。
CREATE TABLE IF NOT EXISTS "EntPaymentStage" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "contractId" TEXT,
    "sort" INTEGER NOT NULL DEFAULT 1,
    "name" TEXT NOT NULL,
    "percent" REAL,
    "amount" REAL,
    "currency" TEXT NOT NULL,
    "triggerEvent" TEXT,
    "days" INTEGER,
    "dayKind" TEXT,
    "eventAt" DATETIME,
    "dueAt" DATETIME,
    "dueManual" BOOLEAN NOT NULL DEFAULT false,
    "retention" BOOLEAN NOT NULL DEFAULT false,
    "beforeShip" BOOLEAN NOT NULL DEFAULT false,
    "source" TEXT NOT NULL DEFAULT '手填',
    "sourceText" TEXT,
    "createdById" TEXT,
    "updatedById" TEXT,
    "delayedFrom" DATETIME,
    "delayReason" TEXT,
    "backfill" BOOLEAN NOT NULL DEFAULT false,
    "voidedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "EntPaymentStage_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "EntPaymentStage_projectId_idx" ON "EntPaymentStage"("projectId");
CREATE INDEX IF NOT EXISTS "EntPaymentStage_contractId_idx" ON "EntPaymentStage"("contractId");
CREATE INDEX IF NOT EXISTS "EntPaymentStage_dueAt_idx" ON "EntPaymentStage"("dueAt");
CREATE TABLE IF NOT EXISTS "EntPaymentAlloc" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "stageId" TEXT NOT NULL,
    "amount" REAL NOT NULL,
    "manual" BOOLEAN NOT NULL DEFAULT false,
    "updatedById" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "EntPaymentAlloc_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "EntPaymentAlloc_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "EntProjectPayment" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "EntPaymentAlloc_stageId_fkey" FOREIGN KEY ("stageId") REFERENCES "EntPaymentStage" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "EntPaymentAlloc_paymentId_stageId_key" ON "EntPaymentAlloc"("paymentId", "stageId");
CREATE INDEX IF NOT EXISTS "EntPaymentAlloc_projectId_idx" ON "EntPaymentAlloc"("projectId");
CREATE INDEX IF NOT EXISTS "EntPaymentAlloc_stageId_idx" ON "EntPaymentAlloc"("stageId");
