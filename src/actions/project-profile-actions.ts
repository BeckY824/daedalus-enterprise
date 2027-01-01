"use server";
/** 项目画像改一项存一项、忽略画像建议、补画像回执和撤销态的页面入口（从 projects/actions.ts 搬出，T-1798） */
import { revalidatePath } from "next/cache";
import { getBusiness } from "@/lib/business";
import { 项目模式没开提示 } from "@/lib/business-tab-name";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { 不在了 } from "@/lib/not-there";
import { 字典定义, 项目画像项 } from "@/lib/biz-core/dict";
import { 改项目画像, type 画像改动, type 画像字段 } from "@/lib/project/profile";
import { 记这个项目的自动推进 } from "@/lib/project/auto-advance";
import { 忽略动作 } from "@/lib/project/profile-suggest";
import { 取恢复回执, 取撤销态, type 恢复回执, type 补画像撤销态 } from "@/lib/project/profile-receipts";
import { 能管项目 } from "@/lib/biz-core/project-can";
import { 权限组织 } from "@/lib/biz-core/org";
import { 有规矩 } from "@/lib/house-rules";

const 没开 = { ok: false as const, error: 项目模式没开提示 };

async function 开着(): Promise<boolean> {
  return (await getBusiness()).projectMode === true;
}

function 刷新项目(projectId?: string, customerId?: string) {
  revalidatePath("/projects");
  if (projectId) revalidatePath(`/projects/${projectId}`);
  if (customerId) revalidatePath(`/customers/${customerId}`);
}

/** 留痕里画像字段的叫法：跟字典的名字 */
const 画像字段名 = (k: 画像字段): string => 字典定义[项目画像项.find((x) => x.键 === k)!.种类].名;

/** 企业版项目画像（P11）：详情页「项目画像」卡改一项存一项；规矩见 lib/project/profile.ts */
export async function 改项目画像Action(projectId: string, patch: 画像改动) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    const r = await 改项目画像(me, projectId, patch);
    if (r.ok && r.变了.length) {
      const p = await prisma.project.findUnique({ where: { id: projectId }, select: { name: true, customerId: true } });
      await recordAudit({
        user: me, action: "update", entity: "Project", entityId: projectId,
        summary: `编辑项目「${p?.name ?? ""}」：改了${r.变了.map(画像字段名).join("、")}`,
      });
      await 记这个项目的自动推进(me, projectId, r.自动推到);
      刷新项目(projectId, p?.customerId);
    }
    return r.ok ? { ok: true as const, ...(r.自动推到 ? { 自动推到: r.自动推到 } : {}), ...(r.原约 ? { 原约: r.原约 } : {}), ...(r.推前 ? { 推前: r.推前, 推记: r.推记 } : {}) } : r;
  } catch (e) { return 不在了(e); }
}

/** 人点了「忽略」：记在这条沟通上，同一条之后不再提醒（记操作日志，不加表） */
export async function 忽略画像建议Action(projectId: string, followUpId: string): Promise<{ ok: boolean }> {
  const me = await requireUser();
  try {
    // 只有出得了卡的人（项目负责人）才有「忽略」可记：别人给任意一条沟通记忽略，会让负责人那边不再出卡
    const 项目 = await prisma.project.findFirst({ where: { id: String(projectId ?? "") }, select: { ownerId: true, pooledAt: true } });
    if (!项目 || 项目.ownerId !== me.id || !能管项目(me, 项目, await 权限组织())) return { ok: false };
    const f = await prisma.followUp.findFirst({ where: { id: String(followUpId ?? ""), projectNode: { projectId: String(projectId ?? "") } }, select: { id: true } });
    if (!f) return { ok: false };
    await recordAudit({ user: me, action: 忽略动作, entity: "FollowUp", entityId: f.id, summary: "忽略了 AI 的补画像建议" });
    return { ok: true };
  } catch {
    return { ok: false };
  }
}

/** 项目页加载时取回「我、这个项目」确认写入（不限时间）且没撤完的补画像回执（刷新后恢复，只读；别人写入的不给） */
export async function 取恢复回执Action(projectId: string): Promise<恢复回执[]> {
  const me = await requireUser();
  try {
    if (!有规矩("项目")) return [];
    const id = String(projectId ?? "");
    const 项目 = await prisma.project.findFirst({ where: { id }, select: { ownerId: true, pooledAt: true } });
    if (!项目 || !能管项目(me, 项目, await 权限组织())) return [];
    return await 取恢复回执(me, id);
  } catch {
    return [];
  }
}

/** 操作记录里一条 AI 补画像：只有确认写入的本人拿得到每一项的去向（拿到才给撤销 / 逐项退回入口），别人只看记录。撤销本身走 undoProposal，同一个函数 */
export async function 取补画像撤销态Action(审计号: string): Promise<补画像撤销态 | null> {
  const me = await requireUser();
  try {
    if (!有规矩("项目")) return null;
    return await 取撤销态(me, String(审计号 ?? ""));
  } catch {
    return null;
  }
}
