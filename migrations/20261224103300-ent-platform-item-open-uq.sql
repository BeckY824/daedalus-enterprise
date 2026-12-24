-- 财务板块底座（T-1056）：一个项目只能在一个没作废的批次里。批次作废了自然放开：加单那一刻现查批次状态，不在明细行上记作废标记（迁移不许改数据）。
CREATE TRIGGER IF NOT EXISTS "EntPlatformSettleItem_one_open_ins" BEFORE INSERT ON "EntPlatformSettleItem" WHEN EXISTS (SELECT 1 FROM "EntPlatformSettleItem" i JOIN "EntPlatformSettle" s ON s."id" = i."settleId" WHERE i."projectId" = NEW."projectId" AND s."status" <> '已作废')
BEGIN
  SELECT RAISE(ABORT, '这个订单已经在另一个没作废的批次里');
END;
CREATE TRIGGER IF NOT EXISTS "EntPlatformSettleItem_one_open" BEFORE UPDATE OF "projectId", "settleId" ON "EntPlatformSettleItem" WHEN EXISTS (SELECT 1 FROM "EntPlatformSettleItem" i JOIN "EntPlatformSettle" s ON s."id" = i."settleId" WHERE i."projectId" = NEW."projectId" AND i."id" <> OLD."id" AND s."status" <> '已作废')
BEGIN
  SELECT RAISE(ABORT, '这个订单已经在另一个没作废的批次里');
END;
