-- 创建人只读（E-602 / F-058）：按创建人找他建的客户名单（visibility.ts 创建人客户编号），CustomerCreator 原来只有 customerId 主键
CREATE INDEX IF NOT EXISTS "CustomerCreator_userId_idx" ON "CustomerCreator"("userId");
