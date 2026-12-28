/**
 * 迁移目录里唯一许可的删除（2026-10-29，migrations/066-drop-trade-tables.sql）：外贸订单 / 供应商整套 7 张表，
 * 只许 `DROP TABLE IF EXISTS` 这一种写法，顺序先子表后父表。tests/migrations.test.ts、tests/migration-files-guard.test.ts 共用这一份。
 * 每次启动 016 / 017 / 023 先把它们建成空表、066 再删，重跑多少遍都不抛。名单只许删、不许往里加——
 * 要删别的表，先想清楚老库上的数据怎么办（migrations/README.md 第 3 条）。
 */
export const 许可删除的表 = ["FollowUpOrder", "TradeOrderNode", "TradeOrderDoc", "TradeOrderPurchase", "SupplierQuote", "TradeOrder", "Supplier"];
export const 许可删除的文件 = "066-drop-trade-tables.sql";

/**
 * 迁移目录里唯一许可的重建（2026-11-01，migrations/107-ent-blocker-title.sql）：EntBlocker 建新表 → 拷数据 → 删旧表 → 改名，
 * 把老库 followUpId 的 NOT NULL + 级联改成可空 + ON DELETE SET NULL（SQLite 改不了列约束）。
 * 只认下面这一个形状（tests/migrations.test.ts「107 重建」那几条钉死），其余文件照旧只许加。
 * 第一句是不带 IF NOT EXISTS 的记号索引：已重建过 / 全新安装都会抛 already exists，整个文件跳过。
 */
export const 许可重建的文件 = "107-ent-blocker-title.sql";
export const 许可重建的表 = "EntBlocker";
/** 去注释、按分号切开、压成单行后，107 必须一句不差是这个顺序（列名清单另验） */
export const 许可重建的语句: RegExp[] = [
  /^CREATE INDEX "EntBlocker_followUpId_idx" ON "EntBlocker"\("followUpId"\)$/,
  /^PRAGMA foreign_keys=OFF$/,
  /^BEGIN$/,
  /^CREATE TABLE IF NOT EXISTS "EntBlocker_107" \(.*"followUpId" TEXT,.*FOREIGN KEY \("followUpId"\) REFERENCES "FollowUp" \("id"\) ON DELETE SET NULL ON UPDATE CASCADE \)$/,
  /^INSERT INTO "EntBlocker_107" \([^)]*\) SELECT [^;]* FROM "EntBlocker"$/,
  /^DROP TABLE "EntBlocker"$/,
  /^ALTER TABLE "EntBlocker_107" RENAME TO "EntBlocker"$/,
  /^CREATE UNIQUE INDEX IF NOT EXISTS "EntBlocker_code_key" ON "EntBlocker"\("code"\)$/,
  /^CREATE INDEX IF NOT EXISTS "EntBlocker_projectId_status_idx" ON "EntBlocker"\("projectId", "status"\)$/,
  /^CREATE INDEX IF NOT EXISTS "EntBlocker_assigneeId_status_idx" ON "EntBlocker"\("assigneeId", "status"\)$/,
  /^CREATE INDEX IF NOT EXISTS "EntBlocker_followUpId_idx" ON "EntBlocker"\("followUpId"\)$/,
  /^COMMIT$/,
  /^PRAGMA foreign_keys=ON$/,
];
/** 去注释后按分号切句、压空白；两个守卫测试共用 */
export const 切句 = (sql: string) =>
  sql
    .replace(/--[^\n]*/g, "")
    .split(";")
    .map((s) => s.replace(/\s+/g, " ").trim())
    .filter(Boolean);

/**
 * 迁移目录里第三个例外（2026-11-14，migrations/141-search-trigram.sql）：客户搜索的三字索引（FTS5 trigram）。
 * 它们只是索引（源表照旧是唯一的数据，随时能按源表重建），要靠触发器跟着源表写、每次启动按源表补齐 / 删掉对不上的，
 * 所以这一份许可 INSERT / DELETE / CREATE VIRTUAL TABLE / CREATE TRIGGER，**但只许写下面这两张索引表**，不碰任何业务表；
 * 不许 UPDATE、DROP。tests/migrations.test.ts、tests/migration-files-guard.test.ts 共用这一份
 */
export const 许可搜索索引的文件 = "141-search-trigram.sql";
export const 许可搜索索引的表 = ["CustomerSearch", "CustomerExtraSearch"];
/** 触发器挂在哪几张源表上 */
export const 许可搜索索引的源表 = ["Customer", "CustomerExtra"];

