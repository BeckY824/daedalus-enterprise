-- 11-30 客户 E-604 三：导入后未沟通即放回公海小标（可空；= 放回那一刻的 pooledAt 才算现在带着）
ALTER TABLE "Project" ADD COLUMN "poolTagAt" DATETIME;
CREATE INDEX IF NOT EXISTS "Project_poolTagAt_idx" ON "Project"("poolTagAt");
