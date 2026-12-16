-- 按人停表 T-0423（E-1141 / E-1144）：请假起止日期、按天点亮 / 点灭。只加表、幂等。四个开关存在 Setting enterprise.receive_self（不动现有设置）。
CREATE TABLE IF NOT EXISTS "EntReceiveLeave" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "userId" TEXT NOT NULL,
  "startDay" TEXT NOT NULL,
  "endDay" TEXT NOT NULL,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "EntReceiveLeave_userId_idx" ON "EntReceiveLeave"("userId");
CREATE TABLE IF NOT EXISTS "EntReceiveDay" (
  "userId" TEXT NOT NULL,
  "day" TEXT NOT NULL,
  "receive" BOOLEAN NOT NULL,
  "updatedAt" DATETIME NOT NULL,
  PRIMARY KEY ("userId", "day")
);
