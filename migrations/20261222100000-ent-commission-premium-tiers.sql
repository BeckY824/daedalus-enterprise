-- T-0698 溢价按金额分档：固定提成时记当时的溢价档位（JSON 文本）和拿来比档的汇率（人民币 / 没用到 = 空）。只加两列、都可空，老行全空、照旧按单一比例算；重跑跳过
ALTER TABLE "EntCommission" ADD COLUMN "fixedPremiumTiers" TEXT;
ALTER TABLE "EntCommission" ADD COLUMN "fixedTierFxRate" REAL;
