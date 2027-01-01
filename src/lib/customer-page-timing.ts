/**
 * 客户页读数的分段计时（T-0854，写法照 lib/project/step-timing.ts）：完成节点后整页偶尔多 2 秒，查是哪一步。
 * 只在一步 >= 慢步毫秒 时打一行：步名、毫秒、用户编号、客户编号；名字、号码、正文一律不进。
 * 零行为变化：原样返回结果 / 原样抛错；计时、记日志出错都不影响页面。
 * 量的是从包上这一步到它回来：接在别的步后面的（项目区等项目列表）含等前一步的时间。
 */
import { 慢步毫秒 } from "@/lib/biz-core/step-timing";

export type 客户页慢步记录 = { 事件: "客户页慢步"; 步名: string; 毫秒: number; userId: string; customerId: string };

const 默认计时器 = (): number => performance.now();
const 默认输出 = (行: 客户页慢步记录): void => { console.warn(`[客户页慢步] ${JSON.stringify(行)}`); };
let 计时器 = 默认计时器, 输出 = 默认输出;

/** 仅用例用：换计时器 / 输出口；不传 = 还原 */
export function 设客户页计时注入(x?: { 计时器?: () => number; 输出?: (行: 客户页慢步记录) => void }): void {
  计时器 = x?.计时器 ?? 默认计时器;
  输出 = x?.输出 ?? 默认输出;
}

export function 页面看钟(): number {
  try { return 计时器(); } catch { return NaN; }
}

/** 编号是地址里带来的，不像编号的不进日志 */
const 认号 = (v: string) => (/^[\w-]{1,64}$/.test(v) ? v : "");

export function 记页面慢步(步名: string, userId: string, customerId: string, 起: number): void {
  try {
    const 毫秒 = Math.round(计时器() - 起);
    if (毫秒 >= 慢步毫秒) 输出({ 事件: "客户页慢步", 步名, 毫秒, userId: 认号(userId), customerId: 认号(customerId) });
  } catch { /* 日志不挡页面 */ }
}

/** 一次页面渲染用一个：计(步名, promise 或现成值) */
export function 页面计步(userId: string, customerId: string) {
  return async <T,>(步名: string, 做: T): Promise<Awaited<T>> => {
    const 起 = 页面看钟();
    try {
      return await 做;
    } finally {
      记页面慢步(步名, userId, customerId, 起);
    }
  };
}
