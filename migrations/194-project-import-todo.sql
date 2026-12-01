-- 11-30 客户 E-577：导入线索待办类（历史待补 / 待认领，可空，静态口径）
ALTER TABLE "Project" ADD COLUMN "importTodo" TEXT;
CREATE INDEX IF NOT EXISTS "Project_importTodo_idx" ON "Project"("importTodo");
