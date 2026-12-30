-- 转让时选「原负责人留在项目组」（T-1752）。只加可空列，旧单为空 = 不留。
ALTER TABLE "EntHandover" ADD COLUMN "keepInTeam" BOOLEAN;
