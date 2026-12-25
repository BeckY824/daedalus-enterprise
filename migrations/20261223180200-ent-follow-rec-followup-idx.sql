-- 沟通录音（T-0519）：按沟通编号找录音的索引。单独一个文件：和加列放一起时，中断后重跑会停在重复列、索引补不上。
CREATE INDEX IF NOT EXISTS "EntCoachRecording_followUpId_idx" ON "EntCoachRecording"("followUpId");
