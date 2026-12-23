-- 沟通录音（T-0519）：保存后对应的沟通编号（没保存 = 空）。只加列、不回填；索引在下一个文件，中断后重跑补得上。
ALTER TABLE "EntCoachRecording" ADD COLUMN "followUpId" TEXT;
