/**
 * 放回公海每日限额（E-612，迁移 199，表 EntReleaseCap）：硬约束，单人单日放回公海超过 20 条，第 21 条起不直接进公海，
 * 挂成「待直属上级审批」，批了才进公海；驳回则线索留在他名下。
 * - 算法：北京自然日、按放回的人；当日用量 = 已放回 + 待审批 + 已批准，批量放回每条都算；批量一次跨过 20 的，前面的照常放、超出的挂审批
 * - 一条 = 一个客户或一个项目（客户连带进公海的项目不另算）。超时自动收回、离职停用放进公海、建项目向导「公海捞取」（不是退回）都不走这里
 * - 审批人：组织架构里的实线直属上级（在职）；没有 / 已停用 = 总管理（在职 director，不含申请人自己，都能批）；再没有 = 系统管理员
 * - 系统管理员不受限（不记台账）；销售管理、总管理自己放回也适用（交各自直属上级）
 * - 计数和挂起都在放回那一笔事务里写（占额度们 传事务 tx），放失败整笔回滚，台账不会多记
 * - 批准时由服务端照申请人身份再放一遍（跳过限额，别的校验照旧）；放不了的标「已作废」写原因，不静默丢
 * 只在企业版生效
 */
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { 企业版 } from "./switch";
import { beijingDay } from "@/lib/business-clock";
import { 直属上级of, 是系统管理员of, type 组织 } from "./org-core";
import { 是系统管理员, type 谁 } from "./permissions";
import { notify } from "./notify";

export const 每日上限 = 20;
export const 审批页 = "/pool/approvals";
const 记数的状态 = ["已放回", "待审批", "已批准"];

type 库 = Pick<Prisma.TransactionClient, "entReleaseCap">;

export const 额度话 = {
  没人可批: "今天放回公海已超过 20 条，需要直属上级审批，但现在没有在岗的上级或总管理可以审批，请联系系统管理员",
  已在审批: "已经在待上级审批了，批了才会进公海",
  项目已提交: `今天放回公海已超过 ${每日上限} 条：这个项目已提交直属上级审批，批准后才会进公海，批准前仍在你名下`,
} as const;

/** 这位今天（北京自然日）已用的条数 */
export async function 今日已用(db: 库, userId: string, 现在: Date = new Date()): Promise<number> {
  return db.entReleaseCap.count({ where: { userId, day: beijingDay(现在), status: { in: 记数的状态 } } });
}

/** 审批人：{ 直属: 直属上级（在职）或 null, 收: 通知谁 }；没有可审批的 = null */
export function 找审批人(org: 组织, 申请人: string): { 直属: string | null; 收: string[] } | null {
  const 上 = 直属上级of(org, 申请人);
  if (上) return { 直属: 上, 收: [上] };
  const 总 = [...org.成员.values()].filter((m) => m.角色们.includes("director") && m.userId !== 申请人).map((m) => m.userId).sort();
  if (总.length) return { 直属: null, 收: 总 };
  const 管 = [...org.成员.keys()].filter((id) => id !== 申请人 && 是系统管理员of(org, id)).sort();
  return 管.length ? { 直属: null, 收: 管 } : null;
}

export type 拆分结果 =
  | { ok: true; 直接: string[]; 挂起: string[]; 已挂着: string[]; 审批人: { 直属: string | null; 收: string[] } | null; 受限: boolean }
  | { ok: false; error: string };

/**
 * 在放回那一笔事务里占额度：按给的顺序，今天还剩几条就直接放几条（记「已放回」），超出的记「待审批」；
 * 已经挂着待审批的目标不重复挂（回「已挂着」）。系统管理员 / 不是企业版 = 全部直接放、不记台账。
 * 要挂起却找不到审批人 = 整笔不放（ok:false，什么都没写）
 */
export async function 占额度们(
  tx: Prisma.TransactionClient, me: 谁, org: 组织 | null, kind: "customer" | "project", 目标们: string[],
  带: { reason?: string | null; opts?: Record<string, unknown> | null } = {}, 现在: Date = new Date(),
): Promise<拆分结果> {
  if (!企业版() || !org || 是系统管理员(me, org)) return { ok: true, 直接: [...目标们], 挂起: [], 已挂着: [], 审批人: null, 受限: false };
  const 挂着 = new Set((await tx.entReleaseCap.findMany({ where: { kind, targetId: { in: 目标们 }, status: "待审批" }, select: { targetId: true } })).map((r) => r.targetId));
  const 已挂着 = 目标们.filter((id) => 挂着.has(id));
  const 要放 = 目标们.filter((id) => !挂着.has(id));
  const 剩 = Math.max(0, 每日上限 - (await 今日已用(tx, me.id, 现在)));
  const 直接 = 要放.slice(0, 剩);
  const 挂起 = 要放.slice(剩);
  const 审批人 = 挂起.length ? 找审批人(org, me.id) : null;
  if (挂起.length && !审批人) return { ok: false, error: 额度话.没人可批 };
  const day = beijingDay(现在);
  const 原因 = 带.reason ?? null;
  const opts = 带.opts && Object.keys(带.opts).length ? JSON.stringify(带.opts) : null;
  if (直接.length) await tx.entReleaseCap.createMany({ data: 直接.map((targetId) => ({ userId: me.id, day, kind, targetId, status: "已放回", reason: 原因, opts, createdAt: 现在 })) });
  if (挂起.length) await tx.entReleaseCap.createMany({ data: 挂起.map((targetId) => ({ userId: me.id, day, kind, targetId, status: "待审批", reason: 原因, opts, approverId: 审批人!.直属, createdAt: 现在 })) });
  return { ok: true, 直接, 挂起, 已挂着, 审批人, 受限: true };
}

