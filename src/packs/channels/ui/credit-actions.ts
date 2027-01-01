"use server";

import { requireUser } from "@/lib/auth";
import { 包没装 } from "@/lib/packs-off";
import { 能看归属名单 } from "@/packs/channels/lib/credit-access";
import { 读归属显示名单, type 归属显示行 } from "@/packs/channels/lib/credit-list";
import { 能动投入 } from "@/packs/channels/lib/channel-gate";
import { 奖励设置键, 奖励格, 认奖励设置, 查奖励设置, type 奖励设置 } from "@/packs/channels/lib/credit-pay";
import { getSetting, setSetting } from "@/lib/settings";
import { recordAudit } from "@/lib/audit";

export type 归属名单结果 = { ok: true; 行: 归属显示行[] } | { ok: false; error: string };

export async function listChannelCredits(): Promise<归属名单结果> {
  if (包没装("渠道")) return { ok: false, error: "这个版本没有开通渠道" };
  const me = await requireUser();
  if (!(await 能看归属名单(me))) return { ok: false, error: "归属名单只有市场和能看全公司的人能看" };
  return { ok: true, 行: await 读归属显示名单(me) };
}

export async function readCreditPay(): Promise<{ ok: true; 设置: 奖励设置; 能改: boolean } | { ok: false; error: string }> {
  if (包没装("渠道")) return { ok: false, error: "这个版本没有开通渠道" };
  const me = await requireUser();
  if (!(await 能看归属名单(me))) return { ok: false, error: "归属名单只有市场和能看全公司的人能看" };
  return { ok: true, 设置: 认奖励设置(await getSetting(奖励设置键)), 能改: await 能动投入(me) };
}

export async function saveCreditPay(input: 奖励设置): Promise<{ ok: true } | { ok: false; error: string }> {
  if (包没装("渠道")) return { ok: false, error: "这个版本没有开通渠道" };
  const me = await requireUser();
  if (!(await 能动投入(me))) return { ok: false, error: "只有系统管理员、市场管理能改撞单奖励，别的角色只能看" };
  const 查 = 查奖励设置(input);
  if ("error" in 查) return { ok: false, error: 查.error };
  const 改前 = 认奖励设置(await getSetting(奖励设置键));
  await setSetting(奖励设置键, 查.值);
  const 话 = (v: 奖励设置) => 奖励格.map((格) => `${格} ${v[格] === null ? "没填" : 格 === "提成比例" ? `${v[格]}%` : `${v[格]} 元`}`).join("、");
  await recordAudit({
    user: me, action: "channel-credit-pay", entity: "Setting", entityId: 奖励设置键,
    summary: `撞单奖励：${话(改前)} → ${话(查.值)}`,
    detail: { 改前, 改后: 查.值 },
  });
  return { ok: true };
}
