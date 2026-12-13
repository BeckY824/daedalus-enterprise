-- 录音断网续传第六轮（1213A）：录音行记「当前这次录音的幂等号」，服务端凭它拒绝别的入口 / 别的标签页 / 迟到请求动同一段。只加列、可空、不回填。说明见 prisma/schema.prisma 的 EntCoachRecording.recToken。
ALTER TABLE "EntCoachRecording" ADD COLUMN "recToken" TEXT;
