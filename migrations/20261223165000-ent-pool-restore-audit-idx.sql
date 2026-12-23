-- T-0969：公海分配在事务里逐位客户数「恢复有效」日志（restore-count.ts），原来每位翻二十几万行客户日志，一次分几十位就超时。
-- 用部分索引（只含 pool-restore 的行，几十条），不建 (action, at) 全量索引，理由见 20261214000000。只加索引、可重复跑。
CREATE INDEX IF NOT EXISTS "AuditLog_pool_restore_at_idx" ON "AuditLog"("at") WHERE "action" = 'pool-restore';
