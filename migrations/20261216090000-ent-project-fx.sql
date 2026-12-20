-- 1217A-191：赢单日汇率表（项目 + 币种唯一）。新表，只增。说明见 prisma/schema.prisma 的 EntProjectFx。
CREATE TABLE IF NOT EXISTS "EntProjectFx" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "currency" TEXT NOT NULL,
    "rate" REAL,
    "day" TEXT NOT NULL,
    "rateDay" TEXT,
    "source" TEXT NOT NULL DEFAULT 'auto',
    "manualReason" TEXT,
    "confirmedById" TEXT,
    "confirmedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "EntProjectFx_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "EntProjectFx_projectId_currency_key" ON "EntProjectFx"("projectId", "currency");
