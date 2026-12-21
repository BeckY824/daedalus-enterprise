-- T-0497 每人选结算口径：固定提成时记口径、结算金额比例、币种（可空；空 = 结算底价口径，老数据一字不变）。只加列、幂等跳过
ALTER TABLE "EntCommission" ADD COLUMN "fixedMode" TEXT;
ALTER TABLE "EntCommission" ADD COLUMN "fixedRateAmount" REAL;
ALTER TABLE "EntCommission" ADD COLUMN "fixedCurrency" TEXT;
