-- 金额第二刀 A 单：发票表。新表，不动现有任何表、不回填。金额可空（录不录金额待业务方定）。说明见 prisma/schema.prisma 的 EntProjectInvoice。
CREATE TABLE IF NOT EXISTS "EntProjectInvoice" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "amount" REAL,
    "currency" TEXT NOT NULL,
    "invoiceDate" DATETIME,
    "confirmedById" TEXT,
    "confirmedAt" DATETIME,
    "createdById" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "voidedAt" DATETIME,
    "voidedById" TEXT,
    "voidReason" TEXT,
    CONSTRAINT "EntProjectInvoice_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "EntProjectInvoice_projectId_idx" ON "EntProjectInvoice"("projectId");
