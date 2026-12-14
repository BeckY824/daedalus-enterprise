-- 功能使用总表（1215A-15b）：每个功能一行 × 每周，几个人、几次、来源（计数表 / 操作日志）。只读，总控每周照跑：
--   sqlite3 -readonly -header -column <库文件> < scripts/sql/use-count-all.sql
-- 两份映射：reg = 计数表里的功能（lib/enterprise/use-count-registry.ts 登记表，守卫对拍）；amap = 操作日志（AuditLog）里能数的动作（动作 + 对象类型）。
-- 周 = 周一起算，北京日；只列有数据以后的周（两个来源里最早的一条所在周起，最多 26 周）。status：没打开 = 受开关管且开关没拨开；
-- 没人用 = 当周 0 人（开着或没有开关）。没映射的操作日志动作合成一行 audit-other，方便看映射漏了多少。
WITH reg("feature", "switch") AS (VALUES
  ('guide-agent', NULL),
  ('prebrief-open', NULL),
  ('review-open', 'review-card'),
  ('attach-usage-view', NULL),
  ('guide-card-show', 'onboarding-guide'),
  ('guide-card-skip', 'onboarding-guide'),
  ('guide-video-open', 'onboarding-guide'),
  ('scene-pack-view', 'scene-pack'),
  ('scene-pack-preview', 'scene-pack'),
  ('dupe-trail-open', NULL),
  ('proj-stage-tab', NULL),
  ('settings-nav', NULL),
  ('page-dashboard', NULL),
  ('page-customers', NULL),
  ('page-cust-detail', NULL),
  ('page-cust-dupes', NULL),
  ('page-cust-merge', NULL),
  ('page-projects', NULL),
  ('page-proj-detail', NULL),
  ('page-proj-attach', NULL),
  ('page-proj-cold', NULL),
  ('page-proj-handover', NULL),
  ('page-pool', NULL),
  ('page-pool-approvals', NULL),
  ('page-leads', NULL),
  ('page-plans', NULL),
  ('page-overview', NULL),
  ('page-channels', NULL),
  ('page-invoicing', NULL),
  ('page-settings', NULL),
  ('page-contacts', NULL),
  ('page-coach-desk', 'coach-desk'),
  ('page-coach-preview', NULL),
  ('page-skill-score', 'skill-score'),
  ('page-script-library', 'script-library'),
  ('page-objections', NULL),
  ('page-feishu-inbox', NULL),
  ('bell-open', NULL),
  ('global-search', NULL),
  ('cust-ai-drawer', NULL),
  ('cust-history', NULL),
  ('proj-view-toggle', NULL),
  ('plans-drawer', NULL),
  ('report-drill', NULL),
  ('channel-drawer', NULL),
  ('proj-customer-card', NULL),
  ('whats-new-all', NULL)
),
amap("feature", "action", "entity") AS (VALUES
  ('audit-create-customer', 'create', 'Customer'),
  ('audit-update-customer', 'update', 'Customer'),
  ('audit-assign-customer', 'assign', 'Customer'),
  ('audit-pool-customer', 'pool', 'Customer'),
  ('audit-claim-customer', 'claim', 'Customer'),
  ('audit-pool-restore-customer', 'pool-restore', 'Customer'),
  ('audit-merge-customer', 'merge', 'Customer'),
  ('audit-merge-undo-customer', 'merge-undo', 'Customer'),
  ('audit-merge-request-customer', 'merge-request', 'Customer'),
  ('audit-delete-customer', 'delete', 'Customer'),
  ('audit-create-project', 'create', 'Project'),
  ('audit-update-project', 'update', 'Project'),
  ('audit-merge-project', 'merge', 'Project'),
  ('audit-pool-assign-project', 'pool-assign', 'Project'),
  ('audit-create-contact', 'create', 'Contact'),
  ('audit-update-contact', 'update', 'Contact'),
  ('audit-create-followup', 'create', 'FollowUp'),
  ('audit-update-followup', 'update', 'FollowUp'),
  ('audit-create-followplan', 'create', 'FollowPlan'),
  ('audit-update-followplan', 'update', 'FollowPlan'),
  ('audit-create-task', 'create', 'Task'),
  ('audit-update-task', 'update', 'Task'),
  ('audit-create-channel', 'create', 'Channel'),
  ('audit-update-channel', 'update', 'Channel'),
  ('audit-create-attachment', 'create', 'Attachment'),
  ('audit-convert-lead', 'convert', 'Lead'),
  ('audit-update-lead', 'update', 'Lead'),
  ('audit-create-entblocker', 'create', 'EntBlocker'),
  ('audit-update-entcommission', 'update', 'EntCommission'),
  ('audit-create-entscript', 'create', 'EntScript'),
  ('audit-update-entcoachrecording', 'update', 'EntCoachRecording'),
  ('audit-update-entrecordingstar', 'update', 'EntRecordingStar'),
  ('audit-ai_use-ai', 'ai_use', 'Ai'),
  ('audit-ai_apply-ai', 'ai_apply', 'Ai'),
  ('audit-ai_undo-ai', 'ai_undo', 'Ai'),
  ('audit-handover-user', 'handover', 'User'),
  ('audit-view-as-user', 'view-as', 'User'),
  ('audit-update-setting', 'update', 'Setting')
),
aud AS (
  SELECT a."userId", a."action", a."entity",
         date(CASE WHEN typeof(a."at") IN ('integer', 'real') THEN datetime(a."at" / 1000, 'unixepoch', '+8 hours') ELSE datetime(a."at", '+8 hours') END) AS day
  FROM "AuditLog" a
),
first_day("d") AS (
  SELECT MIN("d") FROM (SELECT MIN("day") AS "d" FROM "EntUseCount" UNION ALL SELECT MIN(day) FROM aud)
),
weeks(week_start) AS (
  SELECT MAX(date("d", 'weekday 0', '-6 days'), date('now', '+8 hours', 'weekday 0', '-6 days', '-175 days')) FROM first_day WHERE "d" IS NOT NULL
  UNION ALL
  SELECT date(week_start, '+7 days') FROM weeks WHERE date(week_start, '+7 days') <= date('now', '+8 hours')
),
feat("feature", "source", "switch") AS (
  SELECT "feature", '计数表', "switch" FROM reg
  UNION ALL SELECT "feature", '操作日志', NULL FROM amap
  UNION ALL SELECT 'audit-other', '操作日志', NULL
),
hits("feature", "source", "week_start", "userId") AS (
  SELECT u."feature", '计数表', date(u."day", 'weekday 0', '-6 days'), u."userId" FROM "EntUseCount" u
  UNION ALL
  SELECT COALESCE(m."feature", 'audit-other'), '操作日志', date(a.day, 'weekday 0', '-6 days'), a."userId"
  FROM aud a LEFT JOIN amap m ON m."action" = a."action" AND m."entity" = a."entity"
),
times("feature", "week_start", "n") AS (
  SELECT "feature", date("day", 'weekday 0', '-6 days'), SUM("n") FROM "EntUseCount" GROUP BY 1, 2
)
SELECT w.week_start, f."feature", f."source",
       COUNT(DISTINCT h."userId") AS people,
       CASE WHEN f."source" = '计数表' THEN COALESCE((SELECT t."n" FROM times t WHERE t."feature" = f."feature" AND t."week_start" = w.week_start), 0) ELSE COUNT(h."userId") END AS times,
       CASE WHEN COUNT(h."userId") > 0 THEN '有人用'
            WHEN f."switch" IS NOT NULL AND COALESCE((SELECT "value" FROM "Setting" WHERE "key" = 'enterprise.cap.' || f."switch"), 'false') <> 'true' THEN '没打开'
            ELSE '没人用' END AS status
FROM weeks w CROSS JOIN feat f
LEFT JOIN hits h ON h."feature" = f."feature" AND h."source" = f."source" AND h."week_start" = w.week_start
GROUP BY w.week_start, f."feature", f."source"
ORDER BY w.week_start DESC, f."source", times DESC, f."feature";
