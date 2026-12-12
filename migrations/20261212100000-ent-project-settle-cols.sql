-- 金额第一刀·底座（1212A-67A）：Project 加结算九列，全部可空，不回填、不改任何现有数据。只放 ADD COLUMN（README 第 4 条）。
ALTER TABLE "Project" ADD COLUMN "settleAmount" REAL;
ALTER TABLE "Project" ADD COLUMN "settleCurrency" TEXT;
ALTER TABLE "Project" ADD COLUMN "settleStatus" TEXT;
ALTER TABLE "Project" ADD COLUMN "settleSource" TEXT;
ALTER TABLE "Project" ADD COLUMN "settleById" TEXT;
ALTER TABLE "Project" ADD COLUMN "settleAt" DATETIME;
ALTER TABLE "Project" ADD COLUMN "settleConfirmedById" TEXT;
ALTER TABLE "Project" ADD COLUMN "settleConfirmedAt" DATETIME;
ALTER TABLE "Project" ADD COLUMN "invoicedAmount" REAL;
