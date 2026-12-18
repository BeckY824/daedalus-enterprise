/**
 * 市场判定（E-951）界面这一侧的纯函数：稿上存什么、交给服务端的形状、还差什么、判完分配方式怎么跟着变。
 * 校验口径直接用 market-judge-core.ts 的 认市场判定（和服务端同一份，界面提示不会和服务端拦的对不上）。不碰库、不碰界面。
 */
import { 认市场判定, 分配方式序号, 判合格, 判不合格, type 不合格去向 } from "./market-judge-core";

export type 判定稿 = { 结论?: typeof 判合格 | typeof 判不合格; 去向?: 不合格去向; 原因?: string };

/** 交给服务端的 市场判定：没判 = undefined（服务端开着会说「请先判一下」）；合格只交结论，不合格交去向，终止才带原因 */
export function 判定交(稿: 判定稿 | null | undefined): { 结论: string; 去向?: string; 原因?: string } | undefined {
  if (!稿?.结论) return undefined;
  if (稿.结论 === 判合格) return { 结论: 判合格 };
  if (稿.去向 === "终止") return { 结论: 判不合格, 去向: "终止", 原因: 稿.原因 ?? "" };
  return { 结论: 判不合格, ...(稿.去向 ? { 去向: 稿.去向 } : {}) };
}

/** 还差什么（null = 齐了）：合格要配指定 / 自动，不合格要配暂不分配，培育要下一步、终止要原因 */
export function 判定还差(稿: 判定稿 | null | undefined, a: { 分配方式: number | undefined; 下一步已填: boolean; 原选指定给自己?: boolean }): string | null {
  const r = 认市场判定(true, 判定交(稿) ?? null, { 分配方式: a.分配方式 ?? -1, 下一步已填: a.下一步已填, 原选指定给自己: a.原选指定给自己 });
  return r.ok ? null : r.error;
}

/** 判完分配方式跟着变：不合格 = 暂不分配；合格时原来是暂不分配的清掉让人重选；其余不动 */
export function 判后分配方式(结论: typeof 判合格 | typeof 判不合格 | undefined, 现: number | undefined): number | undefined {
  if (结论 === 判不合格) return 分配方式序号.暂不分配;
  if (结论 === 判合格 && 现 === 分配方式序号.暂不分配) return undefined;
  return 现;
}

/** 分配方式下拉里这一刻该留哪几项：没判 / 合格 = 指定、自动；不合格 = 暂不分配。别的方式在开着判定时本来就走不通 */
export function 判后可选分配<T extends { i: number }>(结论: typeof 判合格 | typeof 判不合格 | undefined, 们: T[]): T[] {
  const 要 = 结论 === 判不合格 ? [分配方式序号.暂不分配] : [分配方式序号.指定, 分配方式序号.自动];
  return 们.filter((x) => 要.includes(x.i as never));
}

/** 还差什么的一个短词（首页卡「还差 X、Y」那一行用；齐了 = null） */
export function 判定还差短(稿: 判定稿 | null | undefined, a: { 分配方式: number | undefined; 下一步已填: boolean }): string | null {
  if (!判定还差(稿, a)) return null;
  if (!稿?.结论) return "这条合不合格";
  if (稿.结论 === 判合格) return "分配方式（合格要选指定或自动）";
  if (!稿.去向) return "不合格后去向";
  if (稿.去向 === "终止" && !稿.原因?.trim()) return "终止原因";
  if (稿.去向 === "潜客培育" && !a.下一步已填) return "下一步计划（转潜客培育要填）";
  return "分配方式（不合格要暂不分配）";
}
