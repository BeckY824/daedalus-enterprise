-- 渠道余额提醒（T-1135）：Channel 加一列 balanceLineCurrency，可空。只放一句 ADD COLUMN（README 第 4 条）。
ALTER TABLE "Channel" ADD COLUMN "balanceLineCurrency" TEXT;
