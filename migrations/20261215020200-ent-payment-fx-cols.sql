-- 金额第二刀 A 单：回款加汇率与财务确认列，全部可空或有默认值，不回填、不改任何现有数据。只放 ADD COLUMN（README 第 4 条）。说明见 prisma/schema.prisma 的 EntProjectPayment。
ALTER TABLE "EntProjectPayment" ADD COLUMN "fxRate" REAL;
ALTER TABLE "EntProjectPayment" ADD COLUMN "fxRateDay" TEXT;
ALTER TABLE "EntProjectPayment" ADD COLUMN "fxSource" TEXT;
ALTER TABLE "EntProjectPayment" ADD COLUMN "fxManual" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "EntProjectPayment" ADD COLUMN "fxManualReason" TEXT;
ALTER TABLE "EntProjectPayment" ADD COLUMN "confirmedById" TEXT;
ALTER TABLE "EntProjectPayment" ADD COLUMN "confirmedAt" DATETIME;
