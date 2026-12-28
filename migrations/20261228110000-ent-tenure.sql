-- 成员在职分段（T-1477）：一段在职一行，见 prisma/schema.prisma 的 EntTenure。不建外键，不补历史数据
CREATE TABLE IF NOT EXISTS "EntTenure" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "userId" TEXT NOT NULL,
  "startAt" DATETIME,
  "endAt" DATETIME,
  "byUserId" TEXT NOT NULL,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL
);
CREATE INDEX IF NOT EXISTS "EntTenure_userId_idx" ON "EntTenure"("userId");
