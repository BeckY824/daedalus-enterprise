-- 多收转抵原来的那份（T-1074）：记这笔里转过去多少。只加一个可空列。
ALTER TABLE "EntProjectPayment" ADD COLUMN "offsetAmount" REAL;
