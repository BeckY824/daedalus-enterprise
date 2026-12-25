-- 财务板块底座（T-1056）：EntProjectPayment 加一列，不回填。一列一个文件，说明见 prisma/schema.prisma。
ALTER TABLE "EntProjectPayment" ADD COLUMN "backfill" BOOLEAN NOT NULL DEFAULT false;
