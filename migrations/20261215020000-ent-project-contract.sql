-- 金额第二刀 A 单：多份合同表。新表，不动现有任何表、不回填（开关第一次打开时由函数带入，见 lib/project/contracts-db.ts）。说明见 prisma/schema.prisma 的 EntProjectContract。
CREATE TABLE IF NOT EXISTS "EntProjectContract" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "contractNo" TEXT,
    "kind" TEXT NOT NULL DEFAULT '主合同',
    "amount" REAL NOT NULL,
    "currency" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT '生效',
    "createdById" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "voidedAt" DATETIME,
    "voidedById" TEXT,
    CONSTRAINT "EntProjectContract_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "EntProjectContract_projectId_status_idx" ON "EntProjectContract"("projectId", "status");
