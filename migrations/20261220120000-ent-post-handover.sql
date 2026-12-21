-- T-0565② / E-1456：岗位接任登记（原岗位人 → 接任者）。说明见 prisma/schema.prisma 的 EntPostHandover。
-- 只加表、IF NOT EXISTS、不建外键（同 044-ent-org）；不写任何数据：上线前已发生的接任由管理员用「岗位接任」补录。
CREATE TABLE IF NOT EXISTS "EntPostHandover" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "fromUserId" TEXT NOT NULL,
    "toUserId" TEXT NOT NULL,
    "operatorId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "EntPostHandover_toUserId_idx" ON "EntPostHandover"("toUserId");
CREATE INDEX IF NOT EXISTS "EntPostHandover_fromUserId_idx" ON "EntPostHandover"("fromUserId");
