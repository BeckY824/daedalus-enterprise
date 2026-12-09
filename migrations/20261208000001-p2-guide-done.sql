-- 场景引导（二阶段 7.1）：已跳过的节点 id（逗号串）。只放 ADD COLUMN（README 第 4 条）。
ALTER TABLE "User" ADD COLUMN "guideDone" TEXT NOT NULL DEFAULT '';
