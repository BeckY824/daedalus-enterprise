-- T-1041 单 5：离职交接认系统留痕。只加一个可空列，不回填
ALTER TABLE "ProjectNodeLog" ADD COLUMN "sysKind" TEXT;
