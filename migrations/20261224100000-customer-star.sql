-- T-0553 客户收藏收敛成星标：原来是 Setting 里一人一个数组（上限 8），存不下「不限数量、每条带时刻、点灭留痕、服务端筛选排序」，单立一张表。
-- 只加表、可重复跑；老键 favorites:<userId> 不删不改，回退到旧代码照样读得到（回退期间之外新点的星旧代码看不到）。
CREATE TABLE IF NOT EXISTS "CustomerStar" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "userId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "openMark" INTEGER DEFAULT 1,
    "onAt" DATETIME,
    "offAt" DATETIME,
    "oldRank" INTEGER,
    CONSTRAINT "CustomerStar_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "CustomerStar_userId_customerId_openMark_key" ON "CustomerStar"("userId", "customerId", "openMark");
CREATE INDEX IF NOT EXISTS "CustomerStar_customerId_idx" ON "CustomerStar"("customerId");
-- 老收藏搬过来：没有时刻的留空不编。这人对这位客户已经有过任何一行（含点灭的）就不再插，重跑不重、不把点灭的点回来
INSERT OR IGNORE INTO "CustomerStar" ("userId", "customerId", "oldRank")
SELECT substr(s."key", 11), j.value, j.key FROM "Setting" s, json_each(CASE WHEN json_valid(s."value") THEN s."value" ELSE '[]' END) j
WHERE s."key" LIKE 'favorites:%' AND j.type = 'text'
  AND EXISTS (SELECT 1 FROM "Customer" c WHERE c."id" = j.value)
  AND NOT EXISTS (SELECT 1 FROM "CustomerStar" x WHERE x."userId" = substr(s."key", 11) AND x."customerId" = j.value);
