-- 付款阶段分清原来的和新加的（T-1056）。只加一个可空列；回滚旧代码不受影响。
ALTER TABLE "EntPaymentStage" ADD COLUMN "part" TEXT;
