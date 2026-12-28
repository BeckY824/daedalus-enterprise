-- T-1291 提成固定时记下当时的项目负责人：固定后换负责人，负责人那一份仍归他。只加一列、可空，老行为空（按项目现负责人，清点见 scripts/ent-commission-fixed-owner-check.ts）
ALTER TABLE "EntCommission" ADD COLUMN "fixedOwnerId" TEXT;
-- 同一刻每人的分配快照（JSON），老行为空 = 照现在的分配算
ALTER TABLE "EntCommission" ADD COLUMN "fixedShares" TEXT;
