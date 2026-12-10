-- 二阶段 8.3 AI 调用落库频控：说明见 prisma/schema.prisma 的 EntAiHit。规矩同 164：只加表、IF NOT EXISTS、每次启动整个重跑；不建外键。
CREATE TABLE IF NOT EXISTS "EntAiHit" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "key" TEXT NOT NULL,
    "at" BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS "EntAiHit_key_at_idx" ON "EntAiHit"("key", "at");
