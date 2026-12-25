-- 结算确认前的付款阶段快照（T-1074）：撤销结算照它写回。可空，老的结算记录没有、走原来的重算。重跑报 duplicate column，入口脚本和 lib/db-bootstrap.ts 都只认这一种当作已经有了。
ALTER TABLE "EntProjectFinance" ADD COLUMN "settleSnapshot" TEXT;
