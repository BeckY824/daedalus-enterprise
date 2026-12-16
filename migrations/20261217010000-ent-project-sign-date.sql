-- 188 / T-0431：项目「签约日期」（只有日期，北京日，存当天 00:00 北京时刻）。可空：没填的订单业绩照旧按第一次进订单那天算。
ALTER TABLE "Project" ADD COLUMN "signDate" DATETIME;
