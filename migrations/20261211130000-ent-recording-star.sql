-- 6.3 组织内教练·录音加精（2026-12-11）：提名表和确认票表，只加表、IF NOT EXISTS、不建外键。说明见 prisma/schema.prisma 的 EntRecordingStar / EntRecordingStarVote。
CREATE TABLE IF NOT EXISTS "EntRecordingStar" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "attachmentId" TEXT NOT NULL,
    "followUpId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT '待确认',
    "nominatorId" TEXT NOT NULL,
    "note" TEXT,
    "decidedById" TEXT,
    "decidedAt" DATETIME,
    "rejectNote" TEXT,
    "scriptId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "EntRecordingStar_attachmentId_key" ON "EntRecordingStar"("attachmentId");
CREATE INDEX IF NOT EXISTS "EntRecordingStar_status_createdAt_idx" ON "EntRecordingStar"("status", "createdAt");
CREATE INDEX IF NOT EXISTS "EntRecordingStar_nominatorId_idx" ON "EntRecordingStar"("nominatorId");
CREATE TABLE IF NOT EXISTS "EntRecordingStarVote" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "starId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "roles" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS "EntRecordingStarVote_starId_userId_key" ON "EntRecordingStarVote"("starId", "userId");
