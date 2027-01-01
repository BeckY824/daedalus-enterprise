/**
 * 市场判定（E-951）界面这一侧的纯函数：稿上存什么、交给服务端的形状、还差什么、分配方式那一格怎么摆。
 * Even 12-18：市场成员不再当场判合格 / 不合格，只选去向——指定 / 自动分配（交给销售）、暂不分配（先自己跟）、终止（线索流失）；合不合格由服务端按去向推出。
 * 终止不是一种分配方式，是分配方式「暂不分配」+ 稿上 去向=终止 + 终止原因；界面把它摆成分配方式下拉里的第四项。
 * 校验口径直接用 market-judge-core.ts 的 认市场判定（和服务端同一份，界面提示不会和服务端拦的对不上）。不碰库、不碰界面。
 */
import { 认市场判定, 分配方式序号 } from "@/lib/biz-core/market-judge-core";

export type 判定稿 = { 去向?: "终止"; 原因?: string };
/** 分配方式下拉里「终止」那一项的值（不是分配方式序号，不会交给服务端当分配方式） */
export const 终止项值 = "终止" as const;
export type 分配下拉值 = number | typeof 终止项值;

/** 交给服务端的 市场判定：只有选了终止才交（去向 + 原因）；别的去向服务端按分配方式推，不用交 */
export function 判定交(稿: 判定稿 | null | undefined): { 去向: string; 原因: string } | undefined {
  if (稿?.去向 !== 终止项值) return undefined;
  return { 去向: 终止项值, 原因: 稿.原因 ?? "" };
}

/** 还差什么（null = 齐了）：要选分配方式，暂不分配要下一步、终止要原因（占位词不收） */
export function 判定还差(稿: 判定稿 | null | undefined, a: { 分配方式: number | undefined; 下一步已填: boolean; 指定给自己?: boolean }): string | null {
  const r = 认市场判定(true, 判定交(稿) ?? null, { 分配方式: a.分配方式 ?? -1, 下一步已填: a.下一步已填, 指定给自己: a.指定给自己 });
  return r.ok ? null : r.error;
}

/** 分配方式下拉当前显示什么：选了终止显示「终止」，否则就是分配方式本身（没选 = undefined） */
export function 判显值(稿: 判定稿 | null | undefined, 现: number | undefined): 分配下拉值 | undefined {
  return 稿?.去向 === 终止项值 ? 终止项值 : 现;
}

/** 下拉选项：市场成员这一格只留 指定 / 自动 / 暂不分配，列表里有暂不分配才再加「终止」 */
export function 市场分配选项<T extends { i: number; 名: string }>(们: T[]): { value: 分配下拉值; label: string }[] {
  const 要: number[] = [分配方式序号.指定, 分配方式序号.自动, 分配方式序号.暂不分配];
  const 列 = 们.filter((x) => 要.includes(x.i)).map((x) => ({ value: x.i as 分配下拉值, label: x.名 }));
  // 终止 = 暂不分配 + 去向终止：这个人用不了暂不分配（被停用 / 角色不够）就不摆终止，不然选了也过不了服务端
  return 列.some((x) => x.value === 分配方式序号.暂不分配) ? [...列, { value: 终止项值, label: "终止" }] : 列;
}

/** 选了下拉里的一项以后：稿和分配方式怎么跟着变（终止 = 分配方式暂不分配 + 去向终止；别的 = 清掉终止和原因） */
export function 选分配后(v: 分配下拉值, 稿: 判定稿 | null | undefined): { 稿: 判定稿; 分配方式: number } {
  if (v === 终止项值) return { 稿: { ...稿, 去向: 终止项值 }, 分配方式: 分配方式序号.暂不分配 };
  return { 稿: { 去向: undefined, 原因: undefined }, 分配方式: v };
}

/** 还差什么的一个短词（首页卡「还差 X、Y」那一行用；齐了 = null） */
export function 判定还差短(稿: 判定稿 | null | undefined, a: { 分配方式: number | undefined; 下一步已填: boolean; 指定给自己?: boolean }): string | null {
  if (!判定还差(稿, a)) return null;
  if (稿?.去向 === 终止项值) return 稿.原因?.trim() ? "终止原因（别写稍等 / 暂缓这类）" : "终止原因";
  if (a.分配方式 === 分配方式序号.暂不分配) return "下一步计划（暂不分配要填）";
  return "分配方式";
}
