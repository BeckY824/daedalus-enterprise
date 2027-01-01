/**
 * 客户三态 · 列表和看板上的标（P-界面-19 ①②，构想页 C2 / C5）：只读，不算三态、不写钟。
 *
 * 标看的是夜扫写在钟上的状态（EntCustomerClock，tri-state-db.ts 写钟）：沉睡 / 待回收 / 待回收且被挡（对用户叫「暂缓回收中」）。
 * 负责人是市场成员（市场角色、又不兼销售，同 tri-state-db.ts 收三态客户）的一律写「不计时」，不看钟（换到市场成员名下后钟停在原状态，夜扫不再写）。
 * 待回收的「N 天后进公海」= 到最早进公海日还差几天：读钟上存的最早进公海日（poolDueDay，写钟时按完整事实算好的，同客户详情状态条，
 * 含暂缓解除后那 10 天、推后当天重起一轮）。只在夜扫记号里那份规则和现在生效的一样时才读（管理员白天改了天数，详情马上按新规则算，
 * 钟上存的还是夜扫按旧规则算的，到次日 00:05 才对上）；记号走设置缓存，不多一条查询。钟上这列空（老钟、还没重扫）或规则改过，退回旧算法：同服务端 算三态() 的排期（待回收最早进公海日），
 * 节点 = 钟上的进入日（已含继续持有顺延）+ 这位客户适用那套的进公海天数（M-公海-25 选套），再按钟上本轮提醒了几次、最近哪天提醒往后排（3 次提醒没发够不进）。
 *
 * 一页客户一次查：钟一句；内贸、外贸两套的进公海天数不一样、这一页又有钟上没存最早进公海日的待回收才再取一句这些客户的项目选套。
 * 三态关着时调用方根本不调（不多一条查询）
 */
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { 有规矩 } from "@/lib/house-rules";
import { getBusiness } from "@/lib/business";
import { 生效组织规则 } from "@/lib/project-core/org-rules-store";
import type { 三态规则 } from "@/lib/project-core/org-rules";
import { 选套, 加天, 差天, 待回收最早进公海日, 沉睡最早进公海日, 项目挡着, 节点天们, 三态扫过键, 扫过的是这份规则, type 三态项目 } from "@/lib/biz-core/tri-state";
import { getSetting } from "@/lib/settings";
import { 项目业务线 } from "@/lib/biz-core/assign-line";
import { 是市场角色, 是销售角色 } from "@/lib/biz-core/permissions";
import { 读组织, type 组织 } from "@/lib/biz-core/org";
import { 看全部 } from "@/lib/team-scope";
import { beijingDay } from "@/lib/business-clock";
import { 分段查 } from "@/lib/sql-chunk";
import { 是三态筛选值, type 三态标 } from "@/lib/biz-core/tri-state-label";
import { 读驻场暂缓, 现在暂缓中们, 客户在暂缓 } from "./tri-state-onsite";

/** 三态在不在跑（同 tri-state-db.ts 三态开着；这里不引那份，免得列表页带上夜扫那一串） */
export async function 三态界面开着(): Promise<boolean> {
  if (!有规矩("权限")) return false;
  if ((await getBusiness()).projectMode !== true) return false;
  return (await 生效组织规则()).三态.开;
}

/** 市场成员（不计三态）：在职、有市场角色、没有销售角色 */
export const 市场成员们 = (org: 组织): string[] => [...org.成员.keys()].filter((id) => 是市场角色(org, id) && !是销售角色(org, id));

/**
 * 这些客户的标（客户 id → 标；活跃的、在公海的不给）。行 = 这一页的客户（id、负责人、在不在公海），一页最多 100 位。
 * 负责人不知道（看板卡片是项目行，不带客户负责人）的照样排掉市场成员名下的：在取钟那一句里按客户负责人筛，不另查，只是不标「不计时」。
 * 包 看全部：这一页的客户已经是看得到的，选套要按全部项目算（同夜扫），不按我能看的
 */
