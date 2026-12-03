-- 12-02 E-679：公海页「被隐藏的历史导入客户」先取带标记的客户集，部分索引让它只扫带标记的项目；没标记的库里是空索引
CREATE INDEX IF NOT EXISTS "Project_historyHideAt_cust_idx" ON "Project"("customerId") WHERE "historyHideAt" IS NOT NULL AND "deletedAt" IS NULL;
-- 覆盖索引：「有项目不满足隐藏条件」的客户集只扫索引、不回表
CREATE INDEX IF NOT EXISTS "Project_hide_cover_idx" ON "Project"("customerId", "pooledAt", "historyHideAt") WHERE "deletedAt" IS NULL;
