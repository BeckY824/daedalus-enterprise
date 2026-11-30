"use server";

/**
 * 「项目 → 待认领老订单」（E-560 第 4 项）的服务端动作：销售管理 / 条线总管理把占位账号名下的老订单认领给自己团队里的一位销售（或自己）。
 * 谁能认、认给谁、怎么转见 lib/enterprise/orphan-order-claim.ts。不是企业版一律 FORBIDDEN；系统管理员、普通销售、只读角色回「只有销售管理…」。
 * 一次一个项目，不批量；只给新负责人发提醒。首页 AI 对话没有这个动作（AI 不代认领）。
 */
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { 企业版 } from "@/lib/enterprise/switch";
import { 认领老订单写 } from "@/lib/enterprise/orphan-order-claim";
import { 认领老订单通知 } from "@/lib/enterprise/notice-sources";

type 结果 = { ok: true; message: string } | { ok: false; error: string };

export async function 认领老订单(projectId: string, 新负责人: string): Promise<结果> {
  if (!企业版()) throw new Error("FORBIDDEN");
  const me = await requireUser();
  const r = await 认领老订单写(me, projectId, 新负责人);
  if (!r.ok) return r;
  const 新 = (await prisma.user.findUnique({ where: { id: 新负责人 }, select: { name: true } }))?.name ?? "";
  await recordAudit({
    user: me, action: "assign", entity: "Project", entityId: projectId,
    summary: `认领历史订单：项目「${r.项目名}」从「（无负责人）」认领给「${新}」`,
    detail: { 认领: true, 新负责人, customerId: r.customerId },
  });
  await 认领老订单通知(me, 新负责人, projectId, r.项目名);
  for (const p of ["/projects/orphan-claim", "/projects", "/customers", `/customers/${r.customerId}`, `/projects/${projectId}`]) revalidatePath(p);
  return { ok: true, message: `已认领给 ${新}，TA 会收到一条提醒` };
}
