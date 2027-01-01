/** 查重领取那条沟通（同记沟通的必填：沟通方式 / 类型、内容、时间）；下一步是接手人的格，这里不收 */
export type 查重领取沟通 = { type: string; method?: string | null; initiator?: string | null; content: string; occurredAt: string };

/**
 * 领取时记的那条沟通的附件票（员工反馈 F-054「最次得能加个图片」）：领了就分给销售，领取人不是负责人、按沟通附件原规矩传不上；
 * 照建档向导签一张首条附件票给领取人（lib/enterprise/first-follow-ticket.ts：只认他 + 这条沟通，15 分钟），浏览器凭票把框里挑的截图 / 录音传上去
 */
export type 查重领取附件票 = { followUpId: string; 票: string };
