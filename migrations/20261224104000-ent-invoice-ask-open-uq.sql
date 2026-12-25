-- 开票申请在途只一张（T-1056）。EntInvoiceRequest 是本批新建的表（20261224100300），和本文件一起第一次上正式实例，
-- 建索引时表是空的，不会撞已有重复数据（迁移守卫也不许在这里改数据）。只加索引，回滚旧代码不受影响。
CREATE UNIQUE INDEX IF NOT EXISTS "EntInvoiceRequest_project_open_uq" ON "EntInvoiceRequest"("projectId") WHERE "status" = '待开';
