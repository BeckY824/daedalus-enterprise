-- 企业版客户背调（2026-11-12）：背调结果单独存结构化状态，不再存成一条「背调｜」跟进、不进沟通记录、不写客户资料字段。
-- 每跑完一次一行（每位客户可多行，客户详情左栏取最新一行），发起人存 id + 名字（不建外键，同 Channel.createdById）。
-- 说明见 prisma/schema.prisma 的 EntCustomerResearch。各版本都建这张空表，只有企业版写、读；客户删了随客户级联。
-- 规矩同 088：只加表、IF NOT EXISTS、每次启动整个重跑。老的「背调｜」跟进不迁移。
CREATE TABLE IF NOT EXISTS "EntCustomerResearch" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "customerId" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "report" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdByName" TEXT NOT NULL,
    "usage" TEXT NOT NULL DEFAULT '{}',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "EntCustomerResearch_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "EntCustomerResearch_customerId_createdAt_idx" ON "EntCustomerResearch"("customerId", "createdAt");
CREATE INDEX IF NOT EXISTS "EntCustomerResearch_createdById_createdAt_idx" ON "EntCustomerResearch"("createdById", "createdAt");