/** 撤销放进公海：撤回的不算放回过一次，台账里这几条今天的「已放回」改「已作废」 */
export async function 作废已放回(db: 库, userId: string, kind: "customer" | "project", 目标们: string[], 现在: Date = new Date()): Promise<number> {
  if (!企业版() || !目标们.length) return 0;
  return (await db.entReleaseCap.updateMany({
    where: { userId, kind, targetId: { in: 目标们 }, status: "已放回", day: beijingDay(现在) },
    data: { status: "已作废", note: "撤销放回", decidedAt: 现在 },
  })).count;
}

/** 给审批人发一条站内通知（同时推飞书，走 notify）：一次放回挂起 N 条合一条，key 按第一条台账行 */
export async function 通知待审批(申请人名: string, 审批人: { 收: string[] }, n: number, 首行id: string): Promise<void> {
  await notify(审批人.收, {
    kind: "放回审批",
    title: `${申请人名} 有 ${n} 条放回公海等你审批`,
    body: `${申请人名} 今天放回公海已超过 ${每日上限} 条，超出的 ${n} 条要直属上级审批后才会进公海；批准前线索仍在他名下。`,
    link: 审批页,
    key: `release-cap:${首行id}`,
  });
}

export type 待批行 = {
  id: string; userId: string; 申请人: string; kind: "customer" | "project"; targetId: string; 名称: string; reason: string | null; createdAt: Date; day: string;
};

/** 我能批的人：存的审批人本人；存的审批人已停用 / 没有审批人时，总管理；系统管理员都能批 */
export function 能批(org: 组织, me: 谁, 行: { userId: string; approverId: string | null }): boolean {
  if (行.userId === me.id) return false;
  if (是系统管理员(me, org)) return true;
  if (行.approverId && org.成员.has(行.approverId)) return 行.approverId === me.id;
  return !!org.成员.get(me.id)?.角色们.includes("director");
}

