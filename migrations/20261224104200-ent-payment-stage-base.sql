-- 付款阶段记下录的时候的金额，应收变了每次从它重算（T-1056）。只加一个可空列；旧行空着按现值当底。
ALTER TABLE "EntPaymentStage" ADD COLUMN "baseAmount" REAL;
