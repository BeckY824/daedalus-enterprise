"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { beijingDay } from "@/lib/business-clock";
import { 企业版 } from "@/lib/enterprise/switch";
import { 权限组织 } from "@/lib/enterprise/org";
import { 能改后台设置 } from "@/lib/enterprise/permissions";
import { 改入职日, 入职日错 } from "@/lib/enterprise/tenure-db";

/** 成员资料「入职日期」（T-1477）：只有系统管理员能改；null = 清空（全部都算） */
export async function 改入职日期Action(id: string, 日: string | null) {
  return 改(id, async () => 日);
}

/** 上线前恢复过账号的人，点「就用这天」：入职日 = 操作日志里最近一次恢复那天，前一段的离职日一起补 */
export async function 就用恢复那天Action(id: string) {
  return 改(id, async () => {
    if (await prisma.entTenure.count({ where: { userId: id } })) return undefined;
    const l = await prisma.auditLog.findFirst({ where: { entity: "User", action: "reactivate", entityId: id }, orderBy: { at: "desc" }, select: { at: true } });
    return l ? beijingDay(l.at) : undefined;
  });
}

async function 改(id: string, 取日: () => Promise<string | null | undefined>) {
  const me = await requireUser();
  if (!企业版() || !能改后台设置(me, await 权限组织())) throw new Error("FORBIDDEN");
  const u = typeof id === "string" && id ? await prisma.user.findUnique({ where: { id }, select: { name: true, active: true } }) : null;
  if (!u) return { ok: false as const, error: "这个成员已不存在，请刷新重试" };
  if (!u.active) return { ok: false as const, error: "已停用的成员先恢复，恢复时填入职日期" };
  const 日 = await 取日();
  if (日 === undefined) return { ok: false as const, error: "入职日期已经有人填过，刷新再看" };
  if (日 !== null && typeof 日 !== "string") return { ok: false as const, error: "入职日期不对，请重新选" };
  let r: { 前: string | null; 后: string | null };
  try {
    r = await prisma.$transaction((tx) => 改入职日(tx, id, me.id, 日), { maxWait: 15_000, timeout: 20_000 });
  } catch (e) {
    if (e instanceof 入职日错) return { ok: false as const, error: e.message };
    throw e;
  }
  if (r.前 !== r.后) await recordAudit({
    user: me, action: "tenure-start", entity: "User", entityId: id,
    summary: `改「${u.name}」的入职日期：${r.前 ?? "没填"} → ${r.后 ?? "没填"}`,
    detail: { userId: id, ...r },
  });
  revalidatePath("/settings");
  return { ok: true as const };
}
