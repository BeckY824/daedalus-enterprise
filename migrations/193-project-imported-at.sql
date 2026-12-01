-- 11-30 客户 E-577：导入标记（导入写进来的项目落库时刻，可空；老数据由启动时的回填一次补，lib/project/import-history-db.ts）
ALTER TABLE "Project" ADD COLUMN "importedAt" DATETIME;
