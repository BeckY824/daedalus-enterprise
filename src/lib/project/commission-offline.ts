/**
 * 企业版项目「提成已线下结清」标记（E-564 第 1 条，选做法 A）。
 *
 *   - 背景：老单补上底价后，系统会按底价固定一笔实际提成，可能和当年线下已发的提成重复。标了的项目 固定实际提成（commission-db.ts）直接不固定，
 *     底价照样能填、照样存；提成卡写「提成已线下结清，不在系统计提」，AI 查提成表不列这些项目，项目合并时标记跟着留下的项目走
 *   - 谁能标 / 撤销：只有系统管理员（业务角色判，permissions.ts 是系统管理员）。销售、总管理以外的都拒绝；服务端判，界面不摆只是提示
 *   - 已经固定了实际提成的项目不能再标（要改金额走「更正」）；撤销 = 清掉两列，之后再填底价 / 赢单照常固定
 *   - 留痕：标、撤销各写一条操作日志（AuditLog entity Project，action commission-offline / commission-offline-undo），和改项目同一个事务
 *   - 存量：scripts/ent-commission-offline-mark.ts 按名单一次性打标；不进编辑项目、导入、批量
 */
import type { Prisma } from "@/generated/prisma";
import { 查完再写 } from "@/lib/check-then-write";
import { 企业版 } from "@/lib/enterprise/switch";
import { 权限组织 } from "@/lib/enterprise/org";
import { 视图写拦 } from "@/lib/enterprise/view-as";
import { 是系统管理员, type 谁 } from "@/lib/enterprise/permissions";
import { 看全部 } from "@/lib/team-scope";
import { 读组织 } from "@/lib/enterprise/org";
import { notify } from "@/lib/enterprise/notify";
import { 固定实际提成, 提醒补底价, 补底价键, 能判待判定, 待判定的人们 } from "./commission-db";
import { 是交付 } from "./nodes";

type 结果 = { ok: true; 变了: boolean; customerId?: string } | { ok: false; error: string };

export const 线下结清动作 = "commission-offline";
export const 撤销线下结清动作 = "commission-offline-undo";
import { 只有系统管理员能标话, 只有销售管理能判话 } from "./commission-offline-words";
export { 线下结清文案, 只有系统管理员能标话, 待判定文案, 只有销售管理能判话 } from "./commission-offline-words";
export const 判待判定线下动作 = "commission-pending-offline";
export const 判待判定系统算动作 = "commission-pending-system";

/** 界面上标成已线下结清后不用再补底价：这个项目没读的补底价提醒一起标为已读（T-0750）。存量打标脚本不做这一步；历史留存划转（T-0219）打标时也调 */
export const 补底价提醒标已读 = (tx: Pick<Prisma.TransactionClient, "entNotice">, projectId: string, 现在: Date) =>
  tx.entNotice.updateMany({ where: { dedupeKey: 补底价键(projectId), readAt: null }, data: { readAt: 现在 } });

/** 标 / 撤销「提成已线下结清」。权限、已固定拦截、操作日志都在这里（服务端） */
export async function 标提成已线下结清(me: 谁 & { name: string }, projectId: string, 标: boolean, 现在: Date = new Date()): Promise<结果> {
  if (!企业版()) return { ok: false, error: "提成是企业版的功能" };
  await 视图写拦("Project.commissionOffline");
  const org = await 权限组织();
  if (!是系统管理员(me, org)) return { ok: false, error: 只有系统管理员能标话 };
  return 查完再写(async (tx) => {
    const p = await 看全部(() => tx.project.findUnique({ where: { id: String(projectId ?? "") }, select: { id: true, name: true, ownerId: true, customerId: true, phase: true, result: true, commissionOfflineSettledAt: true, commissionOfflinePendingAt: true } }));
    if (!p) return { ok: false as const, error: "这个项目已经不在了，刷新看看" };
    if ((p.commissionOfflineSettledAt !== null) === 标) return { ok: true as const, 变了: false, customerId: p.customerId };
    // 异常状态也放行标线下结清（M-提成-04：两种都是「不计」，不冲突；改回进程后仍按线下结清不计）
    if (标) {
      const c = await tx.entCommission.findUnique({ where: { projectId: p.id }, select: { fixedAt: true } });
      if (c?.fixedAt) return { ok: false as const, error: "这个项目的实际提成已经固定了，不能标线下结清（要改金额请用「更正」）" };
    }
    const 改 = await 看全部(() => tx.project.updateMany({
      where: { id: p.id, commissionOfflineSettledAt: 标 ? null : { not: null } },
      data: { commissionOfflineSettledAt: 标 ? 现在 : null, commissionOfflineSettledById: 标 ? me.id : null, ...(标 ? { commissionOfflinePendingAt: null } : {}) },
    }));
    if (!改.count) return { ok: true as const, 变了: false, customerId: p.customerId };
    // 撤销时：已在订单、底价也填了的，当场按系统规则补固定（否则再存同一个底价会「没变」直接返回、进订单也不会再走，一直卡在预估）
    const 补固定 = !标 && p.phase === "订单" ? await 固定实际提成(tx, p.id) : false;
    // 标着的时候没催过底价，撤了照常催（T-0750）：不在订单、有底价、发过的 提醒补底价 自己判掉
    if (!标) await 提醒补底价(tx, p.id, { 补发: true });
    else await 补底价提醒标已读(tx, p.id, 现在);
    await tx.auditLog.create({
      data: {
        userId: me.id, userName: me.name, action: 标 ? 线下结清动作 : 撤销线下结清动作, entity: "Project", entityId: p.id, at: 现在,
        summary: `项目「${p.name}」${标 ? "标为提成已线下结清（不在系统计提）" : "撤销提成已线下结清"}`,
        detail: JSON.stringify({ 提成已线下结清: 标, 负责人: p.ownerId, ...(标 && p.commissionOfflinePendingAt ? { 原待判定: p.commissionOfflinePendingAt.toISOString() } : {}), ...(标 ? {} : { 原标记时刻: p.commissionOfflineSettledAt?.toISOString() ?? null, 补固定 }) }),
      },
    });
    return { ok: true as const, 变了: true, customerId: p.customerId };
  });
}

