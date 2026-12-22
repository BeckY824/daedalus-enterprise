-- T-0219 历史留存项目标记：Project.legacyAt（可空；只由部署后的打标脚本写，界面、导入、接口都不写）。ADD COLUMN 单独成文件，不夹建表（migration-files-guard）。
ALTER TABLE "Project" ADD COLUMN "legacyAt" DATETIME;
