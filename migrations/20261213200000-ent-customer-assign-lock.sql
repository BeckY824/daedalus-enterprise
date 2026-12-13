-- 分配方式从项目推（1213A-B3）：Customer 加「人工锁定」标记一列，可空，不回填、不改任何现有数据。只放 ADD COLUMN（README 第 4 条）。说明见 prisma/schema.prisma 的 Customer.assignLock。
ALTER TABLE "Customer" ADD COLUMN "assignLock" TEXT;
