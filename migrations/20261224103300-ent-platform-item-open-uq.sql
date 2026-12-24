-- 财务板块底座（T-1056）：一个项目只能在一个没作废的批次里；批次作废时同一笔放开。和加列分两个文件：全新库上加列那句报列已存在，同一个文件后面的句子会被整个跳过。
CREATE UNIQUE INDEX IF NOT EXISTS "EntPlatformSettleItem_project_open_uq" ON "EntPlatformSettleItem"("projectId") WHERE "voidedAt" IS NULL;
CREATE TRIGGER IF NOT EXISTS "EntPlatformSettle_void_items" AFTER UPDATE OF "status" ON "EntPlatformSettle" WHEN NEW."status" = '已作废'
BEGIN
  UPDATE "EntPlatformSettleItem" SET "voidedAt" = COALESCE(NEW."voidedAt", CAST(strftime('%s','now') AS INTEGER) * 1000) WHERE "settleId" = NEW."id" AND "voidedAt" IS NULL;
END;
