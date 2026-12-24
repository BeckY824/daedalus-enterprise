-- 财务板块底座（T-1056）：只加新表，不动现有表、不回填。说明见 prisma/schema.prisma 的 EntCustomerBilling。
CREATE TABLE IF NOT EXISTS "EntCustomerBilling" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "customerId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "taxNo" TEXT,
    "billingInfo" TEXT,
    "invoiceKind" TEXT,
    "taxRate" REAL,
    "createdById" TEXT,
    "lastUsedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "EntCustomerBilling_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "EntCustomerBilling_customerId_kind_idx" ON "EntCustomerBilling"("customerId", "kind");
CREATE INDEX IF NOT EXISTS "EntCustomerBilling_name_idx" ON "EntCustomerBilling"("name");
