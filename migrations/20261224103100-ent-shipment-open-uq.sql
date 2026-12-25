-- 财务板块底座（T-1056）：一个项目同时只有一份在走的发货申请。表是新的，没有老行会撞。
CREATE UNIQUE INDEX IF NOT EXISTS "EntShipment_project_open_uq" ON "EntShipment"("projectId") WHERE "status" NOT IN ('已取消', '已签收');