export async function 三态标们(
  行: readonly { id: string; salesOwnerId?: string; 在公海: boolean }[],
  规则: 三态规则,
  今天: string = beijingDay(new Date()),
): Promise<Record<string, 三态标>> {
  const 出: Record<string, 三态标> = {};
  const 要 = 行.filter((r) => !r.在公海);
  if (!要.length) return 出;
  const org = await 读组织();
  const 市场 = new Set(市场成员们(org));
  const 是市场的 = (r: { salesOwnerId?: string }) => r.salesOwnerId !== undefined && 市场.has(r.salesOwnerId);
  // 驻场暂缓（E-671）：今天在暂缓中的那一位名下的客户一律标「驻场暂缓」，不看钟（钟停在原状态，撤销后重算才回来）
  const 暂缓存 = await 读驻场暂缓();
  const 暂缓们 = 现在暂缓中们(暂缓存, 今天);
  const 暂缓人们 = 暂缓们.map((c) => c.userId);
  // 不受影响名单按人拼（T-0212 ②）：每个人只管自己名下的免名单，不合并成一张大名单（客户转给别的暂缓人后不串）
  const 暂缓免们 = 暂缓们.filter((c) => (c.免已定 === false ? [] : c.不受影响ids ?? []).length > 0);
  // 无效客户不是「在计时的」，不标暂缓（同筛选条件）
  const 无效们 = 暂缓人们.length ? new Set((await prisma.customer.findMany({ where: { id: { in: 要.map((r) => r.id) }, poolInvalidAt: { not: null } }, select: { id: true } })).map((x) => x.id)) : new Set<string>();
  const 是暂缓的 = (r: { id: string; salesOwnerId?: string }) => !无效们.has(r.id) && 客户在暂缓(暂缓存, 今天, r.salesOwnerId, r.id);
  const 计时的 = 要.filter((r) => !是市场的(r) && !是暂缓的(r));
  for (const r of 要) if (是市场的(r)) 出[r.id] = { 态: "不计时" };
  for (const r of 要) if (!是市场的(r) && 是暂缓的(r)) 出[r.id] = { 态: "驻场暂缓" };
  if (!计时的.length) return 出;
  const 钟们 = await 看全部(() => prisma.entCustomerClock.findMany({
    where: { customerId: { in: 计时的.map((r) => r.id) }, state: { in: ["沉睡", "待回收"] }, ...(市场.size || 暂缓人们.length ? { customer: { OR: [{ salesOwnerId: { notIn: [...市场, ...暂缓人们] } }, ...暂缓免们.filter((c) => !市场.has(c.userId)).map((c) => ({ id: { in: c.不受影响ids ?? [] }, salesOwnerId: c.userId }))] } } : {}) },
    select: { customerId: true, state: true, enteredDay: true, blocked: true, dealDay: true, noticeCount: true, lastNoticeDay: true, poolDueDay: true },
  }));
  // 钟上存了最早进公海日、又是按现在这份规则存的直接读；没存的（老钟）、规则白天改过的才按提醒次数排、才要选套
  const 存的算数 = 扫过的是这份规则(await getSetting<string>(三态扫过键), 规则);
  const 读存的 = (k: { poolDueDay: string | null }): k is { poolDueDay: string } => 存的算数 && !!k.poolDueDay;
  const 待回收们 = 钟们.filter((k) => k.state === "待回收" && !k.blocked && !读存的(k));
  // 两套进公海天数一样就不用看这位客户用哪套
  const 要选套 = 规则.内贸.进公海 !== 规则.外贸.进公海 && 待回收们.length > 0;
  const 项目of = new Map<string, 三态项目[]>();
  if (要选套) {
    const 成员线 = new Map([...org.成员].map(([id, m]) => [id, { line: m.line }]));
    const ps = await 看全部(() => 分段查(待回收们.map((k) => k.customerId), (段) => prisma.project.findMany({ where: { customerId: { in: 段 }, pooledAt: null }, select: { customerId: true, ownerId: true, bizLine: true } })));
    // 选套只看业务线，别的格子填个样子
    for (const p of ps) 项目of.set(p.customerId, [...(项目of.get(p.customerId) ?? []), { 阶段: "线索", 业务线: 项目业务线(p, 成员线), 同事负责: false, 最近推进日: 今天, 结束: false }]);
  }
  for (const k of 钟们) {
    if (k.state === "沉睡") { 出[k.customerId] = { 态: "沉睡" }; continue; }
    if (k.blocked) { 出[k.customerId] = { 态: "暂缓回收中" }; continue; }
    if (读存的(k)) { 出[k.customerId] = { 态: "待回收", 几天后进公海: 差天(今天, k.poolDueDay) }; continue; }
    const 套 = 要选套 ? 规则[选套(项目of.get(k.customerId) ?? [], 规则, k.dealDay ? 规则.成交.活跃段 : null)] : 规则.内贸;
    // 同服务端排期（M-公海-17）：最早进公海 = max(进公海节点, 第 3 次提醒 + 间隔)；提醒没发够，天数到了也还没进
    const 最早 = 待回收最早进公海日({ 待回收: k.enteredDay, 进公海: 加天(k.enteredDay, 套.进公海) }, 套.进公海, 今天, k.noticeCount, k.lastNoticeDay);
    出[k.customerId] = { 态: "待回收", 几天后进公海: 差天(今天, 最早) };
  }
  return 出;
}

