/**
 * 装机清单（T-1704）：服务器环境变量 CRM_PACKS_OFF 列出没装的包，不设或空 = 全装。
 * 服务端读环境变量；浏览器读根布局写在 <html data-packs-off> 上的那一份，两边同源。
 */
import type { 包名 } from "@/lib/pack-slots";

const 全部包: readonly 包名[] = ["财务", "教练", "飞书", "渠道", "看板"];

export function 读没装(原: string | null | undefined): { 没装: ReadonlySet<包名>; 不认得: string[] } {
  const 没装 = new Set<包名>();
  const 不认得: string[] = [];
  for (const 名 of (原 ?? "").split(/[,，\s]+/)) {
    if (!名) continue;
    if ((全部包 as readonly string[]).includes(名)) 没装.add(名 as 包名);
    else 不认得.push(名);
  }
  return { 没装, 不认得 };
}

let 缓存: { 原: string; 没装: ReadonlySet<包名> } | null = null;

export function 没装的(): ReadonlySet<包名> {
  const 原 = (typeof document === "undefined" ? process.env.CRM_PACKS_OFF : document.documentElement.dataset.packsOff) ?? "";
  if (缓存?.原 !== 原) 缓存 = { 原, 没装: 读没装(原).没装 };
  return 缓存.没装;
}

/** 这个包没装。包里的动作、接口开头用它拒（不引装配表） */
export const 包没装 = (包: 包名): boolean => 没装的().has(包);
