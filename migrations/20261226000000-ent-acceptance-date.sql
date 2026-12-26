-- 验收日期单独一格（T-1157）：可空，不回填。说明见 prisma/schema.prisma 的 Project。只放 ADD COLUMN（README 第 4 条）
ALTER TABLE "Project" ADD COLUMN "acceptanceDate" DATETIME;
