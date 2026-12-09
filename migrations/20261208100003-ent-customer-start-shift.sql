-- E-1021：计时起算往后挪 0 至 9 天的小表。没记录 = 0；撤回 = 清表（DELETE 由写入脚本做，迁移只建表）。
CREATE TABLE IF NOT EXISTS "EntCustomerStartShift" (
    "customerId" TEXT NOT NULL PRIMARY KEY,
    "days" INTEGER NOT NULL,
    "basis" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "EntCustomerStartShift_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
