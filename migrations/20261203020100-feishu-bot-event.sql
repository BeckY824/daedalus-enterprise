-- 飞书测试应用入站事件（2026-12-03，5.1 第一阶段）：说明见 prisma/schema.prisma 的 FeishuBotEvent。
-- 规矩同 088：只加表、IF NOT EXISTS、每次启动整个重跑。不建外键。各版本都建这张空表，没配机器人的服务器不写。
CREATE TABLE IF NOT EXISTS "FeishuBotEvent" (
    "eventId" TEXT NOT NULL PRIMARY KEY,
    "eventType" TEXT NOT NULL,
    "receivedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "rawBody" TEXT NOT NULL
);
