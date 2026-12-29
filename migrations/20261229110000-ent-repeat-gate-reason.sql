-- T-1685 再次新建审批的拒绝原因（说明见 prisma/schema.prisma）。只加一列，不写数据。
ALTER TABLE "EntRepeatCreateGate" ADD COLUMN "rejectReason" TEXT;
