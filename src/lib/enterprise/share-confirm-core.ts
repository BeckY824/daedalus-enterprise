/**
 * 共享确认 · 纯判断（1213A-H10，Even E-1136 05 / E-1139 02 / E-1141 2B）。不碰库，界面和单测都能引。
 *
 * 口径（以 Even 原话为准）：
 *   - 在别人负责的客户名下自建项目 → 项目先挂「待客户负责人确认」，期间不算项目数、不进统计
 *   - 同意不用写理由；拒绝必须写理由，项目作废、要换联系人重建
 *   - 满 90 分钟没处理：提醒双方（客户负责人、建的人）+ 客户负责人的直属上级（没上级转系统管理员），只提醒一次；满 24 小时自动作废
 *   - 周末、节假日照常计时（2B）；夜里也不停表（只有提醒的发送走免打扰）
 *   - 客户负责人停用 / 离职：确认转给他的直属上级，没上级转系统管理员
 */
export const 共享确认通知种类 = "共享确认";
export const 提醒分钟 = 90;
export const 作废小时 = 24;
const 分 = 60_000;
const 时 = 60 * 分;

export type 状态 = "待确认" | "已同意" | "已拒绝" | "已作废";

/** 拒绝没写理由的那句（服务端、界面同一句） */
export const 拒绝要写理由话 = "拒绝要写理由：告诉建项目的人为什么不同意，他好换联系人重新建";
export const 理由最长 = 200;

/** 申请那一刻起还剩多少毫秒作废（负数 = 已满） */
export function 剩余毫秒(申请: Date, 现在: Date): number {
  return 申请.getTime() + 作废小时 * 时 - 现在.getTime();
}

/** 界面上那句「还剩 N 小时」：不足 1 小时按分钟，向上取整不让人看到 0 小时还没作废 */
export function 剩余话(申请: Date, 现在: Date): string {
  const 毫 = 剩余毫秒(申请, 现在);
  if (毫 <= 0) return "已到时间，马上自动作废";
  if (毫 < 时) return `还剩 ${Math.max(1, Math.ceil(毫 / 分))} 分钟`;
  return `还剩 ${Math.ceil(毫 / 时)} 小时`;
}

export function 该作废(申请: Date, 现在: Date): boolean {
  return 剩余毫秒(申请, 现在) <= 0;
}

/** 满 90 分钟、没提醒过、还没满 24 小时 = 该提醒（夜里发不发另判，见 share-confirm.ts） */
export function 该提醒(申请: Date, 提醒过: Date | null, 现在: Date): boolean {
  if (提醒过) return false;
  const 过 = 现在.getTime() - 申请.getTime();
  return 过 >= 提醒分钟 * 分 && !该作废(申请, 现在);
}

/**
 * 要不要走待确认（纯判断，开关另查）：自建（项目负责人就是建的人）、客户有负责人且不是建的人。
 * 客户负责人自己建的项目不用确认（E-1137 第 5 点）；指定给别人 / 自动分配 / 公海 / 定时这些不是「自建」，不触发
 */
export function 走待确认(o: { 我: string; 项目负责人: string; 客户负责人: string | null | undefined; 自建: boolean }): boolean {
  return o.自建 && o.项目负责人 === o.我 && !!o.客户负责人 && o.客户负责人 !== o.我;
}

/** 给客户建项目的分配方式序号（0 指定 / 1 自动 / 2 公海捞取 / 3 暂不分配 / 4 个人自持，lib/enterprise/assign-use.ts）里算「自建」的：暂不分配、个人自持（建好都在建的人名下）；没带分配方式 = 默认自己负责 */
export const 自建的分配方式 = new Set<number | null | undefined>([undefined, null, 3, 4]);

/** 提醒、作废里「客户负责人」那一位在界面上的叫法（人名查不到时） */
export const 负责人叫法 = "客户负责人";

/** 一条待确认（首页待办、项目页精简页用） */
export type 待确认行 = {
  projectId: string; 项目名: string; 客户id: string; 客户名: string; 建的人id: string; 建的人名: string; 确认人名: string;
  申请于: string; 剩余: string; 状态: 状态; 拒绝理由: string | null; 联系人名: string | null;
};
