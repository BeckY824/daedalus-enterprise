-- 财务板块底座（T-1056）：只加新表，不动现有表、不回填。说明见 prisma/schema.prisma 的 EntPlatformSettle / EntPlatformSettleItem / EntPlatformReceipt。
CREATE TABLE IF NOT EXISTS "EntPlatformSettle" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "platform" TEXT NOT NULL,
    "batchNo" TEXT,
    "currency" TEXT NOT NULL,
    "openingBalance" REAL,
    "invoicedAmount" REAL,
    "discountAmount" REAL NOT NULL DEFAULT 0,
    "discountNote" TEXT,
    "discountConfirmedById" TEXT,
    "discountConfirmedAt" DATETIME,
    "note" TEXT,
    "status" TEXT NOT NULL DEFAULT '待核',
    "createdById" TEXT,
    "settledById" TEXT,
    "settledAt" DATETIME,
    "voidedById" TEXT,
    "voidedAt" DATETIME,
    "voidReason" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
CREATE INDEX IF NOT EXISTS "EntPlatformSettle_status_createdAt_idx" ON "EntPlatformSettle"("status", "createdAt");
CREATE INDEX IF NOT EXISTS "EntPlatformSettle_platform_currency_idx" ON "EntPlatformSettle"("platform", "currency");
CREATE TABLE IF NOT EXISTS "EntPlatformSettleItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "settleId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "orderAmount" REAL,
    "returnAmount" REAL,
    "returnById" TEXT,
    "returnConfirmedById" TEXT,
    "returnConfirmedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "EntPlatformSettleItem_settleId_fkey" FOREIGN KEY ("settleId") REFERENCES "EntPlatformSettle" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "EntPlatformSettleItem_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "EntPlatformSettleItem_settleId_projectId_key" ON "EntPlatformSettleItem"("settleId", "projectId");
CREATE INDEX IF NOT EXISTS "EntPlatformSettleItem_projectId_idx" ON "EntPlatformSettleItem"("projectId");
CREATE TABLE IF NOT EXISTS "EntPlatformReceipt" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "settleId" TEXT NOT NULL,
    "amount" REAL NOT NULL,
    "currency" TEXT NOT NULL,
    "paidAt" DATETIME NOT NULL,
    "receiptNo" TEXT,
    "note" TEXT,
    "createdById" TEXT NOT NULL,
    "confirmedById" TEXT,
    "confirmedAt" DATETIME,
    "voidedById" TEXT,
    "voidedAt" DATETIME,
    "voidReason" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "EntPlatformReceipt_settleId_fkey" FOREIGN KEY ("settleId") REFERENCES "EntPlatformSettle" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "EntPlatformReceipt_settleId_paidAt_idx" ON "EntPlatformReceipt"("settleId", "paidAt");
CREATE INDEX IF NOT EXISTS "EntPlatformReceipt_receiptNo_idx" ON "EntPlatformReceipt"("receiptNo");
