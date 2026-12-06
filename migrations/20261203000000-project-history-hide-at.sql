-- 12-02 客户 E-679 / E-62k：历史导入项目默认隐藏标记（可空；写入脚本写入的时刻，不是 pooledAt）
ALTER TABLE "Project" ADD COLUMN "historyHideAt" DATETIME;
