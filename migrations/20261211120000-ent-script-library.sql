-- 6.3 组织内教练·话术库（2026-12-11）：话术条目和场景字典两张新表，只加表、IF NOT EXISTS、不建外键。
-- 默认四个场景不在迁移里写，首次读取时由代码补（lib/enterprise/script-lib.ts）。说明见 prisma/schema.prisma 的 EntScript / EntScriptScene。
CREATE TABLE IF NOT EXISTS "EntScriptScene" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "preset" BOOLEAN NOT NULL DEFAULT false,
    "disabledAt" DATETIME,
    "createdById" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
CREATE INDEX IF NOT EXISTS "EntScriptScene_sortOrder_idx" ON "EntScriptScene"("sortOrder");
CREATE TABLE IF NOT EXISTS "EntScript" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "sceneId" TEXT,
    "bizLine" TEXT,
    "sourceKind" TEXT NOT NULL DEFAULT '手写',
    "sourceRecordingId" TEXT,
    "createdById" TEXT NOT NULL,
    "deletedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
CREATE INDEX IF NOT EXISTS "EntScript_sceneId_deletedAt_idx" ON "EntScript"("sceneId", "deletedAt");
CREATE INDEX IF NOT EXISTS "EntScript_createdById_idx" ON "EntScript"("createdById");
CREATE INDEX IF NOT EXISTS "EntScript_updatedAt_idx" ON "EntScript"("updatedAt");
