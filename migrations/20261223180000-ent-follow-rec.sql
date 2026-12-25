-- 沟通录音（T-0519）：录音行加「用途」（点评 / 沟通，老行一律点评）。只加列、不回填、不重建表；一个文件只加一列，中断后重跑补得上。说明见 prisma/schema.prisma 的 EntCoachRecording。
ALTER TABLE "EntCoachRecording" ADD COLUMN "purpose" TEXT NOT NULL DEFAULT '点评';
