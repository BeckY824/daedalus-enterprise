-- 公海业务线（2026-11-28，E-494）：系统管理员给判不出内贸 / 外贸的公海客户、项目设的线。
-- 只由「设公海业务线」写；公海判线链条（lib/enterprise/pool-line.ts 公海线of）最后一格只认它，不再复用 flowLine。空 = 没设过。
-- 只放 ADD COLUMN（README 第 4 条）。号取 184：182 / 183 被在飞的分支占了
ALTER TABLE "Customer" ADD COLUMN "poolLine" TEXT;
ALTER TABLE "Project" ADD COLUMN "poolLine" TEXT;
