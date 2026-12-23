-- T-0967：新建客户查号时联系人微信格原来整表扫（contact-dedupe.ts 跨类SQL.联系人号键），8.6 万联系人一遍几十毫秒、一次新建约 9 遍。
-- 那句是「原样比 或 带分隔符的老写法按号键比」，两半各要一条，少一条 SQLite 就仍整表扫。第二条只含带分隔符的行（一千来条）。
-- 式子和条件要和 跨类SQL.联系人号键 原样一致，查询计划才认（tests/ent-contact-dedupe.test.ts 钉着）。只加索引、可重复跑。
CREATE INDEX IF NOT EXISTS "Contact_wechatKey_idx" ON "Contact"(lower(trim("wechat")));
CREATE INDEX IF NOT EXISTS "Contact_wechatPhoneKey2_idx" ON "Contact"(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace("wechat", '０', '0'), '１', '1'), '２', '2'), '３', '3'), '４', '4'), '５', '5'), '６', '6'), '７', '7'), '８', '8'), '９', '9'), ' ', ''), '　', ''), '-', ''), '－', ''), '—', ''), '(', ''), ')', ''), '（', ''), '）', ''), '+', ''), '.', '')) WHERE "wechat" GLOB '*[^0-9a-zA-Z_@.]*';
