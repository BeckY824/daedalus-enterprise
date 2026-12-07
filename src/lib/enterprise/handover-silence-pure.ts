/**
 * 离职交接看板「超 N 天没有有效沟通」的纯判断（E-945 二）。
 * 单独成文件：HandoverView 是客户端组件，不能 import handover-silence.ts（那份连了 prisma / 服务端读数）。
 */

/** 「超 N 天」筛选的 N（E-945：90） */
export const 交接沉默筛选天数 = 90;

/** 超过 N 天（严格大于）；没有天数的不算超（没沟通过的另看） */
export const 超了 = (天: number | null | undefined, 阈 = 交接沉默筛选天数): boolean => typeof 天 === "number" && 天 > 阈;
