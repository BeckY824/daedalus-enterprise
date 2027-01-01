-- 渠道来访（T-1629）：老客户再来访时记下渠道和当时的渠道负责人。只加一张表，不写数据。说明见 prisma/schema.prisma 的 EntChannelVisit。
CREATE TABLE IF NOT EXISTS "EntChannelVisit" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "customerId" TEXT NOT NULL,
  "projectId" TEXT,
  "followUpId" TEXT,
  "channelId" TEXT NOT NULL,
  "channelOwnerId" TEXT,
  "at" DATETIME NOT NULL,
  "byUserId" TEXT NOT NULL,
  "entry" TEXT NOT NULL,
  "state" TEXT NOT NULL,
  "stuck" BOOLEAN NOT NULL DEFAULT false,
  "diffPhone" BOOLEAN NOT NULL DEFAULT false,
  "mergedAt" DATETIME,
  "releaseLogId" TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS "EntChannelVisit_customerId_channelId_followUpId_key" ON "EntChannelVisit"("customerId", "channelId", "followUpId");
CREATE INDEX IF NOT EXISTS "EntChannelVisit_customerId_at_idx" ON "EntChannelVisit"("customerId", "at");
