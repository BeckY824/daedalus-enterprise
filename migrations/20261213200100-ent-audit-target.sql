-- 批量操作记录按客户可查（1213A-B3）：批量操作的对象清单表，只加表、IF NOT EXISTS、不建外键、不回填。说明见 prisma/schema.prisma 的 AuditLogTarget。
CREATE TABLE IF NOT EXISTS "AuditLogTarget" (
    "auditLogId" TEXT NOT NULL,
    "entity" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    PRIMARY KEY ("auditLogId", "entityId")
);
CREATE INDEX IF NOT EXISTS "AuditLogTarget_entity_entityId_idx" ON "AuditLogTarget"("entity", "entityId");
