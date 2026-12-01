-- 成员「公海两线都看」（2026-11-29，E-494 r3 / E-506）：系统管理员给没设业务线的人单设，公海内贸外贸两线都能看、能领。
-- 只影响公海看 / 领（lib/enterprise/pool-line.ts 公海看领范围），不改线索分配（lead-assign 不读它）。0 = 没勾。
-- 只放 ADD COLUMN（README 第 4 条）
ALTER TABLE "EntMember" ADD COLUMN "poolBoth" BOOLEAN NOT NULL DEFAULT false;
