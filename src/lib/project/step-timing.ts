/**
 * 改节点的分段计时（T-0722，3703 实操：点完成节点到落库 5–9 秒、15 秒事务超时一次，慢在哪一步不知道）。给开发看的服务日志，不是「项目在节点停留多久」。
 * 只在一段 >= 慢步毫秒 时打一行：步名、毫秒、projectId、第几轮；不打任何业务内容（客户名、项目名、备注、金额都不进）。
 * 零行为变化：不改步的先后、不多查库、不吞错（抛错照抛原来那个，仍计时）、不改返回值；默认开，没有开关。
 * 计时器和输出口可注入，用例用它们，不依赖真实时间。
 */
import type { Prisma } from "@/generated/prisma";
import { 事务超时错误, 库忙错误 } from "@/lib/check-then-write";

export const 慢步毫秒 = 500;

/** 第几轮 = 第几次进到事务里（撞锁会整段重来）；不在 改节点 的事务里的步没有这一格 */
export type 慢步记录 = { 事件: "改节点慢步"; 步名: string; 毫秒: number; projectId: string; 第几轮?: number };

const 默认计时器 = (): number => performance.now();
const 默认输出 = (行: 慢步记录): void => { console.warn(`[改节点慢步] ${JSON.stringify(行)}`); };

let 计时器: () => number = 默认计时器;
let 输出: (行: 慢步记录) => void = 默认输出;

/** 仅用例用：换计时器 / 输出口；不传 = 还原 */
export function 设计时注入(x?: { 计时器?: () => number; 输出?: (行: 慢步记录) => void }): void {
  计时器 = x?.计时器 ?? 默认计时器;
  输出 = x?.输出 ?? 默认输出;
}

/** 从 起 到现在够慢才记一行；记日志本身出错不影响业务 */
function 记慢(步名: string, projectId: string, 起: number, 第几轮: number): void {
  try {
    const 毫秒 = Math.round(计时器() - 起);
    if (毫秒 >= 慢步毫秒) 输出({ 事件: "改节点慢步", 步名, 毫秒, projectId: String(projectId ?? ""), ...(第几轮 ? { 第几轮 } : {}) });
  } catch { /* 日志不挡业务 */ }
}

/** 包一步异步活：原样返回结果 / 原样抛错；耗时 >= 慢步毫秒 才记一行 */
export async function 计步<T>(步名: string, projectId: string, 做: () => Promise<T>, 第几轮 = 0): Promise<T> {
  const 起 = 计时器();
  try {
    return await 做();
  } finally {
    记慢(步名, projectId, 起, 第几轮);
  }
}

type 事务回调<R> = (tx: Prisma.TransactionClient) => Promise<R>;

/**
 * 一次 改节点 用一个：步 = 包一步；整笔 = 包住 查完再写，把交给它的回调用 包() 包一下。多记两种：
 *   等开事务：从调用 查完再写（重来的从上一轮回调结束）到回调第一行；连着几次没开成的合成一行。最后也没开成的，抛错时补记
 *   整笔：查完再写 从调用到返回，成功、抛错、超时都记一次
 */
export function 改节点计时(projectId: string) {
  let 轮 = 0;
  const 步 = <T,>(名: string, 做: () => Promise<T>): Promise<T> => 计步(名, projectId, 做, 轮);
  async function 整笔<T>(写: (包: <R>(fn: 事务回调<R>) => 事务回调<R>) => Promise<T>): Promise<T> {
    const 起 = 计时器();
    let 等起 = 起, 回调错: unknown = null;
    try {
      return await 写((fn) => async (tx) => {
        记慢("等开事务", projectId, 等起, ++轮);
        try {
          return await fn(tx);
        } catch (e) {
          回调错 = e;
          throw e;
        } finally {
          等起 = 计时器();
        }
      });
    } catch (e) {
      // 一次都没进去，或重来时没再开成（最多三轮）：这段等没有回调来记，在这里补。跑超时、回调自己抛的不是在等
      const 又没开成 = 轮 < 3 && e instanceof 库忙错误 && !(e instanceof 事务超时错误) && e.cause !== 回调错;
      if (轮 === 0 || 又没开成) 记慢("等开事务", projectId, 等起, 轮 + 1);
      throw e;
    } finally {
      记慢("整笔", projectId, 起, 轮 || 1);
    }
  }
  return { 步, 整笔 };
}
