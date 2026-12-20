-- 疑似重复名键缓存的指纹（dupe-groups.ts 读指纹）要读 max(updatedAt)，增量取行按 updatedAt >= ?；没有索引时都是整表扫（正式库副本 8.6 万客户：指纹 18 → 12 ms、增量 6 → 0 ms）。只加索引、幂等。
-- 不加 (deletedAt, name) 覆盖索引：它在带 sqlite_stat1 的正式库上会被优先挑中，拖慢别的 deletedAt IS NULL 查询（客户列表首页 0 → 62 ms 等，T-0453 审查）。「在用且名字够长的客户数」仍走原有索引扫。
CREATE INDEX IF NOT EXISTS "Customer_updatedAt_idx" ON "Customer"("updatedAt");
