-- 公海标无效留痕（T-1629）：只加一张表，不写数据。说明见 prisma/schema.prisma 的 EntPoolInvalidLog。
CREATE TABLE IF NOT EXISTS "EntPoolInvalidLog" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "customerId" TEXT NOT NULL,
  "at" DATETIME NOT NULL,
  "byUserId" TEXT NOT NULL,
  "reason" TEXT,
  "restoredAt" DATETIME,
  "restoredById" TEXT
);
CREATE INDEX IF NOT EXISTS "EntPoolInvalidLog_customerId_at_idx" ON "EntPoolInvalidLog"("customerId", "at");
