-- T-0553 客户收藏收敛成星标：原来是 Setting 里一人一个数组（上限 8），存不下「不限数量、每条带时刻、点灭留痕、服务端筛选排序」，单立一张表。
-- 只加表、可重复跑；老收藏不在这里搬（本人第一次读或点星时搬，见 lib/favorites.ts 星的来处）；老键 favorites:<userId> 不删不改，回退到旧代码照样读得到（回退期间之外新点的星旧代码看不到）。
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
