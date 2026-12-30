-- T-1672 麦麦出卡留底 EntAiCardTrace（说明见 prisma/schema.prisma）。只加、IF NOT EXISTS、不建外键、不写数据，可重复跑。
CREATE TABLE IF NOT EXISTS "EntAiCardTrace" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "cardNo" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "card" TEXT NOT NULL,
    "result" TEXT NOT NULL DEFAULT '',
    "changed" TEXT NOT NULL DEFAULT '',
    "confirmMode" TEXT NOT NULL DEFAULT '',
    "systemFilled" TEXT NOT NULL DEFAULT '',
    "at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" DATETIME
);
CREATE UNIQUE INDEX IF NOT EXISTS "EntAiCardTrace_userId_cardNo_key" ON "EntAiCardTrace"("userId", "cardNo");
