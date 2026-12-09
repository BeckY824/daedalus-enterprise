-- AI 用量（T-0208）：结算行加可空列 tokensOut，老行为空、不回填。只放 ADD COLUMN（README 第 4 条）。
ALTER TABLE "EntCreditSettle" ADD COLUMN "tokensOut" INTEGER;
