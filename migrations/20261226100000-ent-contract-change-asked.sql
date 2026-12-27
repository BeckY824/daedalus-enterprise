-- 合同变更转待重审时存原申请数（newAmount 会改成签回的数）。可空、不回填；说明见 prisma/schema.prisma 的 EntContractChange。只放 ADD COLUMN（README 第 4 条）
ALTER TABLE "EntContractChange" ADD COLUMN "askedAmount" REAL;
ALTER TABLE "EntContractChange" ADD COLUMN "askedCurrency" TEXT;
