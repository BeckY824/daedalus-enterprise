-- AI 建议卡确认只落一次库（T-1361）：一张卡一步一行，和业务写入同一个事务
CREATE TABLE IF NOT EXISTS "EntAiCardOnce" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "userId" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "result" TEXT NOT NULL,
  "at" DATETIME NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "EntAiCardOnce_userId_key_key" ON "EntAiCardOnce"("userId", "key");
