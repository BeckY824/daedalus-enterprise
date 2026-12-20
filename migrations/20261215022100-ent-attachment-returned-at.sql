-- 金额第二刀 E-1300②：凭证退回（时刻）。可空，空 = 没退回过。退回的行留着作痕迹，不删。只加不改不删。
ALTER TABLE "Attachment" ADD COLUMN "returnedAt" DATETIME;
