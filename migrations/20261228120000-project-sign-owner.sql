-- 签约负责人（T-1487）：进订单那一刻的负责人，之后转手不变；签约业绩按它归人，空的退回现在的负责人（lib/project/sign-owner.ts）。
-- 不建外键；老订单的值迁移里不许 UPDATE，由脚本另补。
ALTER TABLE "Project" ADD COLUMN "signOwnerId" TEXT;
CREATE INDEX IF NOT EXISTS "Project_signOwnerId_idx" ON "Project"("signOwnerId");
