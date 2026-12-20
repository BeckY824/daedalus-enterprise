-- 疑似重复名键缓存的指纹（dupe-groups.ts 读指纹）：max(updatedAt) 和「在用且名字够长的客户数」每次进客户详情都要读，增量取行按 updatedAt >= ?。
-- 没有索引时都是整表扫（8.6 万客户 指纹 ~63 ms、增量 ~15 ms；有索引 ~8 ms / 0 ms）。只加索引、幂等。
CREATE INDEX IF NOT EXISTS "Customer_updatedAt_idx" ON "Customer"("updatedAt");
CREATE INDEX IF NOT EXISTS "Customer_deletedAt_name_idx" ON "Customer"("deletedAt", "name");
