-- 号键加「.」（2026-12-03，产品待办：「+33 123.45.67.89」存成「33123.45.67.89」，连写数字搜不到、查不出重）。
-- 号键替换表（src/lib/phone.ts）尾部加了「.」，号键 SQL 式子多一层。表达式索引的式子变了、同名的老索引按 IF NOT EXISTS 不会重建，
-- 所以：021 / 137 / 142 / 156 里的五个号键索引改成带 2 的新名字（式子是新的，启动时由各自的文件建），141 的六个触发器也改名带 2（回填里按新式子补）；
-- 这一份只把老名字的删掉（老索引查询认不出了、留着只会拖慢写入；老触发器留着会和新的同时写、号键存成旧式子）。
-- 删的都是索引 / 触发器，不碰任何业务表和数据；老库没有它们、全新安装没有它们也不抛（IF EXISTS）。每次启动整个重跑，第二遍什么也不删。
-- 耗时：c2 约 2 万客户，五个索引各一次（本机 2 万行实测见 PR 说明）；141 只重刷号码里带「.」的行的号键。
DROP INDEX IF EXISTS "Customer_phoneKey_idx";
DROP INDEX IF EXISTS "Contact_phoneKey_idx";
DROP INDEX IF EXISTS "ContactMethod_kind_valueKey_idx";
DROP INDEX IF EXISTS "CustomerExtra_wechatPhoneKey_idx";
DROP INDEX IF EXISTS "CustomerExtra_whatsappPhoneKey_idx";
DROP TRIGGER IF EXISTS "CustomerSearch_ai";
DROP TRIGGER IF EXISTS "CustomerSearch_ad";
DROP TRIGGER IF EXISTS "CustomerSearch_au";
DROP TRIGGER IF EXISTS "CustomerExtraSearch_ai";
DROP TRIGGER IF EXISTS "CustomerExtraSearch_ad";
DROP TRIGGER IF EXISTS "CustomerExtraSearch_au";
