-- 「没联系上」销售填的时刻（T-1372）：callbackAt 会被待裁定停表往后挪
ALTER TABLE "EntNoReach" ADD COLUMN "saidAt" DATETIME;
