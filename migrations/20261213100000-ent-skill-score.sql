-- 6.3 能力打分·存分（2026-12-13）：每人每月每个打分方一行，只加表、IF NOT EXISTS、不建外键。说明见 prisma/schema.prisma 的 EntSkillScore。
CREATE TABLE IF NOT EXISTS "EntSkillScore" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "month" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "party" TEXT NOT NULL,
    "raterId" TEXT NOT NULL,
    "cognition" INTEGER NOT NULL,
    "expertise" INTEGER NOT NULL,
    "relationship" INTEGER NOT NULL,
    "negotiation" INTEGER NOT NULL,
    "execution" INTEGER NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "ratedAt" DATETIME NOT NULL,
    "weightSource" TEXT NOT NULL,
    "weightVersion" INTEGER NOT NULL,
    "weights" TEXT NOT NULL,
    "parties" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "EntSkillScore_month_subjectId_party_key" ON "EntSkillScore"("month", "subjectId", "party");
CREATE INDEX IF NOT EXISTS "EntSkillScore_subjectId_month_idx" ON "EntSkillScore"("subjectId", "month");
CREATE INDEX IF NOT EXISTS "EntSkillScore_raterId_idx" ON "EntSkillScore"("raterId");
