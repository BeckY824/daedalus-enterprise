-- T-0532 凑字 / 敷衍判定的 AI 语义复核结论：规则判「凑字 / 敷衍短句 / 整词重复」的沟通，保存后交 AI 复核一次，结论存这里，各处现算都认它。
-- 没有这一行 = 没复核过（按规则判），所以迁移里不回填、不许 INSERT；已在途的凑字行不自动批量送 AI（另有只针对指定跟进编号的重判脚本）。说明见 prisma/schema.prisma 的 EntFollowAiJudge。
-- 规矩同 088 / 193：只加表、IF NOT EXISTS、每次启动整个重跑。沟通删了随沟通级联。
CREATE TABLE IF NOT EXISTS "EntFollowAiJudge" (
    "followUpId" TEXT NOT NULL PRIMARY KEY,
    "status" TEXT NOT NULL,
    "hash" TEXT NOT NULL,
    "model" TEXT,
    "note" TEXT,
    "at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "EntFollowAiJudge_followUpId_fkey" FOREIGN KEY ("followUpId") REFERENCES "FollowUp" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
