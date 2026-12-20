-- 金额第二刀 E-1300：同号跨订单声明「含几个订单」。
ALTER TABLE "EntProjectInvoice" ADD COLUMN "orderCount" INTEGER;
