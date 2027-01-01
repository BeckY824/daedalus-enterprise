-- 协助奖确认（T-1629）：市场管理定算或不算。只加一张表和唯一索引，不写数据。说明见 prisma/schema.prisma 的 EntChannelCreditOk。
CREATE TABLE IF NOT EXISTS "EntChannelCreditOk" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "projectId" TEXT NOT NULL,
  "visitId" TEXT NOT NULL,
  "ok" BOOLEAN NOT NULL,
  "note" TEXT,
  "byUserId" TEXT NOT NULL,
  "at" DATETIME NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "EntChannelCreditOk_projectId_visitId_key" ON "EntChannelCreditOk"("projectId", "visitId");
