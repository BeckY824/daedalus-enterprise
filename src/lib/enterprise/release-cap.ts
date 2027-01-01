/**
 * （E-984 起每日上限 = 0 不限量：放回只记账不挂审批，旧待审批单照样能批 / 驳回；下面是 E-612 原规则，设置里改成正数 N 即按 N 条算，原默认 20）
 * 放回公海每日限额（E-612，迁移 199，表 EntReleaseCap）：硬约束，单人单日放回公海超过上限（原 20 条），超出的从下一条起不直接进公海，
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
import { 有规矩 } from "@/lib/house-rules";
import { beijingDay } from "@/lib/business-clock";
import { 直属上级of, 是系统管理员of, type 组织 } from "@/lib/project-core/org-core";
import { 是系统管理员, 能放回客户公海, 能放回公海, type 谁 } from "@/lib/biz-core/permissions";
import { 条线范围of } from "@/lib/biz-core/line-viewer";
import { notify } from "./notify";
import { 线索清单, 同批待审批 } from "./notice-named";
import { 权限组织 } from "@/lib/biz-core/org";
import { getSetting } from "@/lib/settings";
import { 申请带的判断, 认退回判断 } from "./return-judge-core";
import { 归谁of, type 归谁 } from "./release-cap-words";
import { 分段查 } from "@/lib/sql-chunk";
import { 看全部 } from "@/lib/team-scope";
import { 项目不在公海 } from "@/lib/project-core/pool-cond";
import { 放回办结 } from "@/lib/enterprise/notice-settle";
import { 附言尾 } from "./reject-reason";
import { 通知文字打码 } from "@/lib/biz-core/notice-mask";

/** 每人每日放回上限：0 = 不限（E-984 取代 E-612 的 20 条；放回不再挂审批，仍照常记 EntReleaseCap 台账供查「谁哪天退回几条」，E-990）。改成正数 = 恢复限额 */
export const 每日上限设置键 = "ent.releaseCapPerDay";
export async function 每日上限(): Promise<number> {
  const v = Number(await getSetting<number>(每日上限设置键).catch(() => null));
  return Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
}
export const 审批页 = "/pool/approvals";
// 记数的状态 = 已放回 / 待审批 / 已批准（下面两处 status in 写字面量，改动时两处一起改）
/** 冷项目三选一的放回（E-990 二：不限量、不要审批）：台账里记一行方便查条数，但不在上面三种记数状态里，不占别的入口的每日额度；退回记录单独把它算进条数 */
export const 三选一放回状态 = "三选一放回";
/** 作废行里这几种原因不算「放回没成、线索留在他名下」，不触发超时 / 三态重新计时 */
export const 撤销放回说明 = "撤销放回";
export const 离开名下说明 = "已不在申请人名下";
/** 上级代下属退的（申请人不是提交时的负责人）：线索离开原负责人名下，清理和批准时都记这句（T-0945） */
export const 离开原主说明 = "已不在原负责人名下";
/** 批准后照申请人放回时发现客户已不在他名下 / 已在公海的作废说明（pool-actions 写入）：线索不在他名下，同样不重计 */
export const 客户不在名下说明 = "这位客户已经不在他名下或已在公海，没有放回";
const 不重计的说明 = [撤销放回说明, 离开名下说明, 离开原主说明, 客户不在名下说明];

type 库 = Pick<Prisma.TransactionClient, "entReleaseCap">;

/**
 * 挂审批那一刻线索归谁（T-0945）：占额度们 存在 opts.原负责人。上级能代下属退，申请人不一定是负责人，离没离开名下、批准时放不放都比这个。
 * T-0945 以前挂的行没存 = null
 */
export function 提交时负责人(opts: string | null): string | null {
  try {
    const v = (JSON.parse(opts ?? "null") as { 原负责人?: unknown } | null)?.原负责人;
    return typeof v === "string" && v ? v : null;
  } catch { return null; }
}
/** 这行算谁名下的线索：提交时的负责人；旧行没存的按申请人 */
const 行主 = (r: { userId: string; opts: string | null }): string => 提交时负责人(r.opts) ?? r.userId;

export const 额度话 = {
  没人可批: "今天退回公海已超过限额，需要直属上级审批，但现在没有在岗的上级或总管理可以审批，请联系系统管理员",
  已在审批: "已经在待上级审批了，批了才会进公海",
  项目已提交: (归: 归谁 = "你") => `今天退回公海已超过限额：这个项目已提交直属上级审批，批准后才会进公海，批准前仍在${归}名下`,
} as const;

