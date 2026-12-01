-- 企业版项目「提成已线下结清」标记（2026-11-30，客户 E-564 第 1 条，选 A）。
-- commissionOfflineSettledAt：标记时刻（空 = 没标）；commissionOfflineSettledById：谁标的（留痕另在 AuditLog，撤销时清空）。
-- 标了的项目：固定实际提成不再生成，底价照样能填能存（lib/project/commission-db.ts 固定实际提成）。只有系统管理员能标 / 撤销
-- （lib/project/commission-offline.ts）。老项目一律不标，存量由 scripts/ent-commission-offline-mark.ts 按名单打。
-- 旧版本代码不读这两列照常能跑；只加不改。只放 ADD COLUMN（README 第 4 条）。编号：原 196 与 main 的 196-followplan-carried-from 撞号，改用 14 位时间戳 20261203100000（三位编号只许到 199）
ALTER TABLE "Project" ADD COLUMN "commissionOfflineSettledAt" DATETIME;
ALTER TABLE "Project" ADD COLUMN "commissionOfflineSettledById" TEXT;
