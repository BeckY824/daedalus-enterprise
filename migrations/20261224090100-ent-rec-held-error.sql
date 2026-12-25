-- 同上：放弃前的原因（整理失败那种带着），放回时一起还原。
ALTER TABLE "EntCoachRecording" ADD COLUMN "heldError" TEXT;
