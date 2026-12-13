-- 设置页提速第一步（1214A-03）：操作日志按（动作, 时间）查的两句——导出记录（action=export 按时间倒序取 200）、
-- 本月 AI 用量（action=ai_use 且时间 >= 月初）——原来只能走按时间的索引翻遍全表。只加索引、IF NOT EXISTS、可重复跑。
CREATE INDEX IF NOT EXISTS "AuditLog_action_at_idx" ON "AuditLog"("action", "at");
