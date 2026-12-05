-- P2-L1 阶段 3 · 充值码表（总表 8.1）：说明见 prisma/schema.prisma 的 EntCreditCode。
-- 规矩同 164：只加表、IF NOT EXISTS、每次启动整个重跑；usedBy 不建外键。库里只存码的 sha256，不存明文。
CREATE TABLE IF NOT EXISTS "EntCreditCode" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "codeHash" TEXT NOT NULL,
    "points" INTEGER NOT NULL,
    "expiresAt" DATETIME NOT NULL,
    "status" TEXT NOT NULL DEFAULT '未用',
    "usedBy" TEXT,
    "usedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS "EntCreditCode_codeHash_key" ON "EntCreditCode"("codeHash");
CREATE INDEX IF NOT EXISTS "EntCreditCode_status_expiresAt_idx" ON "EntCreditCode"("status", "expiresAt");
