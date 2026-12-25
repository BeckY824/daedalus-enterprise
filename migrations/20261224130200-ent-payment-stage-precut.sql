-- 付款阶段记下减款前各段是多少，减款作废、改小后照原样还（T-1112）。只加一个可空列；旧行空着走偏严的旧办法。
ALTER TABLE "EntPaymentStage" ADD COLUMN "preCutAmount" REAL;
