-- T-0699 提成自定义公式：固定提成时记当时的公式和每一项的值（JSON 文本）。只加一列、可空，老行全空、照旧按原来的口径算，不回填；重跑跳过
ALTER TABLE "EntCommission" ADD COLUMN "fixedFormula" TEXT;
