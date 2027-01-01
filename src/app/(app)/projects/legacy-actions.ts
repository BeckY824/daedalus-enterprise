"use server";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { 不在了 } from "@/lib/not-there";
import { 权限组织 } from "@/lib/enterprise/org";
import { 视图写拦 } from "@/lib/enterprise/view-as";
import { 客户状态自动 } from "@/lib/enterprise/cust-status-auto-db";
import { 生效组织规则 } from "@/lib/project-core/org-rules-store";
import { 字典of, type 位置 } from "@/lib/project-core/nodes";
import { 发起划转, 撤回划转, 批准划转, 驳回划转, 通知审核人, 通知申请人结果, 划转审核页 } from "@/lib/enterprise/legacy-transfer";

/**
 * 历史留存项目划转（T-0219）的四个动作：负责人发起 / 撤回，审核人批准 / 驳回。规矩全在 lib/enterprise/legacy-transfer.ts；
 * 这里只取身份、组织、字典，拦以他人视图操作，写操作日志、发通知。没有批量版（E-1111 第 5 题⑤：第一版不做批量划转）。
 */
type 回 = { ok: true } | { ok: false; error: string };

async function 字典() {
  return 字典of(true, (await 生效组织规则()).阶段.出口叫法); // 不是企业版的在 legacy-transfer.ts 第一句就挡了
}

/** 签约日期（选填，年-月-日）：只在划到订单、项目上还没有时收 */
export async function 申请划转(projectId: string, 到: 位置, 理由: string, 签约日期?: string | null): Promise<回> {
  try {
    const me = await requireUser();
    await 视图写拦("EntLegacyTransfer.request");
    const r = await 发起划转(me, await 权限组织(), projectId, 到, 理由, await 字典(), new Date(), 签约日期);
    if (!r.ok) return r;
    await 通知审核人(me.name ?? "", r.项目名, r.通知, r.id);
    await recordAudit({ user: me, action: "legacy-transfer-request", entity: "Project", entityId: projectId, summary: `申请划转历史留存项目「${r.项目名}」：${r.从} → ${r.到}`, detail: { 申请: r.id, 从: r.从, 到: r.到, 理由, 签约日期: 签约日期 || null } });
    revalidatePath(划转审核页);
    revalidatePath(`/projects/${projectId}`);
    return { ok: true };
  } catch (e) { return 不在了(e); }
}

export async function 撤回划转申请(id: string): Promise<回> {
  try {
    const me = await requireUser();
    await 视图写拦("EntLegacyTransfer.withdraw");
    const r = await 撤回划转(me, String(id ?? ""), new Date());
    if (!r.ok) return r;
    await recordAudit({ user: me, action: "legacy-transfer-withdraw", entity: "Project", entityId: r.projectId, summary: "撤回历史留存划转申请", detail: { 申请: id } });
    revalidatePath(划转审核页);
    revalidatePath(`/projects/${r.projectId}`);
    return { ok: true };
  } catch (e) { return 不在了(e); }
}

export async function 批准划转申请(id: string, 附言?: string): Promise<回> {
  try {
    const me = await requireUser();
    await 视图写拦("EntLegacyTransfer.approve");
    const r = await 批准划转(me, await 权限组织(), String(id ?? ""), await 字典(), await 客户状态自动(), new Date(), 附言);
    if (!r.ok) { revalidatePath(划转审核页); return r; }
    await 通知申请人结果(r.通知, true, r.项目名, me.name ?? "", id, undefined, r.projectId, r.附言);
    await recordAudit({
      user: me, action: "legacy-transfer-approve", entity: "Project", entityId: r.projectId,
      summary: `批准历史留存项目「${r.项目名}」的划转（免必填）：${r.从} → ${r.到}${r.打了提成标记 ? "，标为提成已线下结清" : r.清了提成标记 ? "，撤销提成已线下结清" : ""}`,
      detail: { 申请: id, 从: r.从, 到: r.到, 打了提成标记: r.打了提成标记, 清了提成标记: r.清了提成标记, ...(r.附言 ? { 附言: r.附言 } : {}) },
    });
    revalidatePath(划转审核页);
    revalidatePath("/projects");
    revalidatePath(`/projects/${r.projectId}`);
    revalidatePath(`/customers/${r.customerId}`);
    return { ok: true };
  } catch (e) { return 不在了(e); }
}

export async function 驳回划转申请(id: string, 理由: string): Promise<回> {
  try {
    const me = await requireUser();
    await 视图写拦("EntLegacyTransfer.reject");
    const r = await 驳回划转(me, await 权限组织(), String(id ?? ""), 理由, new Date());
    if (!r.ok) return r;
    await 通知申请人结果(r.通知, false, r.项目名, me.name ?? "", id, 理由.trim(), r.projectId);
    await recordAudit({ user: me, action: "legacy-transfer-reject", entity: "Project", entityId: r.projectId, summary: `驳回历史留存项目「${r.项目名}」的划转：${理由.trim()}`, detail: { 申请: id, 理由: 理由.trim() } });
    revalidatePath(划转审核页);
    revalidatePath(`/projects/${r.projectId}`);
    return { ok: true };
  } catch (e) { return 不在了(e); }
}
