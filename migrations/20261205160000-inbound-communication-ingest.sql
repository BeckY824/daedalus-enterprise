-- 5.3 沟通无感录入入站采集表（L2 车道 02xx 段）：多通道入站消息幂等落库。
-- 说明见 prisma/schema.prisma 的 InboundCommunicationIngest、src/lib/enterprise/inbound-ingest.ts。
-- 只加表与索引、均带 IF NOT EXISTS，支持每次启动全目录幂等重跑；customerId / projectId 不建外键。
CREATE TABLE IF NOT EXISTS "InboundCommunicationIngest" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "channel" TEXT NOT NULL,
    "externalMessageId" TEXT NOT NULL,
    "senderExternalId" TEXT NOT NULL,
    "rawContent" TEXT NOT NULL DEFAULT '',
    "attachmentRef" TEXT,
    "receivedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "customerId" TEXT,
    "projectId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "InboundCommunicationIngest_externalMessageId_key" ON "InboundCommunicationIngest"("externalMessageId");
CREATE INDEX IF NOT EXISTS "InboundCommunicationIngest_channel_status_receivedAt_idx" ON "InboundCommunicationIngest"("channel", "status", "receivedAt");
CREATE INDEX IF NOT EXISTS "InboundCommunicationIngest_senderExternalId_receivedAt_idx" ON "InboundCommunicationIngest"("senderExternalId", "receivedAt");
CREATE INDEX IF NOT EXISTS "InboundCommunicationIngest_customerId_idx" ON "InboundCommunicationIngest"("customerId");
CREATE INDEX IF NOT EXISTS "InboundCommunicationIngest_projectId_idx" ON "InboundCommunicationIngest"("projectId");
