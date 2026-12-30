-- 负责人本人转让先过直属上级审核（T-1752 第二步）。只加可空列，旧单不受影响。
ALTER TABLE "EntHandover" ADD COLUMN "reviewerId" TEXT;
ALTER TABLE "EntHandover" ADD COLUMN "reviewedAt" DATETIME;
