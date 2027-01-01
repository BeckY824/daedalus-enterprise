"use server";

import { requireUser } from "@/lib/auth";
import { 包没装 } from "@/lib/packs-off";
import { 能看归属名单, 能定协助奖 } from "@/packs/channels/lib/credit-access";
import { 读归属显示名单, type 归属显示行 } from "@/packs/channels/lib/credit-list";
import { 能动投入 } from "@/packs/channels/lib/channel-gate";
import { 奖励设置键, 奖励格, 认奖励设置, 查奖励设置, type 奖励设置 } from "@/packs/channels/lib/credit-pay";
import { getSetting, setSetting } from "@/lib/settings";
import { recordAudit } from "@/lib/audit";
import { 包库 } from "@/lib/pack-db";
import { 读项目 } from "@/lib/pack-read";
import { 看全部 } from "@/lib/team-scope";
import { 文字里号码打码 } from "@/lib/utils";
import { 取归属名单 } from "@/packs/channels/lib/credit-load";

const prisma = 包库("渠道");

export type 归属名单结果 = { ok: true; 行: 归属显示行[] } | { ok: false; error: string };

export async function listChannelCredits(): Promise<归属名单结果> {
  if (包没装("渠道")) return { ok: false, error: "这个版本没有开通渠道" };
  const me = await requireUser();
  if (!(await 能看归属名单(me))) return { ok: false, error: "归属名单只有市场和能看全公司的人能看" };
  return { ok: true, 行: await 读归属显示名单(me) };
}

/** 导出：名单重新取一遍，只给键对得上的行；导一次记一行导出日志（设置 → 导出记录 看得到） */
export async function exportChannelCredits(键们: string[]): Promise<归属名单结果> {
  if (包没装("渠道")) return { ok: false, error: "这个版本没有开通渠道" };
  const me = await requireUser();
  if (!(await 能看归属名单(me))) return { ok: false, error: "归属名单只有市场和能看全公司的人能看" };
  if (me.视图由) return { ok: false, error: "看别人的视图时不能导出" };
  if (!Array.isArray(键们)) return { ok: false, error: "没有收到要导出的行" };
  const 要 = new Set(键们);
  const 行 = (await 读归属显示名单(me)).filter((r) => 要.has(r.键));
  if (!行.length) return { ok: false, error: "这些行已经不在名单上，刷新看看" };
  await recordAudit({ user: me, action: "export", entity: "EntChannelCredit", summary: `导出渠道归属名单，${行.length} 行`, detail: { 行数: 行.length } });
  return { ok: true, 行 };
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

/** 市场管理定一条协助奖算不算；能改主意，每次留一条操作记录 */
export async function decideChannelAssist(projectId: string, visitId: string, ok: boolean, note?: string | null): Promise<{ ok: true } | { ok: false; error: string }> {
  if (包没装("渠道")) return { ok: false, error: "这个版本没有开通渠道" };
  const me = await requireUser();
  if (me.视图由) return { ok: false, error: "视图模式下不能确认协助奖" };
  if (!(await 能定协助奖(me))) return { ok: false, error: "协助奖算不算只有市场管理和系统管理员能定" };
  if (typeof projectId !== "string" || typeof visitId !== "string" || typeof ok !== "boolean") return { ok: false, error: "没有收到要确认的内容" };
  const 原因 = typeof note === "string" ? note.trim() : "";
  if (!ok && !原因) return { ok: false, error: "判不算要写一下原因" };
  if (原因.length > 200) return { ok: false, error: "原因最多 200 字" };
  // 现算一遍名单，只认名单上的协助奖行
  const 行 = await 看全部(async () => {
    const p = await 读项目("渠道", "不限范围").project.findFirst({ where: { id: projectId }, select: { customerId: true } });
    return p ? 取归属名单({ 看的人: me, 客户ids: [p.customerId] }) : [];
  });
  if (!行.some((r) => r.种类 === "协助奖" && r.projectId === projectId && r.因来访Id === visitId)) return { ok: false, error: "名单上没有这条协助奖，刷新看看" };
  const 存 = { ok, note: 原因 ? 文字里号码打码(原因) : null, byUserId: me.id, at: new Date() };
  const 写 = () => prisma.entChannelCreditOk.upsert({ where: { projectId_visitId: { projectId, visitId } }, create: { projectId, visitId, ...存 }, update: 存 });
  // 两人同时定：后到的撞唯一键，再写一次就走更新
  await 写().catch((e: unknown) => {
    if ((e as { code?: string })?.code !== "P2002") throw e;
    return 写();
  });
  await recordAudit({
    user: me, action: "channel-assist-decide", entity: "EntChannelCreditOk", entityId: `${projectId}:${visitId}`,
    summary: `协助奖判为${ok ? "算" : "不算"}${存.note ? `：${存.note}` : ""}`,
    detail: { projectId, visitId, ok, note: 存.note },
  });
  return { ok: true };
}
