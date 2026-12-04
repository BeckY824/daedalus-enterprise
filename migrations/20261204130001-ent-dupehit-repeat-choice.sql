-- E-850：撞号台账加「这次是不是重复咨询」的结果和「不是同一客户」理由（说明见 prisma/schema.prisma EntDupeHit.repeatChoice）。只放 ADD COLUMN（见 README 第 4 条）。
ALTER TABLE "EntDupeHit" ADD COLUMN "repeatChoice" TEXT;
ALTER TABLE "EntDupeHit" ADD COLUMN "repeatReason" TEXT;
