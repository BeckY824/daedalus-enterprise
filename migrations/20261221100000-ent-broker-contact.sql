-- 居间费承接联系人（T-0499）：Project 加一列，可空、不回填、不动现有数据；加索引（删联系人置空时按它找项目）。联系人删了置空。说明见 prisma/schema.prisma 的 Project.brokerContactId
ALTER TABLE "Project" ADD COLUMN "brokerContactId" TEXT REFERENCES "Contact" ("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX IF NOT EXISTS "Project_brokerContactId_idx" ON "Project"("brokerContactId");
