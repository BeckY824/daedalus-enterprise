"use server";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/audit";
import { 权限组织 } from "@/lib/enterprise/org";
import { 企业版 } from "@/lib/enterprise/switch";
import { 客户状态自动 } from "@/lib/enterprise/cust-status-auto-db";
import { 生效组织规则 } from "@/lib/project/org-rules-store";
import { 字典of, type 位置 } from "@/lib/project/nodes";
import { 发起划转, 撤回划转, 批准划转, 驳回划转, 通知审核人, 通知申请人结果, 划转审核页 } from "@/lib/enterprise/legacy-transfer";

/**
 * 历史留存项目划转（T-0219）的四个动作：负责人发起 / 撤回，审核人批准 / 驳回。规矩全在 lib/enterprise/legacy-transfer.ts；
 * 这里只取身份、组织、字典，写操作日志、发通知。没有批量版（E-1111 第 5 题⑤：第一版不做批量划转）。
 */
async function 字典() {
  const 规则 = await 生效组织规则();
  return 字典of(企业版(), 企业版() ? 规则.阶段.出口叫法 : null);
}

export async function 申请划转(projectId: string, 到: 位置, 理由: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const me = await requireUser();
  const org = await 权限组织();
  const r = await 发起划转(me, org, projectId, 到, 理由, await 字典(), new Date());
  if (!r.ok) return r;
  const p = await prisma.project.findUnique({ where: { id: projectId }, select: { name: true } });
  await 通知审核人(me.name ?? "", p?.name ?? "", r.通知, r.id);
  await recordAudit({ user: me, action: "legacy-transfer-request", entity: "Project", entityId: projectId, summary: `申请划转历史留存项目「${p?.name ?? ""}」到 ${到.phase}·${到.node}`, detail: { 申请: r.id, 到, 理由 } });
  revalidatePath(划转审核页);
  return { ok: true };
}

export async function 撤回划转申请(id: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const me = await requireUser();
  const r = await 撤回划转(me, String(id ?? ""), new Date());
  if (r.ok) {
    await recordAudit({ user: me, action: "legacy-transfer-withdraw", entity: "Project", entityId: null, summary: "撤回历史留存划转申请", detail: { 申请: id } });
    revalidatePath(划转审核页);
  }
  return r;
}

export async function 批准划转申请(id: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const me = await requireUser();
  const org = await 权限组织();
  const r = await 批准划转(me, org, String(id ?? ""), await 字典(), await 客户状态自动(), new Date());
  if (!r.ok) return r;
  await 通知申请人结果(r.通知, true, r.项目名, me.name ?? "", id);
  await recordAudit({ user: me, action: "legacy-transfer-approve", entity: "Project", entityId: null, summary: `批准历史留存项目「${r.项目名}」的划转（免必填）`, detail: { 申请: id } });
  revalidatePath(划转审核页);
  return { ok: true };
}

export async function 驳回划转申请(id: string, 理由: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const me = await requireUser();
  const org = await 权限组织();
  const r = await 驳回划转(me, org, String(id ?? ""), 理由, new Date());
  if (!r.ok) return r;
  await 通知申请人结果(r.通知, false, r.项目名, me.name ?? "", id, 理由.trim());
  await recordAudit({ user: me, action: "legacy-transfer-reject", entity: "Project", entityId: null, summary: `驳回历史留存项目「${r.项目名}」的划转：${理由.trim()}`, detail: { 申请: id, 理由: 理由.trim() } });
  revalidatePath(划转审核页);
  return { ok: true };
}
