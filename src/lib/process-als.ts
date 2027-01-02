import { AsyncLocalStorage } from "node:async_hooks";

/**
 * 全进程只有一份的异步上下文（2026-10-29 回收站空表查出来的）。
 *
 * Next 的服务端会把同一个文件按不同入口各载一份，模块里 `new AsyncLocalStorage()` 就成了好几个。
 * 平时各用各的没事，但企业版的只读通道（lib/read-pool.ts）挂在 globalThis 上全进程共用一个，
 * 它的 加上限定 是第一个建它的那份模块里的——别的入口在自己那份里 看已删() / 看全部()，
 * 只读通道那头读不到，照样补「没删」「只看自己」：回收站列表在设置页上永远是空的。
 * 挂在 globalThis 上按名字取，哪份模块拿到的都是同一个。
 */
export function 全进程上下文<T>(名字: string): AsyncLocalStorage<T> {
  const g = globalThis as unknown as Record<symbol, AsyncLocalStorage<T> | undefined>;
  const k = Symbol.for(`crm.als.${名字}`);
  return (g[k] ??= new AsyncLocalStorage<T>());
}

/**
 * 全进程只有一把的服务端令牌（T-1798）：同一个文件各载一份时，模块里的 Symbol() 也是一份一把，登记口那头的动作认不出来。
 * 不用 Symbol.for：那种能按名字造出来，也能从浏览器序列化传进来，挡不住人。
 */
export function 全进程令牌(名字: string): symbol {
  const g = globalThis as unknown as { __crmTokens?: Map<string, symbol> };
  const 们 = (g.__crmTokens ??= new Map());
  const 有 = 们.get(名字) ?? Symbol(名字);
  们.set(名字, 有);
  return 有;
}

/**
 * 全进程只有一份的内存登记（排队、防重、认领用的 Map / Set，T-1798）：登记口取到的动作可能在另一份代码里，
 * 模块里各 new 一个就是各排各的、各记各的。名字写「名@文件」，第一次用到时建。
 */
export function 全进程一份<T>(名字: string, 建: () => T): T {
  const g = globalThis as unknown as { __crmShared?: Map<string, unknown> };
  const 们 = (g.__crmShared ??= new Map());
  if (!们.has(名字)) 们.set(名字, 建());
  return 们.get(名字) as T;
}
