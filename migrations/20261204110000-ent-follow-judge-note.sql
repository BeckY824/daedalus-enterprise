-- 12-04 E-843 / E-848 沟通保存时固化「算不算首条有效沟通」的状态条结论。说明见 prisma/schema.prisma 的 EntFollowJudgeNote。
-- 规矩同 132：只加表、IF NOT EXISTS、每次启动整个重跑；迁移里不许 INSERT。
CREATE TABLE IF NOT EXISTS "EntFollowJudgeNote" (
    "followUpId" TEXT NOT NULL PRIMARY KEY,
    "ok" BOOLEAN NOT NULL,
    "text" TEXT NOT NULL,
    "reason" TEXT,
    "version" TEXT NOT NULL,
    "at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "EntFollowJudgeNote_followUpId_fkey" FOREIGN KEY ("followUpId") REFERENCES "FollowUp" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
