"use server";

/**
 * 沟通保存后「补画像」建议的两个入口（D2，M-Agent-01）：取建议、忽略。规矩见 lib/project/profile-suggest.ts。
 * 取建议不堵保存：页面在沟通保存成功之后才来调，取不到（模型没开、没有可补的、出错）一律回 卡: null，不弹错。
 */
import { requireUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { getBusiness } from "@/lib/business";
import { prisma } from "@/lib/prisma";
import { 企业版 } from "@/lib/enterprise/switch";
import { 取画像建议, 忽略动作 } from "@/lib/project/profile-suggest";
import type { 项目卡 } from "@/lib/agent/project-proposals";

export async function 取画像建议Action(projectId: string, followUpId: string): Promise<{ 卡: Extract<项目卡, { kind: "project_profile" }> | null }> {
  // 没登录让 requireUser 自己抛（权限表：未登录 401）；登录之后的任何出错都静默
  const me = await requireUser();
  try {
    if (!企业版() || (await getBusiness()).projectMode !== true) return { 卡: null };
    return await 取画像建议(me, String(projectId ?? ""), String(followUpId ?? ""));
  } catch {
    return { 卡: null };
  }
}

/** 人点了「忽略」：记在这条沟通上，同一条之后不再提醒（记操作日志，不加表） */
export async function 忽略画像建议Action(projectId: string, followUpId: string): Promise<{ ok: boolean }> {
  const me = await requireUser();
  try {
    const f = await prisma.followUp.findFirst({ where: { id: String(followUpId ?? ""), projectNode: { projectId: String(projectId ?? "") } }, select: { id: true } });
    if (!f) return { ok: false };
    await recordAudit({ user: me, action: 忽略动作, entity: "FollowUp", entityId: f.id, summary: "忽略了 AI 的补画像建议" });
    return { ok: true };
  } catch {
    return { ok: false };
  }
}
