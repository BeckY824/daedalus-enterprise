-- 金额第二刀 E-1300②：凭证退回（谁退的）。可空，不建外键。
ALTER TABLE "Attachment" ADD COLUMN "returnedById" TEXT;
