-- 12-09 客户列表按「转入时间」排序：每位客户取 CustomerOwnerLog 里 toOwnerId = 当前负责人的最大 at（相关子查询），走这条覆盖索引。只加索引、幂等
CREATE INDEX IF NOT EXISTS "CustomerOwnerLog_customerId_toOwnerId_at_idx" ON "CustomerOwnerLog"("customerId", "toOwnerId", "at");