/**
 * 「待判定」（E-566 第三态）：还在推进的老订单打的，不阻断、不算默认提成、不固定实际提成（固定实际提成 跳过）；
 * 结局推到交付结清那刻（lib/project/db.ts 改节点，事务提交后）提醒负责人所在线的销售管理，点进去在提成卡上选：
 *   - 线下已结清 → 改成「提成已线下结清」（SettledAt / ById 写上、待判定清掉）；
 *   - 系统算 → 去掉标记，当场按系统规则固定实际提成（底价已填才固定，没填就留着等负责人填了再固定）。
 * 只有销售管理（负责人所在线）和系统管理员能选，服务端判；每次改写一条操作日志，和改项目同一个事务
 */
export async function 待判定结清提醒(p: { id: string; name: string; ownerId: string; pendingAt: Date }): Promise<void> {
  try {
    const org = await 读组织();
    if (!org) return;
    await notify(待判定的人们(org, p.ownerId), {
      kind: "提成待判定",
      title: `项目「${p.name}」已交付结清，请确认提成是线下已结清还是系统算`,
      body: "这个老订单当时标了「提成待判定」，现在结清了：请在项目的提成卡上选「线下已结清」或「系统算」。",
      link: `/projects/${p.id}`,
      // 按项目 id + 这次打待判定的时刻去重：同一次标记下退回再结清只发一条；重新打标 / 合并带来新的待判定会再提醒
      key: `commission-pending:${p.id}:${p.pendingAt.getTime()}`,
    });
  } catch { /* 通知不能连累推进结局 */ }
}

export type 判定选择 = "线下" | "系统算";

export async function 判待判定提成(me: 谁 & { name: string }, projectId: string, 选: 判定选择, 现在: Date = new Date()): Promise<结果 & { 固定了?: boolean }> {
  if (!企业版()) return { ok: false, error: "提成是企业版的功能" };
  if (选 !== "线下" && 选 !== "系统算") return { ok: false, error: "请选「线下已结清」或「系统算」" };
  await 视图写拦("Project.commissionPending");
  const org = await 权限组织();
  return 查完再写(async (tx) => {
    const p = await 看全部(() => tx.project.findUnique({ where: { id: String(projectId ?? "") }, select: { id: true, name: true, ownerId: true, customerId: true, result: true, commissionOfflineSettledAt: true, commissionOfflinePendingAt: true } }));
    if (!p) return { ok: false as const, error: "这个项目已经不在了，刷新看看" };
    if (!能判待判定({ id: me.id, role: me.role ?? "" }, p.ownerId, org)) return { ok: false as const, error: 只有销售管理能判话 };
    if (!p.commissionOfflinePendingAt || p.commissionOfflineSettledAt) return { ok: false as const, error: "这个项目已经不是「提成待判定」了，刷新看看" };
    if (!是交付(p.result)) return { ok: false as const, error: "项目还没交付结清，结清后再判定" };
    const 改 = await 看全部(() => tx.project.updateMany({
      where: { id: p.id, commissionOfflinePendingAt: { not: null }, commissionOfflineSettledAt: null },
      data: { commissionOfflinePendingAt: null, ...(选 === "线下" ? { commissionOfflineSettledAt: 现在, commissionOfflineSettledById: me.id } : {}) },
    }));
    if (!改.count) return { ok: true as const, 变了: false, customerId: p.customerId };
    // 系统算：标记去掉后当场固定（底价没填 = 不固定，等负责人填了底价再固定）
    const 固定了 = 选 === "系统算" ? await 固定实际提成(tx, p.id) : false;
    if (选 === "系统算") await 提醒补底价(tx, p.id, { 补发: true }); // 待判定期间没催过底价，选了系统算照常催（T-0750）
    else await 补底价提醒标已读(tx, p.id, 现在);
    await tx.auditLog.create({
      data: {
        userId: me.id, userName: me.name, action: 选 === "线下" ? 判待判定线下动作 : 判待判定系统算动作, entity: "Project", entityId: p.id, at: 现在,
        summary: `项目「${p.name}」提成待判定 → ${选 === "线下" ? "线下已结清（不在系统计提）" : "系统算"}`,
        detail: JSON.stringify({ 选择: 选, 负责人: p.ownerId, 原待判定: p.commissionOfflinePendingAt.toISOString(), ...(选 === "系统算" ? { 固定了 } : {}) }),
      },
    });
    return { ok: true as const, 变了: true, customerId: p.customerId, 固定了 };
  });
}
