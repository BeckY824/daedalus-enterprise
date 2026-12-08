-- 场景引导（二阶段 7.1，2026-12-08）：账号上打「引导已看过」标记。
-- guideSeen 默认 1：本迁移跑的那一次，库里已有的账号全部带标记（不弹）；之后「新建成员」的代码路径显式写 0（才弹），
-- 导入 / 开通脚本导入的成员显式写 1。全程不按创建时间判。guideDone 记已跳过的节点 id（逗号串）。
-- 只放 ADD COLUMN（README 第 4 条）。
ALTER TABLE "User" ADD COLUMN "guideSeen" BOOLEAN NOT NULL DEFAULT 1;
ALTER TABLE "User" ADD COLUMN "guideDone" TEXT NOT NULL DEFAULT '';