/**
 * 迁移目录里第五个例外（2026-12-05，12-05 起新规矩「代码里不写死日期」）：把原先写死在代码里的起点 / 起日以 Setting 现值的形式在部署时补进去。
 * 只许 `INSERT OR IGNORE INTO "Setting"`（只补不覆盖）这一种写法，键只许下面名单里的；不碰别的表、不许 UPDATE / DELETE / DROP。
 */
export const 许可写设置的文件们 = ["20261205120000-ent-handover-holiday-since.sql", "20261205130000-ent-pending-claim-since.sql", "20261205140000-ent-src-date-bombs-3.sql"];
export const 许可写设置的键 = ["enterprise.handover_holiday_since", "enterprise.pending_claim_since", "enterprise.pending_claim_stuck_since", "entAttachCancelAt", "enterprise.import_stuck_since", "enterprise.import_tag_since"];
export const 许可写设置的语句 = new RegExp(`^INSERT OR IGNORE INTO "Setting" \\("key", "value", "updatedAt"\\) VALUES \\('(?:${许可写设置的键.join("|").replace(/\./g, "\\.")})', '[^']*', CAST\\(strftime\\('%s', 'now'\\) AS INTEGER\\) \\* 1000\\)$`);
/**
 * 迁移目录里第四个例外（2026-12-03，migrations/20261203200000-phone-key-dot.sql）：号键替换表加了「.」，式子变了，
 * 老名字的五个号键表达式索引、141 的六个老触发器要删掉（新的由 021 / 137 / 142 / 156 / 141 用带 2 的新名字建）。
 * 只许 `DROP INDEX|TRIGGER IF EXISTS "<名单里的名字>"` 这一种写法，不碰任何表和数据。名单只许删、不许往里加。
 */
export const 许可清理号键的文件 = "20261203200000-phone-key-dot.sql";
export const 许可删除的索引 = ["Customer_phoneKey_idx", "Contact_phoneKey_idx", "ContactMethod_kind_valueKey_idx", "CustomerExtra_wechatPhoneKey_idx", "CustomerExtra_whatsappPhoneKey_idx"];
export const 许可删除的触发器 = ["CustomerSearch_ai", "CustomerSearch_ad", "CustomerSearch_au", "CustomerExtraSearch_ai", "CustomerExtraSearch_ad", "CustomerExtraSearch_au"];
export const 许可清理号键的语句 = new RegExp(`^DROP (?:INDEX IF EXISTS "(?:${许可删除的索引.join("|")})"|TRIGGER IF EXISTS "(?:${许可删除的触发器.join("|")})")$`);

/**
 * 换新名的唯一索引：老的那张单独一份文件删掉（T-1387，发货提单占位的口径变了，新索引在 20261224103100）。
 * 整份文件只许这一句，一个字不差；不碰表和数据，重跑没有东西可删也不报错。名单只许删、不许往里加。
 */
export const 许可换掉的索引文件 = "20261228090000-ent-shipment-open-uq-drop.sql";
export const 许可换掉的索引语句 = 'DROP INDEX IF EXISTS "EntShipment_project_open_uq";';

/**
 * 只拦不写的触发器（体里只有一句 RAISE，不碰任何数据）：只许下面这几份财务迁移里的这几个名字（T-1056）。
 * 两份守卫先把它们整句拿掉再查；别的文件、别的名字、体里多一句，照旧红。名单按文件逐个点名，要和文件里的正好相等。
 */
export const 许可拦写触发器: Record<string, string[]> = {
  "20261224103300-ent-platform-item-open-uq.sql": ["EntPlatformSettleItem_one_open_ins", "EntPlatformSettleItem_one_open"],
  "20261224103400-ent-platform-void-guard.sql": [
    "EntPlatformSettle_void_same_write_ins",
    "EntPlatformSettle_void_same_write",
    "EntPlatformSettle_no_unvoid",
    "EntPlatformSettle_void_after_receipt",
    "EntPlatformSettleItem_not_into_void",
    "EntPlatformSettleItem_not_move_into_void",
  ],
  "20261224103500-ent-platform-void-confirm-guard.sql": ["EntPlatformReceipt_no_confirm_void_ins", "EntPlatformReceipt_no_confirm_void"],
};
export const 拦写触发器 = /^CREATE TRIGGER IF NOT EXISTS "(\w+)" BEFORE (?:INSERT|UPDATE OF "\w+"(?:, "\w+")*) ON "\w+" WHEN [^;]*?\s+BEGIN\s+SELECT RAISE\(ABORT, '[^';]*'\);\s+END;/gm;
/** 把这份文件里点了名的拦写触发器整句拿掉（sql 是去掉注释的原文） */
export const 去拦写触发器 = (f: string, sql: string) => sql.replace(拦写触发器, (句, 名: string) => (许可拦写触发器[f]?.includes(名) ? "" : 句));
