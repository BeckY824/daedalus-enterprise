-- T-0972：查文字号（微信号、邮箱）时联系人老三格原来整表扫（contact-dedupe.ts 跨类SQL.联系人文字号），8.6 万联系人一遍三四百毫秒、存一次联系人约 3 遍。
-- 微信、电话两半已有索引（20261223165100、142），这里补邮箱和「电话格里有大写字母」两半；都只收用得上的行（邮箱一千来条，电话几乎没有）。
-- 式子和条件要和 跨类SQL.联系人文字号 原样一致，查询计划才认（tests/ent-contact-dedupe.test.ts 钉着）。只加索引、可重复跑。
CREATE INDEX IF NOT EXISTS "Contact_emailKey_idx" ON "Contact"(lower(trim("email"))) WHERE "email" <> '';
CREATE INDEX IF NOT EXISTS "Contact_phoneKeyLower_idx" ON "Contact"(lower(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace("phone", '０', '0'), '１', '1'), '２', '2'), '３', '3'), '４', '4'), '５', '5'), '６', '6'), '７', '7'), '８', '8'), '９', '9'), ' ', ''), '　', ''), '-', ''), '－', ''), '—', ''), '(', ''), ')', ''), '（', ''), '）', ''), '+', ''), '.', ''))) WHERE "phone" GLOB '*[A-Z]*';
