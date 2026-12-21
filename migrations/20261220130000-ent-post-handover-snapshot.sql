-- T-0565② 审后修复 R2：接任登记时存快照（原岗位人此刻已停用的直属下属 userId 的 JSON 数组），可见只认快照里的人。
-- 只加一列（加列的迁移单独一个文件，见 README 第 4 条）；不回填：上线前没有这张表的数据。
ALTER TABLE "EntPostHandover" ADD COLUMN "snapshot" TEXT NOT NULL DEFAULT '[]';
