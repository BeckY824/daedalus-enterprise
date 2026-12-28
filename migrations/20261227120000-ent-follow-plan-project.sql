-- T-1360：待办 / 跟进计划选填的项目（E-1666）。可空、不回填；不共用 FollowPlan.projectId（转让和可见规则读它）。只放 ADD COLUMN（README 第 4 条）
ALTER TABLE "FollowPlan" ADD COLUMN "tagProjectId" TEXT;
ALTER TABLE "Task" ADD COLUMN "tagProjectId" TEXT;
