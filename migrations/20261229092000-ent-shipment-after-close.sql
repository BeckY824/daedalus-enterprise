-- T-1637：交付以后才提的补发，交付改回以后也不算新的一批
ALTER TABLE "EntShipment" ADD COLUMN "afterClose" BOOLEAN NOT NULL DEFAULT false;
