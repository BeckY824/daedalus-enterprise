-- 公海认领评级（T-1176）：一位客户一行的当前评级；领取 / 分配时记下当时的评级
CREATE TABLE IF NOT EXISTS "CustomerPoolRating" (
  "customerId" TEXT NOT NULL PRIMARY KEY,
  "grade" TEXT NOT NULL,
  "score" INTEGER NOT NULL,
  "basis" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "needCheck" BOOLEAN NOT NULL DEFAULT false,
  "version" TEXT NOT NULL,
  "at" DATETIME NOT NULL,
  CONSTRAINT "CustomerPoolRating_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "CustomerPoolRating_grade_score_idx" ON "CustomerPoolRating"("grade", "score");
CREATE TABLE IF NOT EXISTS "CustomerPoolRatingClaim" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "customerId" TEXT NOT NULL,
  "toUserId" TEXT NOT NULL,
  "byUserId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "grade" TEXT,
  "score" INTEGER,
  "version" TEXT NOT NULL,
  "at" DATETIME NOT NULL,
  CONSTRAINT "CustomerPoolRatingClaim_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "CustomerPoolRatingClaim_customerId_idx" ON "CustomerPoolRatingClaim"("customerId");
-- 分钟钟找「上次算完之后改过的」用（其余两张表已有现成索引）
CREATE INDEX IF NOT EXISTS "FollowUp_updatedAt_idx" ON "FollowUp"("updatedAt");
CREATE INDEX IF NOT EXISTS "ContactMethod_createdAt_idx" ON "ContactMethod"("createdAt");
