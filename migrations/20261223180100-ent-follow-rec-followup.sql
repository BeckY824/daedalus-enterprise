-- 沟通录音（T-0519）：保存后对应的沟通编号（没保存 = 空）。只加列和索引、不回填。
ALTER TABLE "EntCoachRecording" ADD COLUMN "followUpId" TEXT;
CREATE INDEX IF NOT EXISTS "EntCoachRecording_followUpId_idx" ON "EntCoachRecording"("followUpId");
