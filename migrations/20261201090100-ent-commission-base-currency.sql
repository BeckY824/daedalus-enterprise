-- 12-01 订单金额：底价填的时候记下当时提成卡显示的成交币种（可空；空 = 旧数据，按项目金额币种算）
ALTER TABLE "EntCommission" ADD COLUMN "basePriceCurrency" TEXT;
