/** 查重领取那条沟通（同记沟通的必填：沟通方式 / 类型、内容、时间）；下一步是接手人的格，这里不收 */
export type 查重领取沟通 = { type: string; method?: string | null; initiator?: string | null; content: string; occurredAt: string };
