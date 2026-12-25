-- 开票申请自己记这次的第三方付款方名称（T-1056）：EntInvoiceRequest 加一列，不回填。
ALTER TABLE "EntInvoiceRequest" ADD COLUMN "payerName" TEXT;
