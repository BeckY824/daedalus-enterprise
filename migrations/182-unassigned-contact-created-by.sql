-- 联系人移出后撤销 / 挂回不丢贡献人（2026-11-28，Z7 审查 M2，P-挂靠-03）：移出时 Contact.createdById 带进这一列，挂回时带回去。
-- 空 = 老数据或本来就没有贡献人。不建外键（同 Contact.createdById，migrations/135）。规矩同 006：加列单独一个文件、只放 ADD COLUMN。
ALTER TABLE "UnassignedContact" ADD COLUMN "createdById" TEXT;
