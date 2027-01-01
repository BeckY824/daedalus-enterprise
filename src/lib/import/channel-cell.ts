/**
 * 来源渠道那一格的判定（T-1393 从 plan.ts 旁边抽出来）。纯函数：plan.ts 也进浏览器包，这里不读库。
 */
import { 拼全称 } from "@/lib/biz-core/channel-name";
import { 历史渠道报错 } from "@/lib/biz-core/channel-main-core";
import { 改动键 } from "./plan";

export type 停用排布 = {
  /**
   * 已停用的渠道全称（渠道启用 判的，主渠道停用的子渠道也算，T-1393）：这一格留空、原文并进备注，预览标「已停用」让人改选
   */
  停用渠道?: Set<string>;
};

/** 有子渠道列时拼全称。预览里「已停用」那行改选的键是拼好的全称，和单元格原文对不上，这里再认一次 */
export function 渠道格全称(v: string, 子: string | null, 改过: Record<string, string> | undefined, 列: number): string {
  const 全称 = 子 === null ? v : 拼全称(v, 子);
  return 改过?.[改动键(列, 全称)] ?? 全称;
}

/** 这个渠道不能挂时给出那条问题：历史渠道、已停用、库里没有（按这个次序认）。能挂（或没给名单）返回 null */
export function 渠道问题(v: string, p: { 历史渠道?: Set<string>; 停用渠道?: Set<string>; 认得的渠道?: Set<string> }) {
  if (p.历史渠道?.has(v)) return { 说法: `${历史渠道报错(v)}，这一格留空，原文并进备注`, 严重: "用默认" as const };
  if (p.停用渠道?.has(v)) return { 说法: `「${v}」已停用，可以改选别的渠道；不改就留空，原文并进备注`, 严重: "用默认" as const, 标: "已停用" };
  if (p.认得的渠道 && !p.认得的渠道.has(v)) return { 说法: `库里没有叫「${v}」的渠道，这一格留空，原文并进备注`, 严重: "用默认" as const };
  return null;
}
