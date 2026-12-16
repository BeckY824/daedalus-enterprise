-- 可开票算法 + 自定义费用字段（1217A-187）：只加两张新表，不动现有表、不回填。说明见 prisma/schema.prisma 的 EntCustomFeeField / EntProjectFeeValue。
CREATE TABLE IF NOT EXISTS "EntCustomFeeField" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "fillRoles" TEXT NOT NULL,
    "viewRoles" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
CREATE TABLE IF NOT EXISTS "EntProjectFeeValue" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "fieldId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "amount" REAL,
    "currency" TEXT NOT NULL DEFAULT 'CNY',
    "updatedById" TEXT,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "EntProjectFeeValue_fieldId_fkey" FOREIGN KEY ("fieldId") REFERENCES "EntCustomFeeField" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "EntProjectFeeValue_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "EntProjectFeeValue_fieldId_projectId_key" ON "EntProjectFeeValue"("fieldId", "projectId");
CREATE INDEX IF NOT EXISTS "EntProjectFeeValue_projectId_idx" ON "EntProjectFeeValue"("projectId");
