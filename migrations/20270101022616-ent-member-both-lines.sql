-- 成员「两边都做」单独存一格（T-1755）：原先 line 为空既是「没设」也是「两边都做」。只加列，老数据按 false。
ALTER TABLE "EntMember" ADD COLUMN "bothLines" BOOLEAN NOT NULL DEFAULT false;
