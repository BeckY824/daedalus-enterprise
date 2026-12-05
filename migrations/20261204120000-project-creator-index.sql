-- E-846：项目创建人只读可见，读范围多了 creatorId = 我 一支，销售列表 / 计数按它走索引
CREATE INDEX IF NOT EXISTS "Project_creatorId_idx" ON "Project"("creatorId");
