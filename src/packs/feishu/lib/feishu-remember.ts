/**
 * T-0520 乙：记住的昵称直接出确认卡（只出「认出了客户，要写入吗」的蓝卡，本人点了才写；直写总闸和「写入前确认」开关不动）。
 * 恰好一位、仍归本人负责、没删、不在公海、对方昵称分得清 → 认；同一昵称以前选过两位不同客户 → 不自动挑，仍出选人卡（两位都排最前）。
 * 点「不是这位」后回到选人卡，那个昵称以后按最新一次人点的为准（否认记在草稿里，见 上次选的详）。
 */
import type { Proposal } from "@/lib/agent/proposals";
import type { 微信条 } from "@/lib/enterprise/wechat-zip";
import { 上次选的详 } from "@/packs/feishu/lib/feishu-pick-hints";
import { 文中点名的本人客户 } from "@/packs/feishu/lib/feishu-who";

export type 记住结果 = {
  /** 以前人点选过的客户（最近在前），作选人卡候选的前几位 */
  上次: string[];
  /** 认出了的那一位（只有「恰好一位」才有） */
  认: { 客户id: string; 卡id: string; 话: string } | null;
};

export const 记忆话 = (昵称: string): string => `上次「${昵称.slice(0, 20)}」选的是这位`;

/** 判前只管没认出 / 多候选的；系统已认出唯一 / 要确认的不动（上次 = 空，和原来一样） */
export async function 认记住的客户(入: { 状态: string; 发送人号: string; 我: { id: string; name: string }; 条: 微信条[] | null; 卡们: Proposal[] }): Promise<记住结果> {
  if (入.状态 === "唯一" || 入.状态 === "要确认") return { 上次: [], 认: null };
  const r = await 上次选的详({ 发送人号: 入.发送人号, 我: 入.我, 条: 入.条 }).catch(() => null);
  if (!r) return { 上次: [], 认: null };
  const 跟进卡们 = 入.卡们.filter((c) => c.kind === "add_followup");
  const 认 = r.选过几位 === 1 && r.客户们.length === 1 && r.昵称 ? { 客户id: r.客户们[0], 卡id: 跟进卡们.length === 1 ? 跟进卡们[0].id : "", 话: 记忆话(r.昵称) } : null;
  return { 上次: r.客户们, 认 };
}

/**
 * 记忆出确认卡时写进草稿「候选全」的名单：AI 认出的其他候选 + 原文点名的本人客户（认出的那位排最前）。
 * 点「不是这位」回到选人卡时，候选 = 候选全 去掉被否认的那位，所以其他可能的客户要先存在这里。
 */
export async function 记忆确认卡候选全(入: { 认id: string; AI候选: string[]; 我id: string; 点名文: string }): Promise<string[]> {
  const 点名 = [...((await 文中点名的本人客户(入.我id, 入.点名文).catch(() => null))?.keys() ?? [])];
  return [...new Set([入.认id, ...入.AI候选, ...点名])];
}
