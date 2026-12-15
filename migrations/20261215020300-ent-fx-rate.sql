-- 金额第二刀 A 单：汇率缓存表（币种 + 请求日唯一）。新表，只增不改。说明见 prisma/schema.prisma 的 EntFxRate。
CREATE TABLE IF NOT EXISTS "EntFxRate" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "currency" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "rate" REAL NOT NULL,
    "rateDay" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS "EntFxRate_currency_day_key" ON "EntFxRate"("currency", "day");
