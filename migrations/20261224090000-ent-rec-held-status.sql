-- 录音自动放弃后文件留 1 天（T-0889）：记放弃前的状态，撤销 / 恢复时放回。只加列、不回填；一个文件只加一列，中断后重跑补得上。
ALTER TABLE "EntCoachRecording" ADD COLUMN "heldStatus" TEXT;
