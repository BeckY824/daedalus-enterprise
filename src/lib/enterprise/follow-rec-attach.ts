/**
 * 识别得晚的沟通录音，挂回本人已经存好的那条沟通（T-1427，道理同截图「再传一次」）。
 * 只认：本人的沟通、本人传的录音、同一个项目、没挂过没删、识别完了（识别失败也算；声音删了又没文字的不算）。
 * 能不能挂 = 能不能给这条沟通补传附件（api/attachments/access.ts 认沟通），不另写权限；挂上后走 沟通录音变后重判。
 */
import { 分段查 } from "@/lib/sql-chunk";
import { defaultClient } from "@/lib/prisma";
import { recordAudit } from "@/lib/audit";
import { 沟通给看档 } from "@/lib/biz-core/pool-line-scope";
import { 主题写 } from "@/lib/team-scope";
import { 认附件父记录 } from "@/lib/biz-core/attach-parent-enroll";
import { 不算沟通的类型 } from "@/lib/biz-core/tri-state-quota";
import { 是录音编号 } from "@/lib/biz-core/rec-words";
import { 沟通录音开着, 沟通录音没开放话, 沟通录音变了话 } from "./follow-rec";
import { 沟通录音变后重判 } from "./follow-rec-saved";
import type { 谁 } from "@/lib/biz-core/permissions";

export type 可挂录音 = { id: string; 录于: string; 时长毫秒: number | null };
export const 录音挂别处话 = "这条录音已经挂到另一条沟通上了";

const 能挂的 = (authorId: string) => ({
  authorId, purpose: "沟通", status: { in: ["待确认", "整理失败"] }, followUpId: null, deletedAt: null,
  OR: [{ audioPurgedAt: null }, { transcript: { not: null } }],
});

/** 本人记的、没删的、挂着项目的沟通。项目转走后限定连接读不到挂接行，这里直读；能不能挂由 能补传 判 */
const 本人沟通们 = async (me: 谁, ids: string[]) => (await 分段查([...new Set(ids)], (段) => defaultClient.followUp.findMany({ where: { id: { in: 段 }, ownerId: me.id, deletedAt: null, projectNode: { isNot: null } },
  select: { id: true, type: true, ownerId: true, customerId: true, afterSale: true, createdAt: true, projectNode: { select: { projectId: true } } },
}))).filter((f) => !(不算沟通的类型 as readonly string[]).includes(f.type)).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()); // 分段后整体再按时间倒序：下面只认最新那条

const 能补传 = async (me: 谁, followUpId: string, now: Date) =>
  认附件父记录({ opportunityId: null, leadId: null, contactId: null, projectId: null, followUpId, userId: me.id, createdAt: now }, true);

/** 这批沟通各自能挂哪些录音；没有的不在结果里 */
export async function 查可挂录音(me: 谁, followUpIds: string[], now: Date = new Date()): Promise<Record<string, 可挂录音[]>> {
  const 果: Record<string, 可挂录音[]> = {};
  if (!followUpIds.length || !(await 沟通录音开着())) return 果;
  const 录 = await defaultClient.entCoachRecording.findMany({ where: 能挂的(me.id), orderBy: { startedAt: "asc" }, select: { id: true, projectId: true, startedAt: true, durationMs: true } });
  if (!录.length) return 果;
  // 权限整批判：都是本人记的，同项目、同客户、同是否售后的只认最新那条（回避期收起只收旧的）；点「挂到这条」时再按那一条完整判
  const 认过 = new Map<string, boolean>();
  const 们沟通 = await 本人沟通们(me, followUpIds);
  const 档 = await 沟通给看档(me, 们沟通); // 回避期收起是逐条的，整批查一次，别让人点了才被拒
  for (const f of 们沟通) {
    if (档.get(f.id)?.档 === "收起·回避") continue;
    const 们 = 录.filter((r) => r.projectId === f.projectNode!.projectId);
    if (!们.length) continue;
    const 组 = `${f.projectNode!.projectId}:${f.customerId}:${f.afterSale}`;
    if (!认过.has(组)) 认过.set(组, !("错" in (await 能补传(me, f.id, now))));
    if (!认过.get(组)) continue;
    果[f.id] = 们.map((r) => ({ id: r.id, 录于: r.startedAt.toISOString(), 时长毫秒: r.durationMs }));
  }
  return 果;
}

export async function 挂上录音(me: 谁 & { name: string }, followUpId: unknown, 录音id: unknown, now: Date = new Date()): Promise<{ ok: true } | { ok: false; error: string; 状态: number }> {
  const 不行 = (error: string, 状态 = 409) => ({ ok: false as const, error, 状态 });
  if (!(await 沟通录音开着())) return 不行(沟通录音没开放话, 403);
  if (typeof followUpId !== "string" || !是录音编号(录音id)) return 不行("找不到这条录音", 404);
  const f = (await 本人沟通们(me, [followUpId]))[0];
  if (!f) return 不行("只能挂到自己记的、还在的沟通上", 404);
  const 权 = await 能补传(me, f.id, now);
  if ("错" in 权) return 不行(权.错, 权.状态);
  const 改 = await 主题写(() => defaultClient.entCoachRecording.updateMany({
    where: { ...能挂的(me.id), id: 录音id, projectId: f.projectNode!.projectId },
    data: { status: "已发出", followUpId: f.id, endedAt: now },
  }));
  if (改.count !== 1) {
    const r = await defaultClient.entCoachRecording.findFirst({ where: { id: 录音id, authorId: me.id, purpose: "沟通", deletedAt: null }, select: { followUpId: true } });
    if (r?.followUpId === f.id) return { ok: true }; // 连点、回包丢了再点
    return 不行(r?.followUpId ? 录音挂别处话 : 沟通录音变了话);
  }
  await recordAudit({ user: me, action: "recording-attach", entity: "EntCoachRecording", entityId: 录音id, summary: `给${权.叫法}挂上了录音`, detail: { followUpId: f.id, 录音id } });
  await 沟通录音变后重判(f.id, false);
  return { ok: true };
}
