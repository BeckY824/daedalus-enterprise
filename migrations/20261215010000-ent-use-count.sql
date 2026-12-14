-- 功能使用计数（1215A-15）：一行 = 同一人同一功能同一北京日，n = 当天用了几次。说明见 prisma/schema.prisma 的 EntUseCount、lib/enterprise/use-count.ts。
-- 规矩同 178：只加表、IF NOT EXISTS、每次启动整个重跑；userId 不建外键。只记人、功能、日期、次数，不记内容 / 客户 / 文件名 / 网址参数。
CREATE TABLE IF NOT EXISTS "EntUseCount" (
    "userId" TEXT NOT NULL,
    "feature" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "n" INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY ("userId", "feature", "day")
);
CREATE INDEX IF NOT EXISTS "EntUseCount_day_feature_idx" ON "EntUseCount"("day", "feature");
