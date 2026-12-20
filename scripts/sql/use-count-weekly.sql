-- 功能使用计数 · 按周按功能：几个人用、用了几次（1215A-15）。只读。周 = 周一起算（北京日 day 是 YYYY-MM-DD 字符串）。
-- 用法：sqlite3 -readonly <库文件> < scripts/sql/use-count-weekly.sql
SELECT date("day", 'weekday 0', '-6 days') AS week_start,   -- 该日所在周的周一
       "feature",
       COUNT(DISTINCT "userId") AS people,
       SUM("n")                 AS times
FROM "EntUseCount"
GROUP BY week_start, "feature"
ORDER BY week_start DESC, times DESC;
