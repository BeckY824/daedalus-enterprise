-- 设置页提速第一步（1214A-03）：操作日志两句——导出记录（action=export 按时间倒序取 200）、本月 AI 用量（action=ai_use 且时间 >= 月初）——
-- 原来只能走按时间的索引翻遍全表。用两条部分索引（只含这两种动作的行，几乎是空的），不建 (action, at) 全量索引：
-- 全量索引没有统计时，SQLite 会把「沟通改过没有」等查询带去翻 update 行（约占 93%），项目页一句从 0.1 毫秒变 70 毫秒。
-- 参数化的 action = ? 也能命中部分索引（Prisma 真语句核过）。只加索引、IF NOT EXISTS、可重复跑。
CREATE INDEX IF NOT EXISTS "AuditLog_export_at_idx" ON "AuditLog"("at") WHERE "action" = 'export';
CREATE INDEX IF NOT EXISTS "AuditLog_ai_use_at_idx" ON "AuditLog"("at") WHERE "action" = 'ai_use';
