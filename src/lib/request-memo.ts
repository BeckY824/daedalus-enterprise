/**
 * 一次请求里同一样参考数据只读一遍（11-16 提速 F1：请求内去重，不跨请求）。
 *
 * 表靠 React cache()：服务端组件渲染时一次请求一份；渲染外（Server Action 执行、路由、后台、测试）react 给的是新表，等于不记，照旧现读。
 * 记下时带上库指纹（lib/home-cache 库指纹：-shm 的 WAL 索引头，任何进程、任何连接提交一笔都会变）：
 * 同一请求里前面写过库（哪怕是别的进程写的），指纹变了，后面再读就现读，不给写之前的旧值。
 * 拿不到指纹（不是 WAL、相对路径、托管版）时只在这一次请求里记，同 读组织、页面字典 那些 cache() 一样。
 * 记的值是同一份对象，调用方别改它
 */
import { cache } from "react";
import { 库指纹 } from "./home-cache";
import { multiTenant } from "./tenant/context";

type 条 = { 指纹: string | null; 值: Promise<unknown> };
const 本次 = cache(() => new Map<string, 条>());

/** 托管版每个工作区一个库，默认库的指纹说明不了什么（同 settings.ts 现指纹） */
const 现指纹 = (): string | null => (multiTenant() ? null : 库指纹());

/** key 在这一次请求里读过、而且之后库没变：给上次那一份；否则现读并记下。读失败不记（下一次照旧现读） */
export function 请求内记住<T>(key: string, 读: () => Promise<T>): Promise<T> {
  const 表 = 本次();
  // 先取指纹再读：读的过程中有人提交，记下的是旧指纹，下一次一比就现读
  const 指纹 = 现指纹();
  const 有 = 表.get(key);
  if (有 && 有.指纹 === 指纹) return 有.值 as Promise<T>;
  const 值 = 读();
  表.set(key, { 指纹, 值 });
  值.catch(() => {
    if (表.get(key)?.值 === 值) 表.delete(key);
  });
  return 值;
}

/** 这一次请求里记着的都不要了（拿不到库指纹的环境里，写过库之后马上要读新值时用） */
export function 忘掉请求内记住的(): void {
  本次().clear();
}

/**
 * 跨请求记住（11-28 提速 F2）：一份参考数据（组织、市场成员设置）按库指纹跨请求、跨渲染共用。
 * - 指纹没变 = 自上次读以来任何进程都没提交过，值就还是对的；一变就现读（权限不能用旧的）；
 * - 拿不到指纹（相对路径、非 WAL、托管版）一律不跨请求记（权限不能晚几秒），退回只在一次请求里记；
 * - CRM_CROSS_REQ_CACHE=0 一键关（线上出怪事时的开关；测试里换了库连接串、指纹对不上的用例也用它）；
 * - 先取指纹再读：读的过程中有人提交，存下的是旧指纹，下一次一比就重读；
 * - 同时来的几次读共用同一次；读失败不记；
 * - 记的是同一份对象，调用方别改它（测试环境（NODE_ENV=test）下深冻结，原地改会抛错；生产不冻结）；
 * - 条目最长活 120 秒：到时不管指纹变没变都强制现读（指纹读错文件、卡住不变时的兜底，最坏几分钟而不是直到重启）；
 * - key 只许固定的几个（现在只有「组织」「市场成员设置」），不能带用户 / 参数，表没有条数上限。
 */
const 全局 = globalThis as unknown as { __跨请求记住?: Map<string, 条 & { 时刻: number }> };
/** 条目最长存活（毫秒）：指纹卡住不变时的兜底 */
export const 跨请求最长毫秒 = 120_000;

/** 测试环境：把共用对象深冻结，Map / Set 的改动方法换成抛错，原地改会立刻红（生产不付这个代价） */
function 深冻结<T>(值: T, 见过 = new WeakSet<object>()): T {
  if (值 === null || typeof 值 !== "object" || 见过.has(值 as object)) return 值;
  见过.add(值 as object);
  const 抛 = () => {
    throw new TypeError("跨请求记住的共用对象不许原地改");
  };
  if (值 instanceof Map) {
    for (const [k, v] of 值) {
      深冻结(k, 见过);
      深冻结(v, 见过);
    }
    Object.assign(值, { set: 抛, delete: 抛, clear: 抛 });
  } else if (值 instanceof Set) {
    for (const v of 值) 深冻结(v, 见过);
    Object.assign(值, { add: 抛, delete: 抛, clear: 抛 });
  } else if (!(值 instanceof Date)) {
    for (const v of Object.values(值 as object)) 深冻结(v, 见过);
  }
  return Object.freeze(值);
}

export function 跨请求记住<T>(key: string, 读: () => Promise<T>): Promise<T> {
  const 指纹 = process.env.CRM_CROSS_REQ_CACHE === "0" ? null : 现指纹();
  if (指纹 === null) return 读();
  const 表 = (全局.__跨请求记住 ??= new Map());
  const 有 = 表.get(key);
  const 现在 = Date.now();
  if (有 && 有.指纹 === 指纹 && 现在 - 有.时刻 < 跨请求最长毫秒) return 有.值 as Promise<T>;
  const 原 = 读();
  const 值 = process.env.NODE_ENV === "test" ? 原.then((v) => 深冻结(v)) : 原;
  表.set(key, { 指纹, 值, 时刻: 现在 });
  值.catch(() => {
    if (表.get(key)?.值 === 值) 表.delete(key);
  });
  return 值;
}

/** 本进程马上要读新值（测试、写完库之后想稳一点）：整表清掉 */
export function 忘掉跨请求记住的(): void {
  全局.__跨请求记住?.clear();
}
