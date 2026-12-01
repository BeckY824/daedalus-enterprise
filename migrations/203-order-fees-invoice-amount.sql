-- 12-01 客户 E-628：订单加「居间费」「其他费用」（与合同金额同币种、不另存币种），以及财务手改的可开票金额。
-- 都可空；历史不补录（不回填、不 UPDATE）。可开票金额 = 合同金额 − 居间费 − 其他费用，算出来用、不存；只有财务手改的那个值落库。
-- 说明见 prisma/schema.prisma 的 Project。只放 ADD COLUMN（README 第 4 条）；新迁移用时间戳命名（196–199 已占 / 冻结）。
ALTER TABLE "Project" ADD COLUMN "brokerFee" REAL;
ALTER TABLE "Project" ADD COLUMN "otherFee" REAL;
ALTER TABLE "Project" ADD COLUMN "invoiceAmountOverride" REAL;
