-- 财务板块（T-1056）：作废了的批次不许再有新的确认到账、明细不许清掉作废标记，库里拦（和作废同时点时，后到的那个拦在这）。
CREATE TRIGGER IF NOT EXISTS "EntPlatformReceipt_no_confirm_void_ins" BEFORE INSERT ON "EntPlatformReceipt" WHEN NEW."confirmedAt" IS NOT NULL AND NEW."voidedAt" IS NULL AND EXISTS (SELECT 1 FROM "EntPlatformSettle" WHERE "id" = NEW."settleId" AND "status" = '已作废')
BEGIN
  SELECT RAISE(ABORT, '这一批已经作废，不能再确认到账');
END;
CREATE TRIGGER IF NOT EXISTS "EntPlatformReceipt_no_confirm_void" BEFORE UPDATE OF "confirmedAt", "voidedAt", "settleId" ON "EntPlatformReceipt" WHEN NEW."confirmedAt" IS NOT NULL AND NEW."voidedAt" IS NULL AND EXISTS (SELECT 1 FROM "EntPlatformSettle" WHERE "id" = NEW."settleId" AND "status" = '已作废')
BEGIN
  SELECT RAISE(ABORT, '这一批已经作废，不能再确认到账');
END;
CREATE TRIGGER IF NOT EXISTS "EntPlatformSettleItem_keep_void" BEFORE UPDATE OF "voidedAt" ON "EntPlatformSettleItem" WHEN NEW."voidedAt" IS NULL AND EXISTS (SELECT 1 FROM "EntPlatformSettle" WHERE "id" = NEW."settleId" AND "status" = '已作废')
BEGIN
  SELECT RAISE(ABORT, '这一批已经作废，明细不能改回来');
END;
