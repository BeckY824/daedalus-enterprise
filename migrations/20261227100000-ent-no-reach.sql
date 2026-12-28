-- 首次跟进「没联系上」记录（T-1372）：见 prisma/schema.prisma 的 EntNoReach。不建外键，沟通硬删了次数照算
CREATE TABLE IF NOT EXISTS "EntNoReach" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "followUpId" TEXT NOT NULL,
  "projectId" TEXT NOT NULL,
  "ownerId" TEXT NOT NULL,
  "callbackAt" DATETIME NOT NULL,
  "deferred" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "remindedAt" DATETIME,
  "endedAt" DATETIME
);
CREATE UNIQUE INDEX IF NOT EXISTS "EntNoReach_followUpId_key" ON "EntNoReach"("followUpId");
CREATE INDEX IF NOT EXISTS "EntNoReach_projectId_ownerId_idx" ON "EntNoReach"("projectId", "ownerId");