/** 沉睡客户的钟能把最早进公海日往前推多少：进入日 + 这个数 = 最早不会早于它（两套取小的那个，库里先用它把候选压小） */
export const 沉睡最少还要天 = (规则: 三态规则): number => Math.min(...(["内贸", "外贸"] as const).map((k) => { const 天 = 节点天们(规则[k], null); return 天.进公海 - 天.沉睡; }));

export type 沉睡进公海 = { 最早进公海日: string; 几天后进公海: number; 被挡: boolean };

/**
 * 沉睡待定的客户按现在的动静最早哪天进公海（1215A-31）：「N 天内回公海」把它们也算进来用。
 * 行 = 已经由 三态标们 判成「沉睡」的客户（市场成员、驻场暂缓、公海的在那一步就排掉了）；钟上存着进入日（已含继续持有顺延），
 * 套 = 同 三态标们 的做法（项目选套，成交客户带活跃段），最早进公海日走 算三态 那套节点 / 提醒排期（沉睡最早进公海日），不另写天数。
 * 被挡 = 名下有同事在推的项目（算三态 的 项目挡着）：到那天进不去，调用方不算它 3 天内。不读钟上的 blocked（沉睡的钟没有这一列的值）
 */
export async function 沉睡进公海们(
  行: readonly { id: string; salesOwnerId?: string }[],
  规则: 三态规则,
  今天: string = beijingDay(new Date()),
): Promise<Record<string, 沉睡进公海>> {
  const 出: Record<string, 沉睡进公海> = {};
  if (!行.length) return 出;
  const 钟们 = await 看全部(() => 分段查(行.map((r) => r.id), (段) => prisma.entCustomerClock.findMany({ where: { customerId: { in: 段 }, state: "沉睡" }, select: { customerId: true, enteredDay: true, dealDay: true } })));
  if (!钟们.length) return 出;
  const org = await 读组织();
  const 成员线 = new Map([...org.成员].map(([id, m]) => [id, { line: m.line }]));
  const ps = await 看全部(() => 分段查(钟们.map((k) => k.customerId), (段) => prisma.project.findMany({ where: { customerId: { in: 段 }, pooledAt: null }, select: { customerId: true, ownerId: true, bizLine: true, result: true } })));
  const 主of = new Map(行.map((r) => [r.id, r.salesOwnerId]));
  const 项目of = new Map<string, 三态项目[]>();
  for (const p of ps) {
    const 同事负责 = !!p.ownerId && p.ownerId !== 主of.get(p.customerId);
    // 选套只看业务线，别的格子填个样子；结束 = 项目有结局（同 tri-state-db.ts 收三态客户）
    const 基 = { 阶段: "线索" as const, 业务线: 项目业务线(p, 成员线), 同事负责, 最近推进日: 今天 };
    项目of.set(p.customerId, [...(项目of.get(p.customerId) ?? []), p.result ? { ...基, 结束: true as const, 结束日: 今天 } : { ...基, 结束: false as const }]);
  }
  for (const k of 钟们) {
    const 项目们 = 项目of.get(k.customerId) ?? [];
    const 套 = 规则[规则.内贸.进公海 !== 规则.外贸.进公海 || 规则.内贸.待回收 !== 规则.外贸.待回收 || 规则.内贸.沉睡 !== 规则.外贸.沉睡 ? 选套(项目们, 规则, k.dealDay ? 规则.成交.活跃段 : null) : "内贸"];
    const 最早 = 沉睡最早进公海日(k.enteredDay, 套, k.dealDay ? 规则.成交.活跃段 : null, 今天);
    出[k.customerId] = { 最早进公海日: 最早, 几天后进公海: 差天(今天, 最早), 被挡: 项目挡着(项目们) };
  }
  return 出;
}

