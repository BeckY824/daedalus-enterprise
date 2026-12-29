-- T-1638：外币到账被银行扣掉的手续费，和这笔到账同币种；空 = 没有
ALTER TABLE "EntProjectPayment" ADD COLUMN "bankFee" REAL;
