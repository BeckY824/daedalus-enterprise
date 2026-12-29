-- 功能使用计数 · 按周为 0 的功能（1215A-15 / 15b）。只读。用法：sqlite3 -readonly <库文件> < scripts/sql/use-count-zero.sql
-- 登记表的功能名和开关（lib/enterprise/use-count-registry.ts）写在下面 VALUES 里，要和登记表保持一致（tests/ent-use-count.test.ts 守卫对拍）。
-- 只列「有计数数据以后」的周（第一条计数所在的周起，到本周止；最多 26 周）：功能刚上线之前的周不报 0。
-- status：「没打开」= 这个功能受能力开关管、开关（Setting enterprise.cap.<键>）没拨开，不是没人用；「没人用」= 开着（或没有开关）但当周一次都没有。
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
  ('page-line-fixes', NULL),
  ('page-plans', NULL),
  ('page-overview', NULL),
  ('page-channels', NULL),
  ('page-invoicing', NULL),
  ('page-shipping', NULL),
  ('page-settings', NULL),
  ('page-delete-requests', NULL),
  ('page-contacts', NULL),
  ('page-messages', NULL),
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
first_day("d") AS (SELECT MIN("day") FROM "EntUseCount"),
weeks(week_start) AS (
  SELECT MAX(date("d", 'weekday 0', '-6 days'), date('now', '+8 hours', 'weekday 0', '-6 days', '-175 days')) FROM first_day WHERE "d" IS NOT NULL
  UNION ALL
  SELECT date(week_start, '+7 days') FROM weeks WHERE date(week_start, '+7 days') <= date('now', '+8 hours')
)
SELECT w.week_start, r."feature",
       CASE WHEN r."switch" IS NOT NULL AND COALESCE((SELECT "value" FROM "Setting" WHERE "key" = 'enterprise.cap.' || r."switch"), 'false') <> 'true'
            THEN '没打开' ELSE '没人用' END AS status
FROM weeks w CROSS JOIN reg r
WHERE NOT EXISTS (
  SELECT 1 FROM "EntUseCount" u
  WHERE u."feature" = r."feature" AND u."day" >= w.week_start AND u."day" < date(w.week_start, '+7 days')
)
ORDER BY w.week_start DESC, r."feature";
