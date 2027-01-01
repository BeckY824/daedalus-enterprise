-- 渠道历任（T-1629）：每一任渠道负责人的接手、转正、换走时刻。只加一张表，不回填。说明见 prisma/schema.prisma 的 EntChannelTenure。
CREATE TABLE IF NOT EXISTS "EntChannelTenure" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "channelId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "startAt" DATETIME NOT NULL,
  "regularAt" DATETIME,
  "endAt" DATETIME,
  "byUserId" TEXT NOT NULL,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "EntChannelTenure_channelId_startAt_idx" ON "EntChannelTenure"("channelId", "startAt");
