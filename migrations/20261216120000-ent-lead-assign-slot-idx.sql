-- 夜间 / 休息日轮次跨月接着轮：每人取「最近一次算数的非日常分到的时刻」（不限月份）走这条覆盖索引。只加索引、幂等。
CREATE INDEX IF NOT EXISTS "EntLeadAssign_toUserId_counted_slot_createdAt_idx" ON "EntLeadAssign"("toUserId", "counted", "slot", "createdAt");
