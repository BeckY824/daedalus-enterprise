-- 金额第二刀 E-1300：发票号码查重放到库层（两人同时录同号，后到的被库挡住，不靠先查后写）。可重复跑。
-- 1. 同一个项目里，没作废的发票号码不重复
CREATE UNIQUE INDEX IF NOT EXISTS "EntProjectInvoice_project_no_active_uq" ON "EntProjectInvoice"("projectId", "invoiceNo") WHERE "voidedAt" IS NULL AND "invoiceNo" IS NOT NULL;
-- 2. 同一个号码，没作废的「首张」只有一张（跨订单时后到的要先看首张的声明）
CREATE UNIQUE INDEX IF NOT EXISTS "EntProjectInvoice_no_head_active_uq" ON "EntProjectInvoice"("invoiceNo") WHERE "voidedAt" IS NULL AND "noHead" = 1 AND "invoiceNo" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "EntProjectInvoice_invoiceNo_idx" ON "EntProjectInvoice"("invoiceNo");