/** 这位今天（北京自然日）已用的条数 */
export async function 今日已用(db: 库, userId: string, 现在: Date = new Date()): Promise<number> {
  return db.entReleaseCap.count({ where: { userId, day: beijingDay(现在), status: { in: ["已放回", "待审批", "已批准"] } } });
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

export type 放回额度 = { 已用: number; 会挂起: number; 审批人: string | null; /** 要退的在谁名下，都是自己的不带（T-0965） */ 归?: 归谁 };
/** 这位再放 N 条，会有几条挂待上级审批、找谁批（确认框里提示用；系统管理员不受限） */
export async function 算放回额度(me: 谁, 条数: number, kind: "customer" | "project" = "customer", ids: string[] = []): Promise<放回额度> {
  const 空 = { 已用: 0, 会挂起: 0, 审批人: null };
  if (!有规矩("公海")) return 空;
  const org = await 权限组织();
  // 归 不看超没超限额、是不是系统管理员：确认框按它说「你」还是「原负责人」（T-0978）。退不了的不算进来，免得拿编号试出是不是同事的
  const 主们 = ids.length ? [...(await 现在归谁(ids.map((targetId) => ({ kind, targetId })))).values()] : [];
  const 能退 = (主: string | null) => (kind === "customer" ? 能放回客户公海(me, { salesOwnerId: 主, 在公海: false }, org) : !!主 && 能放回公海(me, { ownerId: 主 }, org));
  const 归 = 归谁of(主们.filter(能退), me.id), 带归 = 归 === "你" ? {} : { 归 };
  if (!org || 是系统管理员(me, org)) return { ...空, ...带归 };
  const 已用 = await 今日已用(prisma, me.id);
  const 上限 = await 每日上限();
  const 会挂起 = 上限 <= 0 ? 0 : Math.max(0, 已用 + Math.max(0, Math.floor(Number(条数) || 0)) - 上限);
  const 人 = 会挂起 ? 找审批人(org, me.id) : null;
  const 名 = 人 ? (await 分段查(人.收, (段) => prisma.user.findMany({ where: { id: { in: 段 } }, select: { name: true } }))).map((u) => u.name).join("、") : null;
  return { 已用, 会挂起, 审批人: 名, ...带归 };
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
  带: { reason?: string | null; /** 给函数 = 每个目标各存各的（整批客户退回，线索判断按客户分开） */ opts?: Record<string, unknown> | null | ((targetId: string) => Record<string, unknown> | null); 上限?: number } = {}, 现在: Date = new Date(),
): Promise<拆分结果> {
  if (!有规矩("公海") || !org || 是系统管理员(me, org)) return { ok: true, 直接: [...目标们], 挂起: [], 已挂着: [], 审批人: null, 受限: false };
  const 挂着 = new Set((await tx.entReleaseCap.findMany({ where: { kind, targetId: { in: 目标们 }, status: "待审批" }, select: { targetId: true } })).map((r) => r.targetId));
  const 已挂着 = 目标们.filter((id) => 挂着.has(id));
  const 要放 = 目标们.filter((id) => !挂着.has(id));
  // 事务里不再另走连接读设置（缓存过期时会等事务放连接、卡到事务超时）：调用方在开事务前读好传进来
  const 上限 = 带.上限 ?? (await 每日上限());
  const 剩 = 上限 > 0 ? Math.max(0, 上限 - (await 今日已用(tx, me.id, 现在))) : 要放.length;
  const 直接 = 要放.slice(0, 剩);
  const 挂起 = 要放.slice(剩);
  const 审批人 = 挂起.length ? 找审批人(org, me.id) : null;
  if (挂起.length && !审批人) return { ok: false, error: 额度话.没人可批 };
  const day = beijingDay(现在);
  const 原因 = 带.reason ?? null;
  // 挂起的行存下此刻的负责人（同一笔事务里读），清理和批准时照它核（T-0945）；直接放的不存
  const 归 = new Map<string, string | null>(!挂起.length ? [] : await 在看全部(async () => (kind === "customer"
    ? (await 分段查(挂起, (段) => tx.customer.findMany({ where: { id: { in: 段 } }, select: { id: true, salesOwnerId: true } }))).map((c) => [c.id, c.salesOwnerId] as const)
    : (await 分段查(挂起, (段) => tx.project.findMany({ where: { id: { in: 段 } }, select: { id: true, ownerId: true } }))).map((p) => [p.id, p.ownerId] as const))));
  const opts = (targetId: string) => {
    const 主 = 归.get(targetId);
    const o = { ...(typeof 带.opts === "function" ? 带.opts(targetId) : 带.opts), ...(主 ? { 原负责人: 主 } : {}) };
    return Object.keys(o).length ? JSON.stringify(o) : null;
  };
  if (直接.length) await tx.entReleaseCap.createMany({ data: 直接.map((targetId) => ({ userId: me.id, day, kind, targetId, status: "已放回", reason: 原因, opts: opts(targetId), createdAt: 现在 })) });
  if (挂起.length) await tx.entReleaseCap.createMany({ data: 挂起.map((targetId) => ({ userId: me.id, day, kind, targetId, status: "待审批", reason: 原因, opts: opts(targetId), approverId: 审批人!.直属, createdAt: 现在 })) });
  return { ok: true, 直接, 挂起, 已挂着, 审批人, 受限: true };
}

/** 撤销放进公海：撤回的不算放回过一次，台账里这几位最近一条「已放回」（按那条自己的 day 找，不按今天，跨过北京零点撤销也对得上）改「已作废」 */
export async function 作废已放回(db: 库, userId: string, kind: "customer" | "project", 目标们: string[], 现在: Date = new Date()): Promise<number> {
  if (!有规矩("公海") || !目标们.length) return 0;
  const 行们 = await db.entReleaseCap.findMany({ where: { userId, kind, targetId: { in: 目标们 }, status: { in: ["已放回", 三选一放回状态] } }, orderBy: { createdAt: "desc" }, select: { id: true, targetId: true } });
  const 最近 = new Map<string, string>();
  for (const r of 行们) if (!最近.has(r.targetId)) 最近.set(r.targetId, r.id);
  if (!最近.size) return 0;
  return (await db.entReleaseCap.updateMany({ where: { id: { in: [...最近.values()] }, status: { in: ["已放回", 三选一放回状态] } }, data: { status: "已作废", note: 撤销放回说明, decidedAt: 现在 } })).count;
}

/** 给审批人发一条站内通知（同时推飞书，走 notify）：一次放回挂起 N 条合一条，key 按第一条台账行 */
export async function 通知待审批(申请人名: string, 审批人: { 收: string[] }, n: number, 首行id: string, 归: 归谁 = "你"): Promise<void> {
  const { 段 } = await 线索清单(await 同批待审批(首行id));
  await notify(审批人.收, {
    kind: "放回审批",
    title: `${申请人名} 有 ${n} 条退回公海申请等你审批`,
    body: `${申请人名} 今天退回公海已超过限额，超出的 ${n} 条要直属上级审批后才会进公海；批准前线索仍在${归 === "你" ? "他" : 归}名下。${段 ? `涉及${段}。` : ""}`,
    link: 审批页,
    key: `release-cap:${首行id}`,
  });
}

export type 待批行 = {
  id: string; userId: string; 申请人: string; kind: "customer" | "project"; targetId: string; 名称: string; reason: string | null; /** 申请人退回时选的线索判断（T-0853 / T-0895）；没问过 = null */ 线索判断: string | null; /** 上级代退的：线索不在申请人名下（T-0965） */ 代退: boolean; createdAt: Date; day: string;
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
  await 清理离开名下的待审批().catch(() => 0); // 目标已不在申请人名下的先作废，不让上级对着它点批准
  const 行们 = await prisma.entReleaseCap.findMany({ where: { status: "待审批" }, orderBy: { createdAt: "asc" } });
  const 能 = 行们.filter((r) => 能批(org, me, r));
  if (!能.length) return [];
  const 人 = new Map((await prisma.user.findMany({ where: { id: { in: [...new Set(能.map((r) => r.userId))] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  const { 看全部 } = await import("@/lib/team-scope");
  const { 客户显名 } = await import("@/lib/biz-core/customer-title");
  const 客户们 = await 看全部(() => prisma.customer.findMany({
    where: { id: { in: 能.filter((r) => r.kind === "customer").map((r) => r.targetId) } }, select: { id: true, name: true, shortName: true, customerNo: true, salesOwnerId: true },
  }));
  const 项目们 = await 看全部(() => prisma.project.findMany({ where: { id: { in: 能.filter((r) => r.kind === "project").map((r) => r.targetId) } }, select: { id: true, name: true, ownerId: true } }));
  const 主 = new Map([...客户们.map((c) => [c.id, c.salesOwnerId] as const), ...项目们.map((p) => [p.id, p.ownerId] as const)]); // 旧行没存提交时负责人，看现负责人
  const 客户名 = new Map(客户们.map((c) => [c.id, 客户显名(c)]));
  const 项目名 = new Map(项目们.map((p) => [p.id, p.name]));
  return 能.map((r) => ({
    id: r.id, userId: r.userId, 申请人: 人.get(r.userId) ?? "", kind: r.kind as "customer" | "project", targetId: r.targetId,
    名称: (r.kind === "customer" ? 客户名 : 项目名).get(r.targetId) ?? "（已不在）", reason: r.reason, 线索判断: 认退回判断(申请带的判断(r.opts).值), 代退: (提交时负责人(r.opts) ?? 主.get(r.targetId) ?? r.userId) !== r.userId, createdAt: r.createdAt, day: r.day,
  }));
}

/** 我有几条待批（首页待办、导航小红点用） */
export async function 待我批的放回数(me: 谁, org: 组织 | null): Promise<number> {
  if (!有规矩("公海") || !org) return 0;
  const 行们 = await prisma.entReleaseCap.findMany({ where: { status: "待审批" }, select: { userId: true, approverId: true } }); // 不在这里清理：每分钟超时扫描已清，列表页（待我批的放回）仍清
  return 行们.filter((r) => 能批(org, me, r)).length;
}

/** 抢着把待审批的行定成批准 / 驳回 / 作废：只认还是「待审批」的，并发两人点只有先到的生效。回抢到的行 */
export async function 抢定(ids: string[], status: "已批准" | "已驳回" | "已作废", 谁id: string, note: string | null = null): Promise<string[]> {
  const 抢到: string[] = [];
  for (const id of ids) {
    const r = await prisma.entReleaseCap.updateMany({ where: { id, status: "待审批" }, data: { status, decidedById: 谁id, decidedAt: new Date(), note } });
    if (r.count) 抢到.push(id);
  }
  await 放回办结(抢到);
  return 抢到;
}

type 申请目标 = { id: string; userId: string; kind: string; targetId: string; opts: string | null };

/** 这几条申请的线索现在归谁（`kind:targetId` → 负责人）；进了公海的、不在了的不在表里。发通知前现读，不拿申请人当负责人 */
async function 现在归谁(行们: readonly Pick<申请目标, "kind" | "targetId">[]): Promise<Map<string, string | null>> {
  const 号 = (kind: string) => 行们.filter((r) => r.kind === kind).map((r) => r.targetId);
  return 看全部(async () => new Map<string, string | null>([
    ...(await 分段查(号("customer"), (段) => prisma.customer.findMany({ where: { id: { in: 段 }, pool: { is: null } }, select: { id: true, salesOwnerId: true } }))).map((c) => [`customer:${c.id}`, c.salesOwnerId] as const),
    ...(await 分段查(号("project"), (段) => prisma.project.findMany({ where: { id: { in: 段 }, ...项目不在公海 }, select: { id: true, ownerId: true } }))).map((p) => [`project:${p.id}`, p.ownerId] as const),
  ]));
}

/** 批准放进公海了，通知申请人（同一批一条，key 按第一行） */
export async function 通知申请人批准(申请人: string, n: number, 批人: string, 首行id: string, 行们: readonly Pick<申请目标, "kind" | "targetId">[] = [], 附言 = ""): Promise<void> {
  const { 段 } = await 线索清单(行们, true);
  await notify([申请人], {
    kind: "放回审批", title: `你的 ${n} 条退回公海申请已获批准`, body: `${批人} 批准了，已放进公海${段}。${附言尾(通知文字打码(附言))}`,
    link: null, key: `release-cap-done:${首行id}`,
  });
}

/**
 * 驳回了，通知申请人（一位申请人一条，key 按他的第一行）。发之前重读负责人（T-0926）：在申请人名下的才写「仍在你名下」，
 * 上级代下属退的、途中转走的、已进公海的照实写；不归他了的只报条数，不写是谁；还归收信人的写名字，只有一条时链到详情（T-1546）。
 * 上级代退的，另给原负责人一条（线索还在他名下才发，按申请人合并，T-0945）
 */
export async function 通知驳回(批人: string, 行们: readonly 申请目标[], 理由: string): Promise<void> {
  const 主 = await 现在归谁(行们);
  const 按人 = new Map<string, 申请目标[]>();
  for (const r of 行们) 按人.set(r.userId, [...(按人.get(r.userId) ?? []), r]);
  for (const [申请人, 他的] of 按人) {
    const 归 = 他的.map((r) => 主.get(`${r.kind}:${r.targetId}`));
    const 本人 = 归.filter((x) => x === 申请人).length;
    const 同事 = 归.filter((x) => x && x !== 申请人).length;
    const 量 = (n: number) => (n === 他的.length ? "这些线索" : `其中 ${n} 条`);
    const 余 = 他的.length - 本人 - 同事;
    const 我的 = await 线索清单(他的.filter((r) => 主.get(`${r.kind}:${r.targetId}`) === 申请人));
    const 话 = [本人 && `${量(本人)}仍在你名下${我的.段}`, 同事 && `${量(同事)}没有放进公海，仍由其他同事负责`, 余 && `${量(余)}已在公海或已不在`].filter(Boolean).join("；");
    await notify([申请人], {
      kind: "放回审批", title: `你的 ${他的.length} 条退回公海申请没有批准`, body: `${批人} 驳回了：${理由}。${话}。`,
      link: 我的.link, key: `release-cap-done:${他的[0].id}`,
    });
  }
  const 代退 = new Map<string, 申请目标[]>();
  for (const r of 行们) {
    const 原 = 提交时负责人(r.opts);
    if (原 && 原 !== r.userId && 主.get(`${r.kind}:${r.targetId}`) === 原) 代退.set(`${原}|${r.userId}`, [...(代退.get(`${原}|${r.userId}`) ?? []), r]);
  }
  if (!代退.size) return;
  const 名 = new Map((await 分段查([...按人.keys()], (段) => prisma.user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } }))).map((u) => [u.id, u.name]));
  for (const 他的 of 代退.values()) {
    const 清 = await 线索清单(他的);
    await notify([行主(他的[0])], {
      kind: "放回审批", title: `${名.get(他的[0].userId) ?? "上级"} 替你申请的 ${他的.length} 条退回公海申请未获批准`, body: `${批人} 驳回了：${理由}。线索仍在你名下${清.段}，请继续跟进。`,
      link: 清.link, key: `release-cap-done-owner:${他的[0].id}`,
    });
  }
}

/**
 * 批准了但没放成，告诉申请人（一条申请一条）。发之前重读负责人：还是申请人才写「线索仍在你名下」——
 * 途中转走的、上级代下属退回的都不写；「不在他名下」是对批准人说的，对申请人换个说法（T-0902）
 */
export async function 通知没放成(批人: string, 行们: readonly (申请目标 & { 原因: string })[]): Promise<void> {
  const 主 = await 现在归谁(行们);
  for (const r of 行们) {
    const 原因 = [客户不在名下说明, 离开名下说明, 离开原主说明].includes(r.原因) ? `${r.kind === "customer" ? "这位客户" : "这个项目"}已经换了负责人或已在公海，没有退回` : r.原因;
    const 仍归 = 主.get(`${r.kind}:${r.targetId}`) === r.userId;
    const 清 = 仍归 ? await 线索清单([r]) : { 段: "", link: null };
    await notify([r.userId], {
      kind: "放回审批", title: "你的一条退回公海没有退成",
      body: `${批人} 批准了，但没能退回：${原因}。${仍归 ? `线索仍在你名下${清.段}。` : ""}`,
      link: 清.link, key: `release-cap-done:${r.id}`,
    });
  }
}

/** 系统管理员放回公海不受限但留痕（E-615）：每次放回写一条操作日志（谁、哪天、几条，批量一条带条数和 ids），日志里动作叫「管理员放回公海」 */
export async function 记管理员放回(me: 谁 & { name?: string }, org: 组织 | null, kind: "customer" | "project", ids: string[]): Promise<void> {
  if (!有规矩("公海") || !org || !ids.length || !是系统管理员(me, org)) return;
  const { recordAudit } = await import("@/lib/audit");
  await recordAudit({
    user: me as Parameters<typeof recordAudit>[0]["user"], action: "admin-release", entity: kind === "customer" ? "Customer" : "Project",
    entityId: ids.length === 1 ? ids[0] : null, targets: { ids },
    summary: `系统管理员退回公海 ${ids.length} 条${kind === "customer" ? "客户" : "项目"}（${beijingDay(new Date())}）`,
    detail: { 条数: ids.length, ids, 日: beijingDay(new Date()) },
  });
}

type 项目库 = Pick<Prisma.TransactionClient, "entReleaseCap" | "project">;
type 客户项目库 = Pick<Prisma.TransactionClient, "entReleaseCap" | "project" | "customer">;

async function 在看全部<T>(fn: () => Promise<T>): Promise<T> {
  const { 看全部 } = await import("@/lib/team-scope");
  return 看全部(fn);
}

/**
 * （下面说的「申请人名下」：上级代退的按提交时的负责人算，见 行主，T-0945）
 * 挂着待审批的项目 id（E-615）：申请人名下待审批的项目本身（项目负责人 = 申请人）+ 待审批客户（客户负责人 = 申请人）名下、
 * 申请人负责的还没进公海的项目。目标已不在申请人名下的不算（转走了、进公海了，见 清理离开名下的待审批）。
 * 这些线索「退出超时计时、不计持有」：超时扫描（reply-overdue 链上的）、持有数（project/db 持有数）都排除它们；
 * 批准进公海、驳回（从驳回时刻起重新计时，见 重计时刻们）、作废后恢复。userId 给了只看他名下的
 */
export async function 待审批的项目ids(db: 客户项目库 | 项目库, userId?: string): Promise<string[]> {
  const 行 = (await db.entReleaseCap.findMany({ where: { status: "待审批" }, select: { userId: true, kind: true, targetId: true, opts: true } })).filter((r) => !userId || 行主(r) === userId);
  if (!行.length) return [];
  return 在看全部(async () => {
    const 出 = new Set<string>();
    const 项目行 = 行.filter((r) => r.kind === "project");
    if (项目行.length) {
      const 负责 = new Map((await db.project.findMany({ where: { id: { in: 项目行.map((r) => r.targetId) }, ...项目不在公海 }, select: { id: true, ownerId: true } })).map((p) => [p.id, p.ownerId]));
      for (const r of 项目行) if (负责.get(r.targetId) === 行主(r)) 出.add(r.targetId);
    }
    const 客户行 = 行.filter((r) => r.kind === "customer");
    if (客户行.length) {
      const 归 = new Map((await (db as 客户项目库).customer.findMany({ where: { id: { in: 客户行.map((r) => r.targetId) } }, select: { id: true, salesOwnerId: true } })).map((c) => [c.id, c.salesOwnerId]));
      const 有效 = 客户行.filter((r) => 归.get(r.targetId) === 行主(r));
      if (有效.length) {
        const 人 = new Map<string, Set<string>>();
        for (const r of 有效) 人.set(r.targetId, (人.get(r.targetId) ?? new Set()).add(行主(r)));
        for (const p of await db.project.findMany({ where: { customerId: { in: [...人.keys()] }, ...项目不在公海 }, select: { id: true, customerId: true, ownerId: true } })) if (人.get(p.customerId)?.has(p.ownerId)) 出.add(p.id);
      }
    }
    return [...出];
  });
}

/** 挂着待审批放回的客户 id（客户级三态「待回收」钟排除：待审批期间不提醒、不被系统收回）：待审批的客户本身 + 申请人名下有待审批项目的客户 */
export async function 待审批的客户ids(db: 客户项目库 | Pick<Prisma.TransactionClient, "entReleaseCap">): Promise<Set<string>> {
  const 行 = await db.entReleaseCap.findMany({ where: { status: "待审批" }, select: { userId: true, kind: true, targetId: true, opts: true } });
  const 出 = new Set<string>();
  const 客户行 = 行.filter((r) => r.kind === "customer");
  if (客户行.length && "customer" in db) {
    const 归 = new Map((await 在看全部(() => (db as 客户项目库).customer.findMany({ where: { id: { in: 客户行.map((r) => r.targetId) } }, select: { id: true, salesOwnerId: true } }))).map((c) => [c.id, c.salesOwnerId]));
    for (const r of 客户行) if (归.get(r.targetId) === 行主(r)) 出.add(r.targetId);
  } else for (const r of 客户行) 出.add(r.targetId);
  const 项目行 = 行.filter((r) => r.kind === "project");
  if (项目行.length && "project" in db) {
    const 申请 = new Map(项目行.map((r) => [r.targetId, 行主(r)]));
    for (const p of await 在看全部(() => (db as 项目库).project.findMany({ where: { id: { in: [...申请.keys()] }, ...项目不在公海 }, select: { id: true, customerId: true, ownerId: true } }))) {
      if (申请.get(p.id) === p.ownerId) 出.add(p.customerId);
    }
  }
  return 出;
}

/**
 * 这些项目各自的「重新计时」时刻（E-615）：被驳回 / 作废（放回没成，线索留在申请人名下）那一刻 = EntReleaseCap 已驳回 / 已作废行的 decidedAt，
 * 项目行直接对上、客户行展开到该客户名下的项目；取最晚。超时扫描在 算链基 里和原基准取晚的（不动 replyStartAt / replyEndAt），
 * 所以驳回之前待审批的那段时间不补算。撤销放回、目标离开申请人名下的作废不算
 */
export async function 重计时刻们(db: 项目库, 项目们: readonly { id: string; customerId: string; ownerId: string }[]): Promise<Map<string, Date>> {
  const 出 = new Map<string, Date>();
  if (!项目们.length) return 出;
  const 取晚 = (id: string, t: Date | null) => { if (t && (!出.get(id) || 出.get(id)!.getTime() < t.getTime())) 出.set(id, t); };
  const 条件: Prisma.EntReleaseCapWhereInput = { decidedAt: { not: null }, OR: [{ status: "已驳回" }, { status: "已作废", OR: [{ note: null }, { note: { notIn: 不重计的说明 } }] }] };
  const 客户of = new Map<string, { id: string; ownerId: string }[]>();
  for (const p of 项目们) 客户of.set(p.customerId, [...(客户of.get(p.customerId) ?? []), { id: p.id, ownerId: p.ownerId }]);
  const 负责of = new Map(项目们.map((p) => [p.id, p.ownerId]));
  for (let i = 0; i < 项目们.length; i += 400) {
    const 段 = 项目们.slice(i, i + 400);
    const 行们 = await db.entReleaseCap.findMany({
      where: { AND: [条件, { OR: [{ kind: "project", targetId: { in: 段.map((p) => p.id) } }, { kind: "customer", targetId: { in: [...new Set(段.map((p) => p.customerId))] } }] }] },
      select: { kind: true, targetId: true, decidedAt: true, userId: true, opts: true },
    });
    for (const r of 行们) {
      // 只算申请人自己名下的线索：同客户下别人负责的不跟着重计
      if (r.kind === "project") { if (负责of.get(r.targetId) === 行主(r)) 取晚(r.targetId, r.decidedAt); }
      else for (const p of 客户of.get(r.targetId) ?? []) if (p.ownerId === 行主(r)) 取晚(p.id, r.decidedAt);
    }
  }
  return 出;
}

/** 近 N 天里有过重新计时的项目 id（超时扫描挑候选用：停了的链 / 没链的也得捞进来，不受起链窗口限制） */
export async function 近期重计的项目ids(db: 项目库, 从: Date): Promise<string[]> {
  const 行们 = await db.entReleaseCap.findMany({
    where: { decidedAt: { gte: 从 }, OR: [{ status: "已驳回" }, { status: "已作废", OR: [{ note: null }, { note: { notIn: 不重计的说明 } }] }] },
    select: { kind: true, targetId: true, userId: true, opts: true },
  });
  if (!行们.length) return [];
  return 在看全部(async () => {
    const 出 = new Set<string>();
    const 项目行 = 行们.filter((r) => r.kind === "project");
    if (项目行.length) {
      const 负责 = new Map((await db.project.findMany({ where: { id: { in: 项目行.map((r) => r.targetId) } }, select: { id: true, ownerId: true } })).map((p) => [p.id, p.ownerId]));
      for (const r of 项目行) if (负责.get(r.targetId) === 行主(r)) 出.add(r.targetId);
    }
    const 客户行 = 行们.filter((r) => r.kind === "customer");
    if (客户行.length) {
      const 人 = new Map<string, Set<string>>();
      for (const r of 客户行) 人.set(r.targetId, (人.get(r.targetId) ?? new Set()).add(行主(r)));
      for (const p of await db.project.findMany({ where: { customerId: { in: [...人.keys()] }, ...项目不在公海 }, select: { id: true, customerId: true, ownerId: true } })) if (人.get(p.customerId)?.has(p.ownerId)) 出.add(p.id);
    }
    return [...出];
  });
}

/**
 * 驳回（或作废）后三态钟从驳回那一刻重起：把驳回当一次「动静」，同三态记推进的办法——钟上的推进底日（progressDay，只往后挪）写成驳回那天，
 * 三态算最近推进日时取它，钟就从那天归零。项目超时的重新计时不在这里写，见 重计时刻们（不碰 replyStartAt / replyEndAt）。
 * 行里带 decidedAt 的按它算，没带按 现在；三态没开 = 什么都不做
 */
export async function 驳回后重新计时(行们: { kind: string; targetId: string; decidedAt?: Date | null }[], 现在: Date = new Date()): Promise<void> {
  if (!有规矩("公海") || !行们.length) return;
  const { 三态开着 } = await import("./tri-state-db");
  if (!(await 三态开着())) return;
  await 在看全部(async () => {
    const 日of = new Map<string, string>();
    const 记 = (cid: string, t: Date) => { const d = beijingDay(t); if (!日of.get(cid) || 日of.get(cid)! < d) 日of.set(cid, d); };
    const 项目ids = 行们.filter((r) => r.kind === "project").map((r) => r.targetId);
    const 项目客户 = new Map<string, string>();
    if (项目ids.length) for (const p of await prisma.project.findMany({ where: { id: { in: 项目ids } }, select: { id: true, customerId: true } })) 项目客户.set(p.id, p.customerId);
    for (const r of 行们) {
      const t = r.decidedAt ?? 现在;
      if (r.kind === "customer") 记(r.targetId, t);
      else if (项目客户.get(r.targetId)) 记(项目客户.get(r.targetId)!, t);
    }
    for (const [customerId, 日] of 日of) {
      const 钟 = await prisma.entCustomerClock.findUnique({ where: { customerId }, select: { progressDay: true } });
      if (钟) {
        if (!钟.progressDay || 钟.progressDay < 日) await prisma.entCustomerClock.update({ where: { customerId }, data: { progressDay: 日 } });
      } else if (await prisma.customer.count({ where: { id: customerId, pool: { is: null }, poolInvalidAt: null } })) {
        // 还没建过钟：建一个从驳回那天起的活跃钟，夜扫接着按事实算（状态不对的那遍自己换）
        await prisma.entCustomerClock.create({ data: { customerId, state: "活跃", enteredDay: 日, progressDay: 日 } });
      }
    }
  });
}

/**
 * 待审批的行里，目标已离开申请人名下（项目转走 / 进公海 / 有了结局，客户转走 / 进公海）的，自动作废（E-615）：
 * 不让审批人对着一条已经不在他名下的线索点批准。作废说明记「已不在申请人名下」，不触发重新计时（新负责人按自己的分配基准算）。返回作废了几条。
 * 上级代下属退的比提交时的负责人，作废说明记「已不在原负责人名下」；旧行没存提交时负责人的：申请人不是现负责人时，
 * 他此刻还能放回这条（现负责人的上级等，同放回那一处权限）才留着（T-0945）
 */
export async function 清理离开名下的待审批(现在: Date = new Date()): Promise<number> {
  if (!有规矩("公海")) return 0;
  const 行们 = await prisma.entReleaseCap.findMany({ where: { status: "待审批" }, select: { id: true, userId: true, kind: true, targetId: true, opts: true } });
  if (!行们.length) return 0;
  const org = 行们.some((r) => !提交时负责人(r.opts)) ? await 权限组织() : null;
  const 还归 = (r: (typeof 行们)[number], 现: string | null, 能: (me: 谁) => boolean) => {
    const 原 = 提交时负责人(r.opts);
    return 原 ? 现 === 原 : 现 === r.userId || (!!现 && !!org?.成员.has(r.userId) && 能({ id: r.userId }));
  };
  const 走了 = await 在看全部(async () => {
    const 出: string[] = [];
    const 项目行 = 行们.filter((r) => r.kind === "project");
    if (项目行.length) {
      const 在 = new Map((await prisma.project.findMany({ where: { id: { in: 项目行.map((r) => r.targetId) } }, select: { id: true, ownerId: true, pooledAt: true, result: true } })).map((p) => [p.id, p]));
      for (const r of 项目行) { const p = 在.get(r.targetId); if (!p || p.pooledAt || p.result || !还归(r, p.ownerId, (me) => 能放回公海(me, p, org))) 出.push(r.id); }
    }
    const 客户行 = 行们.filter((r) => r.kind === "customer");
    if (客户行.length) {
      const 在 = new Map((await prisma.customer.findMany({ where: { id: { in: 客户行.map((r) => r.targetId) } }, select: { id: true, salesOwnerId: true, pool: { select: { customerId: true } } } })).map((c) => [c.id, c]));
      for (const r of 客户行) { const c = 在.get(r.targetId); if (!c || c.pool || !还归(r, c.salesOwnerId, (me) => 能放回客户公海(me, { salesOwnerId: c.salesOwnerId, 在公海: false }, org))) 出.push(r.id); }
    }
    return 出;
  });
  if (!走了.length) return 0;
  const 代退 = new Set(行们.filter((r) => 行主(r) !== r.userId).map((r) => r.id));
  let n = 0;
  for (const [ids, note] of [[走了.filter((id) => !代退.has(id)), 离开名下说明], [走了.filter((id) => 代退.has(id)), 离开原主说明]] as const) {
    if (ids.length) n += (await prisma.entReleaseCap.updateMany({ where: { id: { in: ids }, status: "待审批" }, data: { status: "已作废", note, decidedAt: 现在 } })).count;
    await 放回办结(ids);
  }
  return n;
}

/**
 * 谁能看退回记录、看谁的：系统管理员看全部（"全部"）；条线总管理只看本线的人（条线范围of 的 人们）；其他角色 null（不显示入口、页面不查）
 */
export function 退回记录范围(me: 谁, org: 组织 | null): "全部" | string[] | null {
  if (!org) return null;
  if (是系统管理员(me, org)) return "全部";
  const 线 = 条线范围of(org, me.id);
  return 线 ? [...线.人们] : null;
}

/** 退回记录（E-990，只读）：近 N 个北京自然日（含今天，正好 N 天）每人每天放回了几条（已放回 + 已批准 + 待审批，不含已作废 / 已驳回），按日倒序、条数倒序。只看人们 给了就只算这些人 */
export async function 退回记录(天数 = 30, 现在: Date = new Date(), 只看人们?: string[]): Promise<{ day: string; userId: string; 姓名: string; 条数: number; 客户: number; 项目: number }[]> {
  const 起 = beijingDay(new Date(现在.getTime() - (天数 - 1) * 86400000));
  const 条件 = { day: { gte: 起 }, status: { in: ["已放回", "待审批", "已批准", 三选一放回状态] } };
  const 取 = { userId: true, day: true, kind: true } as const;
  const 行们 = 只看人们 ? await 分段查(只看人们, (段) => prisma.entReleaseCap.findMany({ where: { ...条件, userId: { in: 段 } }, select: 取 })) : await prisma.entReleaseCap.findMany({ where: 条件, select: 取 });
  if (!行们.length) return [];
  const 人 = new Map((await 分段查([...new Set(行们.map((r) => r.userId))], (段) => prisma.user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } }))).map((u) => [u.id, u.name]));
  const 合 = new Map<string, { day: string; userId: string; 姓名: string; 条数: number; 客户: number; 项目: number }>();
  for (const r of 行们) {
    const k = `${r.day}|${r.userId}`;
    const x = 合.get(k) ?? { day: r.day, userId: r.userId, 姓名: 人.get(r.userId) ?? "", 条数: 0, 客户: 0, 项目: 0 };
    x.条数++;
    if (r.kind === "customer") x.客户++; else x.项目++;
    合.set(k, x);
  }
  return [...合.values()].sort((a, b) => (a.day === b.day ? b.条数 - a.条数 : a.day < b.day ? 1 : -1));
}