/** 我这边待批的放回申请（按申请时间） */
export async function 待我批的放回(me: 谁, org: 组织): Promise<待批行[]> {
  const 行们 = await prisma.entReleaseCap.findMany({ where: { status: "待审批" }, orderBy: { createdAt: "asc" } });
  const 能 = 行们.filter((r) => 能批(org, me, r));
  if (!能.length) return [];
  const 人 = new Map((await prisma.user.findMany({ where: { id: { in: [...new Set(能.map((r) => r.userId))] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  const { 看全部 } = await import("@/lib/team-scope");
  const { 客户显名 } = await import("./customer-title");
  const 客户们 = await 看全部(() => prisma.customer.findMany({
    where: { id: { in: 能.filter((r) => r.kind === "customer").map((r) => r.targetId) } }, select: { id: true, name: true, shortName: true, customerNo: true },
  }));
  const 项目们 = await 看全部(() => prisma.project.findMany({ where: { id: { in: 能.filter((r) => r.kind === "project").map((r) => r.targetId) } }, select: { id: true, name: true } }));
  const 客户名 = new Map(客户们.map((c) => [c.id, 客户显名(c)]));
  const 项目名 = new Map(项目们.map((p) => [p.id, p.name]));
  return 能.map((r) => ({
    id: r.id, userId: r.userId, 申请人: 人.get(r.userId) ?? "", kind: r.kind as "customer" | "project", targetId: r.targetId,
    名称: (r.kind === "customer" ? 客户名 : 项目名).get(r.targetId) ?? "（已不在）", reason: r.reason, createdAt: r.createdAt, day: r.day,
  }));
}

/** 我有几条待批（首页待办、导航小红点用） */
export async function 待我批的放回数(me: 谁, org: 组织 | null): Promise<number> {
  if (!企业版() || !org) return 0;
  const 行们 = await prisma.entReleaseCap.findMany({ where: { status: "待审批" }, select: { userId: true, approverId: true } });
  return 行们.filter((r) => 能批(org, me, r)).length;
}

/** 抢着把待审批的行定成批准 / 驳回 / 作废：只认还是「待审批」的，并发两人点只有先到的生效。回抢到的行 */
export async function 抢定(ids: string[], status: "已批准" | "已驳回" | "已作废", 谁id: string, note: string | null = null): Promise<string[]> {
  const 抢到: string[] = [];
  for (const id of ids) {
    const r = await prisma.entReleaseCap.updateMany({ where: { id, status: "待审批" }, data: { status, decidedById: 谁id, decidedAt: new Date(), note } });
    if (r.count) 抢到.push(id);
  }
  return 抢到;
}

/** 决定结果通知申请人（批准 / 驳回各一条，同一批 key 按第一行） */
export async function 通知申请人结果(
  申请人: string, 批: boolean, n: number, 批人: string, 首行id: string, 理由?: string | null,
): Promise<void> {
  await notify([申请人], {
    kind: "放回审批",
    title: 批 ? `你的 ${n} 条放回公海已获批准` : `你的 ${n} 条放回公海没有批准`,
    body: 批 ? `${批人} 批准了，已放进公海。` : `${批人} 驳回了：${理由 ?? ""}。这些线索仍在你名下。`,
    link: null,
    key: `release-cap-done:${首行id}`,
  });
}

/** 系统管理员放回公海不受限但留痕（E-615）：每次放回写一条操作日志（谁、哪天、几条，批量一条带条数和 ids），日志里动作叫「管理员放回公海」 */
export async function 记管理员放回(me: 谁 & { name?: string }, org: 组织 | null, kind: "customer" | "project", ids: string[]): Promise<void> {
  if (!企业版() || !org || !ids.length || !是系统管理员(me, org)) return;
  const { recordAudit } = await import("@/lib/audit");
  await recordAudit({
    user: me as Parameters<typeof recordAudit>[0]["user"], action: "admin-release", entity: kind === "customer" ? "Customer" : "Project",
    entityId: ids.length === 1 ? ids[0] : null,
    summary: `系统管理员放回公海 ${ids.length} 条${kind === "customer" ? "客户" : "项目"}（${beijingDay(new Date())}）`,
    detail: { 条数: ids.length, ids, 日: beijingDay(new Date()) },
  });
}

/**
 * 挂着待审批的项目 id（E-615）：待审批的项目本身 + 待审批客户名下还没进公海的项目。
 * 这些线索「退出超时计时、不计持有」：超时扫描（reply-overdue 链上的）、持有数（project/db 持有数）都排除它们；
 * 批准进公海、驳回（从驳回时刻起重新计时，见 驳回后重新计时）、作废后恢复。userId 给了只看他名下的
 */
export async function 待审批的项目ids(db: Pick<Prisma.TransactionClient, "entReleaseCap" | "project">, userId?: string): Promise<string[]> {
  const 行 = await db.entReleaseCap.findMany({ where: { status: "待审批", ...(userId ? { userId } : {}) }, select: { kind: true, targetId: true } });
  if (!行.length) return [];
  const 项目 = new Set(行.filter((r) => r.kind === "project").map((r) => r.targetId));
  const 客户 = 行.filter((r) => r.kind === "customer").map((r) => r.targetId);
  if (客户.length) for (const p of await db.project.findMany({ where: { customerId: { in: 客户 }, pooledAt: null }, select: { id: true } })) 项目.add(p.id);
  return [...项目];
}

/** 挂着待审批放回的客户 id（客户级三态「待回收」钟排除：待审批期间不提醒、不被系统收回） */
export async function 待审批的客户ids(db: Pick<Prisma.TransactionClient, "entReleaseCap">): Promise<Set<string>> {
  const 行 = await db.entReleaseCap.findMany({ where: { status: "待审批", kind: "customer" }, select: { targetId: true } });
  return new Set(行.map((r) => r.targetId));
}

/** 驳回（或作废）后从这一刻起重新正常计时：这些项目的超时链从现在起算，不补算待审批期间的时间 */
export async function 驳回后重新计时(行们: { kind: string; targetId: string }[], 现在: Date = new Date()): Promise<void> {
  const 客户 = 行们.filter((r) => r.kind === "customer").map((r) => r.targetId);
  const ids = new Set(行们.filter((r) => r.kind === "project").map((r) => r.targetId));
  if (客户.length) for (const p of await prisma.project.findMany({ where: { customerId: { in: 客户 }, pooledAt: null }, select: { id: true } })) ids.add(p.id);
  if (!ids.size) return;
  // 有链的：起点挪到现在、清已提醒标记；没链的：靠 replyStartAt 从现在起算
  await prisma.entReplyOverdue.updateMany({ where: { projectId: { in: [...ids] }, stoppedAt: null }, data: { since: 现在, anchorAt: 现在, overdueAt: null } });
  await prisma.project.updateMany({ where: { id: { in: [...ids] }, replyOverdue: { is: null } }, data: { replyStartAt: 现在, replyEndAt: null } });
}
