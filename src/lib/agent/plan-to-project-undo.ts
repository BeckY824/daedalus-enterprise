/**
 * 计划卡写进项目下一步之后的撤回（T-1463）：本人、卡片撤销窗口内；下一步还是这张卡写的那样，事和日子一起退回。
 * 改前的值记在服务端留痕里，不信前端带回来的。被顶下另记的那条客户计划没被动过才一起收掉。
 */
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/audit";
import { 权限组织 } from "@/lib/biz-core/org";
import { 退一笔, 指纹, type 退不了 } from "@/lib/biz-core/follow-next-step";
import { 删本卡记号 } from "@/lib/biz-core/ai-card-once";
import { 卡片撤销窗口分钟, 卡片撤销过时话 } from "@/lib/enterprise/follow-perm";
import { 计划内容列, 计划版of } from "@/lib/project-core/clash-plan";
import { 时刻转北京墙钟 } from "@/lib/project-core/time-fields";
import { 空值符 } from "@/lib/empty-value";
import { 下一步给看 } from "@/lib/project/next-step-view";
import type { 下一步撤记 } from "./plan-to-project";
import { 页面动作 } from "@/lib/biz-core/page-acts";

// 页面动作经开机登记口取（T-1798）
const deletePlan = 页面动作("deletePlan");

export type 下一步留痕 = 下一步撤记 & { 时: number; 卡键?: string };

const 话: Record<Exclude<退不了["因"], "改过">, string> = {
  没了: "这个项目已经不在了，没有撤销",
  公海: "这个项目已经进了公海，没有撤销",
  结束: "这个项目已经结束，没有撤销",
  转走: "这个项目已经不归你负责，没有撤销",
};
const 墙 = (v: Date | string | null) => (v ? (时刻转北京墙钟(new Date(v)) ?? 空值符) : 空值符);

export async function 撤下一步(me: { id: string; name: string; role: string }, u: { customerId: string; projectId: string; 号: string }): Promise<{ ok: true; 另说?: string } | { ok: false; error: string }> {
  const 行 = await prisma.auditLog.findFirst({ where: { id: String(u.号 ?? ""), action: "ai_apply", entity: "Ai", entityId: "add_plan" }, select: { userId: true, detail: true } });
  let 记: 下一步留痕 | undefined;
  try { 记 = (JSON.parse(行?.detail ?? "null") as { 下一步撤销?: 下一步留痕 } | null)?.下一步撤销; } catch { /* 读不出当没有 */ }
  if (!行 || !记 || 记.项目 !== u.projectId) return { ok: false, error: "找不到那次写入的记录，没法撤销" };
  if (行.userId !== me.id) return { ok: false, error: "只有确认写入的那位本人能撤销" };
  if (Date.now() - 记.时 > 卡片撤销窗口分钟 * 60_000) return { ok: false, error: 卡片撤销过时话 };
  const r = await 退一笔(me, await 权限组织(), 记);
  if (!r.ok) {
    if (r.因 !== "改过") return { ok: false, error: 话[r.因] };
    const { at, 事 } = r.现!;
    if ((at?.toISOString() ?? null) === 记.改前 && 指纹(事) === 指纹(记.改前事)) return { ok: false, error: "下一步已经是写入前的样子，不用再撤" };
    const 看 = await 下一步给看(me, u.customerId, 记.项目, 事?.trim() ?? "");
    return { ok: false, error: `项目下一步现在是${看 ? `「${看}」` : "空的事项"} ${墙(at)}，写入后又改过，没有撤销，请到项目里看一眼` };
  }
  if (记.卡键) await 删本卡记号(me.id, 记.卡键);
  // 留痕只写项目名和日期，不带事项原文
  await recordAudit({
    user: me, action: "update", entity: "Project", entityId: 记.项目,
    summary: `编辑项目「${r.名}」：下一步时间 ${墙(记.改后)} → ${墙(r.退到)}（撤销 AI 跟进计划卡时退回）`,
    detail: { 下一步时间: { 原: 记.改后, 新: r.退到 }, 来源: "撤销 AI 跟进计划卡", ...(记.日志 ? { 撤的日志id: 记.日志 } : {}) },
  });
  await recordAudit({ user: me, action: "ai_undo", entity: "Ai", entityId: "next_step", summary: `撤销 AI 建议：项目「${r.名}」的下一步`, detail: { 撤: u.号 } });
  let 另说: string | undefined;
  if (记.计划) {
    const 计 = await prisma.followPlan.findUnique({ where: { id: 记.计划.id }, select: 计划内容列 });
    // 比内容不比 updatedAt：丢单关上、改回又打开也会动 updatedAt，内容没变就不算改过
    if (计 && (计.done || 计划版of(记.计划.id, 计) !== 记.计划.版 || !(await deletePlan(记.计划.id)).ok)) 另说 = "原来那件另记的客户跟进计划已经改过或做完，没有收掉，请看一眼";
  }
  revalidatePath(`/projects/${记.项目}`);
  revalidatePath(`/customers/${u.customerId}`);
  return { ok: true, ...(另说 ? { 另说 } : {}) };
}
