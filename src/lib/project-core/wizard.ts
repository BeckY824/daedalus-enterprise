/** 从 lib/project/wizard 拆出来、企业版也要用的那几个：只靠底层，说明见原文件 */

export export const 项目名上限 = 60;

export export type 规整好的沟通 = { type: string; method: string | null; initiator: string | null; content: string; occurredAt: Date; nextStepAt: Date | null; nextStepText: string | null };
