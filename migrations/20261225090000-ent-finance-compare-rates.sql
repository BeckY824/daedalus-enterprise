-- 比价用汇率（T-1056）：1 外币 = 几人民币，只用来和参考底价比，存成 {"USD":7.1}。可空；重跑报 duplicate column 当作已经有了。
ALTER TABLE "EntProjectFinance" ADD COLUMN "compareRates" TEXT;
