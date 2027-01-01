-- 打法把关打分（T-1817）：两边各打一半分。只加一张表，不写数据。说明见 prisma/schema.prisma 的 EntPlaybookScore。
CREATE TABLE IF NOT EXISTS "EntPlaybookScore" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "versionId" TEXT NOT NULL,
  "side" TEXT NOT NULL,
  "score" INTEGER NOT NULL,
  "note" TEXT NOT NULL,
  "byUserId" TEXT NOT NULL,
  "at" DATETIME NOT NULL
);
