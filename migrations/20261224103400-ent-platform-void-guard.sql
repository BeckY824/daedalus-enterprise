-- 财务板块（T-1056）：批次作废的几条规矩，库里拦。
CREATE TRIGGER IF NOT EXISTS "EntPlatformSettle_void_same_write_ins" BEFORE INSERT ON "EntPlatformSettle" WHEN (NEW."status" = '已作废') <> (NEW."voidedAt" IS NOT NULL)
BEGIN
  SELECT RAISE(ABORT, '批次作废时状态和作废时间要一起写');
END;
CREATE TRIGGER IF NOT EXISTS "EntPlatformSettle_void_same_write" BEFORE UPDATE OF "status", "voidedAt" ON "EntPlatformSettle" WHEN (NEW."status" = '已作废') <> (NEW."voidedAt" IS NOT NULL) AND OLD."status" <> '已作废'
BEGIN
  SELECT RAISE(ABORT, '批次作废时状态和作废时间要一起写');
END;
CREATE TRIGGER IF NOT EXISTS "EntPlatformSettle_no_unvoid" BEFORE UPDATE OF "status", "voidedAt" ON "EntPlatformSettle" WHEN OLD."status" = '已作废' AND (NEW."status" <> '已作废' OR NEW."voidedAt" IS NULL)
BEGIN
  SELECT RAISE(ABORT, '作废了的批次不能改回来');
END;
CREATE TRIGGER IF NOT EXISTS "EntPlatformSettle_void_after_receipt" BEFORE UPDATE OF "status" ON "EntPlatformSettle" WHEN NEW."status" = '已作废' AND OLD."status" <> '已作废' AND EXISTS (SELECT 1 FROM "EntPlatformReceipt" WHERE "settleId" = NEW."id" AND "confirmedAt" IS NOT NULL AND "voidedAt" IS NULL)
BEGIN
  SELECT RAISE(ABORT, '这一批有确认过的到账，先撤到账再作废');
END;
CREATE TRIGGER IF NOT EXISTS "EntPlatformSettleItem_not_into_void" BEFORE INSERT ON "EntPlatformSettleItem" WHEN EXISTS (SELECT 1 FROM "EntPlatformSettle" WHERE "id" = NEW."settleId" AND "status" = '已作废')
BEGIN
  SELECT RAISE(ABORT, '这一批已经作废，不能再加单');
END;
CREATE TRIGGER IF NOT EXISTS "EntPlatformSettleItem_not_move_into_void" BEFORE UPDATE OF "settleId" ON "EntPlatformSettleItem" WHEN EXISTS (SELECT 1 FROM "EntPlatformSettle" WHERE "id" = NEW."settleId" AND "status" = '已作废')
BEGIN
  SELECT RAISE(ABORT, '这一批已经作废，不能再加单');
END;
