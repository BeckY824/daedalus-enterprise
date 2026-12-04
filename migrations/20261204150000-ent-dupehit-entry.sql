-- E-850 审查追加 7：撞号台账加「来源入口」（服务端写，建档向导 / 空；说明见 prisma/schema.prisma EntDupeHit.entry）。只放 ADD COLUMN（见 README 第 4 条）。
ALTER TABLE "EntDupeHit" ADD COLUMN "entry" TEXT;
