-- T-1816：成员「能用教练」。空 = 能用，老成员照旧
ALTER TABLE "EntMember" ADD COLUMN "canCoach" BOOLEAN;
