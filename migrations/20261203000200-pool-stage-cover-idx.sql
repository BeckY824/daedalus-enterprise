-- 12-02 E-679 公海页提速：公海客户属性名单（商机池 / 订单池的客户 id，unified-pool-db.ts 公海客户属性名单）按客户分组取名下项目的阶段 + 结局，
-- 覆盖索引让它只扫索引、不回项目表（6.9 万项目：整表扫 ~95 ms → ~25 ms）
CREATE INDEX IF NOT EXISTS "Project_cust_stage_idx" ON "Project"("customerId", "phase", "result") WHERE "deletedAt" IS NULL;