/**
 * 「全部回收状态」筛选（地址栏 triState）：三态关着、值认不出 = null（当没筛）。
 * 沉睡 / 待回收 / 暂缓回收中按钟上的状态，排掉负责人是市场成员的（他们写「不计时」）；不计时 = 负责人是市场成员。
 * 公海那一层由调用方的页签条件管（客户页签本来就不含公海里的）
 */
export async function 三态筛选条件(值: string | undefined, 今天: string = beijingDay(new Date())): Promise<Prisma.CustomerWhereInput | null> {
  if (!是三态筛选值(值) || !(await 三态界面开着())) return null;
  const 市场 = 市场成员们(await 读组织());
  if (值 === "不计时") return { salesOwnerId: { in: 市场 } };
  const 暂缓们 = 现在暂缓中们(await 读驻场暂缓(), 今天);
  const 暂缓人们 = 暂缓们.map((c) => c.userId).filter((id) => !市场.includes(id));
  // 按人拼条件（T-0212 ②）：每位暂缓人只排除自己那份「不受影响」名单；免已定=false（还没定）的按没有算，同 客户在暂缓
  const 免们 = 暂缓们.filter((c) => !市场.includes(c.userId) && (c.免已定 === false ? [] : c.不受影响ids ?? []).length > 0);
  const 免of = (c: (typeof 暂缓们)[number]) => (c.免已定 === false ? [] : c.不受影响ids ?? []);
  if (值 === "驻场暂缓") {
    const 无免人们 = 暂缓人们.filter((id) => !免们.some((c) => c.userId === id));
    const 分 = [...无免人们.map((id) => ({ salesOwnerId: id })), ...免们.map((c) => ({ salesOwnerId: c.userId, id: { notIn: 免of(c) } }))];
    if (!免们.length) return { salesOwnerId: { in: 暂缓人们 }, pool: { is: null }, poolInvalidAt: null };
    return { OR: 分.length ? 分 : [{ salesOwnerId: { in: [] as string[] } }], pool: { is: null }, poolInvalidAt: null };
  }
  const 钟 = 值 === "沉睡" ? { state: "沉睡" } : { state: "待回收", blocked: 值 === "暂缓回收中" };
  // 暂缓人名下开始暂缓时就到期的客户不受影响，仍按钟筛
  return { entClock: { is: 钟 }, OR: [{ salesOwnerId: { notIn: [...市场, ...暂缓人们] } }, ...免们.map((c) => ({ id: { in: 免of(c) }, salesOwnerId: c.userId }))] };
}
