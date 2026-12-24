-- 财务板块底座（T-1056）：同一单不能进两个没作废的批次。只加一列可空的作废标记；表是新的，没有老行会撞。
ALTER TABLE "EntPlatformSettleItem" ADD COLUMN "voidedAt" DATETIME;
