-- 沟通录音（T-0519）：录音行加「用途」（点评 / 沟通，老行一律点评）和保存后对应的沟通编号。只加列和索引、不回填、不重建表。说明见 prisma/schema.prisma 的 EntCoachRecording。
ALTER TABLE "EntCoachRecording" ADD COLUMN "purpose" TEXT NOT NULL DEFAULT '点评';
ALTER TABLE "EntCoachRecording" ADD COLUMN "followUpId" TEXT;
CREATE INDEX IF NOT EXISTS "EntCoachRecording_followUpId_idx" ON "EntCoachRecording"("followUpId");
