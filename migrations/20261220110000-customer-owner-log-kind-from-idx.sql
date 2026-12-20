-- T-0565 ①：停用下级建的客户，市场管理按「没有从他转出的离职交接换负责人记录」（CustomerOwnerLog kind = deactivate AND fromOwnerId = 他）并进可见范围，给这个条件加索引。只加索引、幂等。
-- 带 sqlite_stat1 的正式库上新索引没有统计行，已用 tests/ent-inactive-creator-index.test.ts 钉：按客户查转让记录的几条走原索引，不被它抢走。
CREATE INDEX IF NOT EXISTS "CustomerOwnerLog_kind_fromOwnerId_idx" ON "CustomerOwnerLog"("kind", "fromOwnerId");
