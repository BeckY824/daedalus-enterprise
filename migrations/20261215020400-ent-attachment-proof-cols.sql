-- 金额第二刀 A 单：附件加两列，回款凭证挂回款、发票附件挂发票。可空、不回填；不建外键（同 followUpId）。只放 ADD COLUMN 和配套索引。
ALTER TABLE "Attachment" ADD COLUMN "paymentId" TEXT;
ALTER TABLE "Attachment" ADD COLUMN "invoiceId" TEXT;
CREATE INDEX IF NOT EXISTS "Attachment_paymentId_idx" ON "Attachment"("paymentId");
CREATE INDEX IF NOT EXISTS "Attachment_invoiceId_idx" ON "Attachment"("invoiceId");
