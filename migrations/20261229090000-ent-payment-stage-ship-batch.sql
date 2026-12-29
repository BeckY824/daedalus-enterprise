-- T-1637：付款阶段指定按第几批发货起算；空 = 没指定，按最后一批
ALTER TABLE "EntPaymentStage" ADD COLUMN "shipBatch" INTEGER;
