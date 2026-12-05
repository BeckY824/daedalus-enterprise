-- 离职交接 / 待交接「15 个工作日」改扣法定节假日的口径起日（原先写死在代码里，12-05 起改读 Setting）。
-- 把现值写进去：只补不覆盖（INSERT OR IGNORE），c2 上线后取到的值和原先代码里的一样。读不到时代码不启用节假日口径、记日志。
-- 这是迁移目录里第五个例外（只许往 Setting 补这一类「现值」，不许覆盖、不许写别的表），名单钉在 tests/migration-allowed-drops.ts 许可写设置的键。
INSERT OR IGNORE INTO "Setting" ("key", "value", "updatedAt") VALUES ('enterprise.handover_holiday_since', '"2026-12-02"', CAST(strftime('%s', 'now') AS INTEGER) * 1000);
