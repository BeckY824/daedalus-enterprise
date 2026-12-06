-- 回避名单根因（E-417 包 1，Customer 一半）：同 20261203220000-pool-prev-owner-project.sql，列和索引跟各自的表走。
-- 老数据的值迁移里不许 UPDATE，由 scripts/pool-prev-owner-backfill.ts 回填。
ALTER TABLE "Customer" ADD COLUMN "poolPrevOwnerId" TEXT;
CREATE INDEX IF NOT EXISTS "Customer_poolPrevOwnerId_idx" ON "Customer"("poolPrevOwnerId");
