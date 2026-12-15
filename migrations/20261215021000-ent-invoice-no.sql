-- 金额第二刀 E-1300：发票号码列（可空，老行为空；必填由代码管）。只加不改不删。
ALTER TABLE "EntProjectInvoice" ADD COLUMN "invoiceNo" TEXT;
