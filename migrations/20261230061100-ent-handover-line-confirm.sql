-- 跨业务线转让 / 交接确认的线（T-1752）。只加可空列，旧单不受影响。
ALTER TABLE "EntHandover" ADD COLUMN "lineConfirm" TEXT;
