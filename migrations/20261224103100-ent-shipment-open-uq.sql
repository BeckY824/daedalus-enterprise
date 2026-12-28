-- 财务板块底座（T-1056）：一个项目同时只有一份没发出去的发货申请。表是新的，没有老行会撞。
-- T-1387：已发货、等签收的不再占位（能提下一批），条件多了「已发货」，改带 2 的新名字；老名字由 20261228090000-ent-shipment-open-uq-drop.sql 删
CREATE UNIQUE INDEX IF NOT EXISTS "EntShipment_project_open_uq2" ON "EntShipment"("projectId") WHERE "status" NOT IN ('已取消', '已签收', '已发货');
