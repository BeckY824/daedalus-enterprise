/**
 * 慢查询 / 慢事务日志（T-0747）：扎堆变慢时能从服务日志里看出在等什么。默认开，只写 stdout，不改查询行为。
 *
 *   [crm-slow] {"kind":"query","model":"Customer","action":"findMany","ms":1830,"wait":1500,"via":"主"}
 *   [crm-slow] {"kind":"tx","ms":2400,"wait":0,"by":"1a2b3c4d"}
 *   [crm-slow] {"kind":"loop","ms":900}            （lib/loop-delay.ts）
 *
 * - 超过 慢线毫秒 才记；三种行合起来一分钟最多 一分钟最多行数 行
 * - 只有表名、操作、毫秒和走哪条通道；参数、SQL 原文、id、姓名一概不取。裸 SQL 的表名记「裸SQL」
 * - wait（等连接）是推算的：Prisma 不给连接池的排队时间，这里按「通道有几个连接、先到先得」记账（主 1 个、读 读连接数of() 个）。
 *   一个事务从发起到结束占主通道一个位子，事务里的查询不再排队。别的进程、引擎内部的批量合并不在账里，看作约数
 * - by 是发起事务的 server action 编号前 8 位（对构建产物 server-reference-manifest.json 能查到是哪个动作）；拿不到写「不知道」
 *
 * 挂在 Prisma 内部方法上（和 prisma-log-mask 一样，版本钉死 6.16.2），升级后还在不在由 tests/slow-log.test.ts 守
 */
export const 慢线毫秒 = 1000;
export const 一分钟最多行数 = 30;
export const 慢日志前缀 = "[crm-slow]";

let 窗起 = -Infinity;
let 窗内 = 0;

export function 记慢(x: Record<string, string | number>, 现在 = performance.now()): void {
  if (现在 - 窗起 >= 60_000) {
    窗起 = 现在;
    窗内 = 0;
  }
  if (窗内 >= 一分钟最多行数) return;
  窗内++;
  console.log(`${慢日志前缀} ${JSON.stringify(x)}`);
}

type 票 = { 发: number; 得?: number };

/** 一条通道的排队账：容量 = 连接数 */
export function 排队账(容量: number) {
  let 占用 = 0;
  const 队: 票[] = [];
  return {
    进(现在: number): 票 {
      const t: 票 = { 发: 现在 };
      if (占用 < 容量) {
        占用++;
        t.得 = 现在;
      } else 队.push(t);
      return t;
    },
    /** 做完了：回等连接的毫秒数，位子交给排在最前的 */
    出(t: 票, 现在: number): number {
      if (t.得 === undefined) {
        // 账和实际对不上（后来的先回了）：这一句算没等
        队.splice(队.indexOf(t), 1);
        return 0;
      }
      const 下一个 = 队.shift();
      if (下一个) 下一个.得 = 现在;
      else 占用--;
      return t.得 - t.发;
    },
  };
}

async function 发起动作(): Promise<string> {
  try {
    const { headers } = await import("next/headers");
    return (await headers()).get("next-action")?.slice(0, 8) || "不知道";
  } catch {
    // 不在请求里（定时任务、启动时的活）
    return "不知道";
  }
}

type 跑 = (...a: unknown[]) => Promise<unknown>;
/** 原函数还没回 Promise 就当场抛错的，也变成失败的 Promise：记账的位子照样还 */
const 当场抛也算 = (做: () => Promise<unknown>): Promise<unknown> => {
  try {
    return 做();
  } catch (e) {
    return Promise.reject(e);
  }
};
type 参数 = { model?: string; action?: string; transaction?: unknown };
type 内部 = { _originalClient?: 内部; _executeRequest?: 跑; _transactionWithCallback?: 跑; _transactionWithArray?: 跑 };

const 挂过 = new WeakSet<object>();

/** 刚 new 出来的客户端套上（在 $extends 之前）；扩展出来的、事务里的客户端都从它继承 */
export function 计时<T extends object>(client: T, via: "主" | "读", 容量: number): T {
  const c = client as 内部;
  const 底 = c._originalClient ?? c;
  const 原查 = 底._executeRequest;
  const 原事务 = 底._transactionWithCallback;
  const 原批 = 底._transactionWithArray;
  if (!原查 || !原事务 || !原批) {
    console.error("[慢查询日志] 没套上：Prisma 内部方法不见了");
    return client;
  }
  if (挂过.has(底)) return client;
  挂过.add(底);
  const 账 = 排队账(容量);

  底._executeRequest = function (this: unknown, ...a: unknown[]) {
    const p = a[0] as 参数;
    const 起 = performance.now();
    // 事务里的查询手上已经有连接，不进账
    const t = p.transaction ? null : 账.进(起);
    const 完 = () => {
      const 现在 = performance.now();
      const 等 = t ? 账.出(t, 现在) : 0;
      if (现在 - 起 > 慢线毫秒) {
        记慢({ kind: "query", model: p.model ?? "裸SQL", action: p.action ?? "不知道", ms: Math.round(现在 - 起), wait: Math.round(等), via }, 现在);
      }
    };
    return 当场抛也算(() => 原查.apply(this, a)).finally(完);
  };

  const 包事务 = (原: 跑, 记: boolean): 跑 =>
    function (this: unknown, ...a: unknown[]) {
      const 起 = performance.now();
      const t = 账.进(起);
      return 当场抛也算(() => 原.apply(this, a)).finally(() => {
        const 现在 = performance.now();
        const 等 = 账.出(t, 现在);
        if (记 && 现在 - 起 > 慢线毫秒) {
          const 行 = { kind: "tx", ms: Math.round(现在 - 起), wait: Math.round(等) };
          void 发起动作().then((by) => 记慢({ ...行, by }));
        }
      });
    };
  底._transactionWithCallback = 包事务(原事务, true);
  // 数组式事务只记占位（里面慢的句子各自会记）
  底._transactionWithArray = 包事务(原批, false);
  return client;
}
