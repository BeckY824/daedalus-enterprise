-- 财务板块底座（T-1056）：同一份合同同时只能有一份没了结的变更。表是新的，没有老行会撞。
CREATE UNIQUE INDEX IF NOT EXISTS "EntContractChange_contract_open_uq" ON "EntContractChange"("contractId") WHERE "contractId" IS NOT NULL AND "status" IN ('待审', '已同意', '待重审');
