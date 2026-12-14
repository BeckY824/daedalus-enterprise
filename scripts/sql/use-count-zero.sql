-- 功能使用计数 · 按周为 0 的功能（1215A-15）。只读。
-- 登记表的功能名（lib/enterprise/use-count-registry.ts）写在下面 VALUES 里，要和登记表保持一致（tests/ent-use-count.test.ts 守卫对拍）；
-- 每周 × 每个功能，当周一次都没人用的列出来。周内最近 26 周。
WITH reg("feature") AS (VALUES
  ('guide-agent'), ('prebrief-open'), ('review-open'), ('attach-usage-view'), ('guide-card-show'), ('guide-card-skip'),
  ('guide-video-open'), ('scene-pack-view'), ('scene-pack-preview'), ('dupe-trail-open'), ('proj-stage-tab'), ('settings-nav')
),
weeks(week_start) AS (
  SELECT date('now', '+8 hours', 'weekday 0', '-6 days', '-' || (7 * k) || ' days') FROM (
    SELECT 0 AS k UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7
    UNION ALL SELECT 8 UNION ALL SELECT 9 UNION ALL SELECT 10 UNION ALL SELECT 11 UNION ALL SELECT 12 UNION ALL SELECT 13 UNION ALL SELECT 14 UNION ALL SELECT 15
    UNION ALL SELECT 16 UNION ALL SELECT 17 UNION ALL SELECT 18 UNION ALL SELECT 19 UNION ALL SELECT 20 UNION ALL SELECT 21 UNION ALL SELECT 22 UNION ALL SELECT 23
    UNION ALL SELECT 24 UNION ALL SELECT 25)
)
SELECT w.week_start, r."feature"
FROM weeks w CROSS JOIN reg r
WHERE NOT EXISTS (
  SELECT 1 FROM "EntUseCount" u
  WHERE u."feature" = r."feature" AND u."day" >= w.week_start AND u."day" < date(w.week_start, '+7 days')
)
ORDER BY w.week_start DESC, r."feature";
