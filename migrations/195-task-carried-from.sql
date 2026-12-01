-- 待办从谁手里接手带来（2026-12-01，客户 E-597 四.3）：换负责人搬待办时记原负责人姓名，页面标「从 某某 接手带来」。
-- 可空、不建外键（新建的、没换过人的都是空）。说明见 prisma/schema.prisma 的 Task.carriedFrom。
-- 一个文件只放一句 ADD COLUMN（README 第 4 条）
ALTER TABLE "Task" ADD COLUMN "carriedFrom" TEXT;
