-- 财务板块底座（T-1056）：只加新表，不动现有表、不回填。说明见 prisma/schema.prisma 的 EntInvoiceRequest。
CREATE TABLE IF NOT EXISTS "EntInvoiceRequest" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "taxNo" TEXT,
    "billingInfo" TEXT,
    "invoiceKind" TEXT NOT NULL,
    "taxRate" REAL,
    "amount" REAL NOT NULL,
    "currency" TEXT NOT NULL,
    "note" TEXT,
    "status" TEXT NOT NULL DEFAULT '待开',
    "byUserId" TEXT NOT NULL,
    "handledById" TEXT,
    "handledAt" DATETIME,
    "returnReason" TEXT,
    "invoiceId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "EntInvoiceRequest_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "EntInvoiceRequest_projectId_status_idx" ON "EntInvoiceRequest"("projectId", "status");
CREATE INDEX IF NOT EXISTS "EntInvoiceRequest_status_createdAt_idx" ON "EntInvoiceRequest"("status", "createdAt");
CREATE INDEX IF NOT EXISTS "EntInvoiceRequest_invoiceId_idx" ON "EntInvoiceRequest"("invoiceId");
