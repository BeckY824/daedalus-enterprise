-- 财务板块底座（T-1056）：EntProjectInvoice 加一列，不回填。一列一个文件，说明见 prisma/schema.prisma。
ALTER TABLE "EntProjectInvoice" ADD COLUMN "invoiceKind" TEXT;
