-- T-1387：第一批发出后就能提第二批。老的唯一索引把「已发货」也算占位，这里删掉；新的在 20261224103100-ent-shipment-open-uq.sql。
-- 只删一个索引，不碰表和数据；没有它也不抛，每次启动重跑第二遍什么也不做。
DROP INDEX IF EXISTS "EntShipment_project_open_uq";
