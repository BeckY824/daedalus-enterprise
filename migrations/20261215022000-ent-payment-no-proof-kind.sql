-- 金额第二刀 E-1300④：回款加「没凭证确认时选了什么」一列（cash 现金 / later 凭证后补）。可空、不回填，老行为空。只加不改不删。
ALTER TABLE "EntProjectPayment" ADD COLUMN "noProofKind" TEXT;
