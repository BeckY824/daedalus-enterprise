-- T-1041 手填原因的类别：原文照存各处老字段，AI / 人归的类别存这里。说明见 prisma/schema.prisma 的 EntReasonClass。
-- 没有这一行 = 老数据，照旧按名字认，所以迁移里不回填、不许 INSERT。
-- 只加表和索引、IF NOT EXISTS、每次启动整个重跑。
CREATE TABLE IF NOT EXISTS "EntReasonClass" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "source" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "hash" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT '待归纳',
    "category" TEXT,
    "categoryId" TEXT,
    "aiCategory" TEXT,
    "model" TEXT,
    "by" TEXT,
    "authorId" TEXT,
    "editedById" TEXT,
    "editedAt" DATETIME,
    "tries" INTEGER NOT NULL DEFAULT 0,
    "triedAt" DATETIME,
    "at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS "EntReasonClass_source_sourceId_key" ON "EntReasonClass"("source", "sourceId");
CREATE INDEX IF NOT EXISTS "EntReasonClass_status_triedAt_idx" ON "EntReasonClass"("status", "triedAt");
