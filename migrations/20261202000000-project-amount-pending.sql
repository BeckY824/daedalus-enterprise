-- 企业版项目「金额待核」（2026-12-02，客户 E-658 二：某单金额给不出，在合计里保留原值但标待核）。
-- amountPending：金额还没核实；照旧计入看板 / 数据页 / 渠道统计合计，列头注「含待核 N 单」。老项目一律 false。
-- 说明见 prisma/schema.prisma 的 Project.amountPending、lib/project/amount-pending.ts。只加不改；只放 ADD COLUMN（README 第 4 条）
ALTER TABLE "Project" ADD COLUMN "amountPending" BOOLEAN NOT NULL DEFAULT false;
