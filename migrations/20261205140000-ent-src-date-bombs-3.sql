-- 12-05 起代码里不写死日期（第三批）：三处原先写死的时刻改读 Setting，这里把原值补进去，c2 上线后取到的值和原先代码里的一样。
--   entAttachCancelAt：取消挂靠上线日 12-05 00:00 北京 = 2026-12-04T16:00Z；enterprise.import_stuck_since：10-31 00:00 北京 = 2026-10-30T16:00Z；enterprise.import_tag_since：12-01 15:39 北京 = 2026-12-01T07:39Z。
-- 只补不覆盖（INSERT OR IGNORE）；同 20261205120000，只许往 Setting 补这一类「现值」，名单钉在 tests/migration-allowed-drops.ts 许可写设置的键。
INSERT OR IGNORE INTO "Setting" ("key", "value", "updatedAt") VALUES ('entAttachCancelAt', '"2026-12-04T16:00:00.000Z"', CAST(strftime('%s', 'now') AS INTEGER) * 1000);
INSERT OR IGNORE INTO "Setting" ("key", "value", "updatedAt") VALUES ('enterprise.import_stuck_since', '"2026-10-30T16:00:00.000Z"', CAST(strftime('%s', 'now') AS INTEGER) * 1000);
INSERT OR IGNORE INTO "Setting" ("key", "value", "updatedAt") VALUES ('enterprise.import_tag_since', '"2026-12-01T07:39:00.000Z"', CAST(strftime('%s', 'now') AS INTEGER) * 1000);
