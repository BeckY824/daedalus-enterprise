/** 「同款回款」的样子（解耦，T-1707）：回款、退款、合同三处的「照记」框共用；判的规矩在 payment-dup.ts */
export type 同款回款 = { ids: string[]; 笔: string[] };
