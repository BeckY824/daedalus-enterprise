/**
 * 改节点事务内的分段计时（T-0722，3703 实操：点完成节点到落库 5–9 秒、15 秒事务超时一次，慢在哪一步不知道）。
 * 只在单步 >= 慢步毫秒 时打一行结构化日志：步名、毫秒、projectId；不打任何业务内容（客户名、备注、金额都不进）。
 * 零行为变化：不改步的先后、不吞错（步抛错照抛，仍计时）、不改返回值；默认开，没有开关。
 * 计时器和输出口可注入，用例用它们，不依赖真实时间。
 */
export const 慢步毫秒 = 500;

export type 慢步记录 = { 事件: "改节点慢步"; 步名: string; 毫秒: number; projectId: string };

const 默认计时器 = (): number => performance.now();
const 默认输出 = (行: 慢步记录): void => { console.warn(`[改节点慢步] ${JSON.stringify(行)}`); };

let 计时器: () => number = 默认计时器;
let 输出: (行: 慢步记录) => void = 默认输出;

/** 仅用例用：换计时器 / 输出口；不传 = 还原 */
export function 设计时注入(x?: { 计时器?: () => number; 输出?: (行: 慢步记录) => void }): void {
  计时器 = x?.计时器 ?? 默认计时器;
  输出 = x?.输出 ?? 默认输出;
}

/** 包一步异步活：原样返回结果 / 原样抛错；耗时 >= 慢步毫秒 才记一行（记日志本身出错也不影响业务） */
export async function 计步<T>(步名: string, projectId: string, 做: () => Promise<T>): Promise<T> {
  const 起 = 计时器();
  try {
    return await 做();
  } finally {
    try {
      const 毫秒 = Math.round(计时器() - 起);
      if (毫秒 >= 慢步毫秒) 输出({ 事件: "改节点慢步", 步名, 毫秒, projectId: String(projectId ?? "") });
    } catch { /* 日志不挡业务 */ }
  }
}
