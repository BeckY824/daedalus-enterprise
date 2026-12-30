-- 教练主题回复上的「认可」「改一句」（T-0664）：只加两张表，不写数据。说明见 prisma/schema.prisma 的 EntCoachNod、EntCoachEdit。
CREATE TABLE IF NOT EXISTS "EntCoachNod" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "replyId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EntCoachNod_replyId_fkey" FOREIGN KEY ("replyId") REFERENCES "EntCoachReply" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "EntCoachNod_replyId_userId_key" ON "EntCoachNod"("replyId", "userId");

CREATE TABLE IF NOT EXISTS "EntCoachEdit" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "replyId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "sentence" INTEGER NOT NULL,
  "original" TEXT NOT NULL,
  "revised" TEXT NOT NULL,
  "at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EntCoachEdit_replyId_fkey" FOREIGN KEY ("replyId") REFERENCES "EntCoachReply" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "EntCoachEdit_replyId_at_idx" ON "EntCoachEdit"("replyId", "at");
