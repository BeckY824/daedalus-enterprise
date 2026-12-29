-- T-1386-五：客户退回只记一笔。三列可空、不回填。只放 ADD COLUMN（README 第 4 条）
ALTER TABLE "EntShipment" ADD COLUMN "returnedAt" DATETIME;
ALTER TABLE "EntShipment" ADD COLUMN "returnedById" TEXT;
ALTER TABLE "EntShipment" ADD COLUMN "returnReason" TEXT;
