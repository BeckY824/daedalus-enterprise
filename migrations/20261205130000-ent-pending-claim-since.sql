-- 待认领两个「沟通起点」（原先写死在代码里，12-05 起改读 Setting）：补建那支 11-17 00:00 北京 = 2026-11-16T16:00Z，卡着那支 11-30 17:30 北京 = 2026-11-30T09:30Z。
-- 把原值写进去：只补不覆盖（INSERT OR IGNORE），c2 上线后取到的值和原先代码里的一样。读不到时代码对应那一支不启用（取不到任何项目）、记日志。
-- 同 20261205120000：只许往 Setting 补这一类「现值」，不许覆盖、不许写别的表，名单钉在 tests/migration-allowed-drops.ts 许可写设置的键。
INSERT OR IGNORE INTO "Setting" ("key", "value", "updatedAt") VALUES ('enterprise.pending_claim_since', '"2026-11-16T16:00:00.000Z"', CAST(strftime('%s', 'now') AS INTEGER) * 1000);
INSERT OR IGNORE INTO "Setting" ("key", "value", "updatedAt") VALUES ('enterprise.pending_claim_stuck_since', '"2026-11-30T09:30:00.000Z"', CAST(strftime('%s', 'now') AS INTEGER) * 1000);
