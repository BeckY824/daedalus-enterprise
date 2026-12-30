-- 打法装进麦麦（T-0670 甲）：打法和版本两张新表，只加表、IF NOT EXISTS、不建外键。说明见 prisma/schema.prisma 的 EntPlaybook
CREATE TABLE IF NOT EXISTS "EntPlaybook" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "layer" TEXT NOT NULL,
    "authorId" TEXT,
    "title" TEXT NOT NULL,
    "bizLine" TEXT,
    "stage" TEXT,
    "signal" TEXT NOT NULL,
    "liveVersion" INTEGER,
    "deletedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
CREATE INDEX IF NOT EXISTS "EntPlaybook_layer_deletedAt_idx" ON "EntPlaybook"("layer", "deletedAt");
CREATE INDEX IF NOT EXISTS "EntPlaybook_authorId_idx" ON "EntPlaybook"("authorId");
CREATE TABLE IF NOT EXISTS "EntPlaybookVersion" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "playbookId" TEXT NOT NULL,
    "no" INTEGER NOT NULL,
    "judge" TEXT NOT NULL,
    "say" TEXT NOT NULL,
    "avoid" TEXT NOT NULL,
    "editorId" TEXT,
    "editorIds" TEXT,
    "status" TEXT NOT NULL DEFAULT '草稿',
    "submittedAt" DATETIME,
    "reviewerId" TEXT,
    "reviewedAt" DATETIME,
    "rejectNote" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS "EntPlaybookVersion_playbookId_no_key" ON "EntPlaybookVersion"("playbookId", "no");
CREATE INDEX IF NOT EXISTS "EntPlaybookVersion_status_idx" ON "EntPlaybookVersion"("status");
