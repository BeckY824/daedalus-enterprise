/**
 * 离职交接「平均移交」的发起（E-805）。从 offboard-handover.ts 挪出（T-1752，那边到行数上限）。
 * 分法的纯函数在 handover-average.ts（浏览器预览也用它，这里要读库所以分开放）
 */
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 查完再写 } from "@/lib/check-then-write";
import { getBusiness } from "@/lib/business";
import type { Prisma } from "@/generated/prisma";
import { 撞了, type 待确认行 } from "@/lib/enterprise/handover-clash";
import { 待确认, 离职范围of, 是分线行, 离职盖住的客户 } from "@/lib/enterprise/handover-db";
import { 离职前了结旧转让, 旧转让作废通知, type 了结掉的 } from "@/lib/enterprise/offboard-void";
import { 权限组织 } from "@/lib/enterprise/org";
import type { 组织 } from "@/lib/enterprise/org-core";
import { 请上级转话 } from "@/lib/enterprise/cross-line-transfer";
import { 交接跨线问题 } from "@/lib/enterprise/owner-same-line";
import type { 谁 } from "@/lib/enterprise/permissions";
import { 客户冷却问题, 客户冷却表, 读冷却设置 } from "@/lib/enterprise/return-cooldown-db";
import { 平均分配带冷却 } from "@/lib/enterprise/handover-average";
import { 留别线数 } from "@/lib/enterprise/handover-stay-count";
import { 确认过的项目, 发起带确认, 记确认, 平均核线 } from "@/lib/enterprise/handover-line-confirm";
import type { 线确认 } from "@/lib/enterprise/cross-line-confirm";
import { 筛中 } from "@/lib/enterprise/handover-filter";
import { 筛了 as 筛选了, 线合, 客户交接行, 交接两线问题, type 线筛选 } from "@/lib/enterprise/handover-line-filter";

/** 离职的人自己的业务线：停用的人不在 权限组织 的成员里，单查成员表 */
export const 离职人线of = async (userId: string) => (await prisma.entMember.findUnique({ where: { userId }, select: { line: true } }))?.line;

export async function 名下客户ids(fromId: string): Promise<string[]> {
  return (await prisma.customer.findMany({ where: { salesOwnerId: fromId, pool: { is: null } }, select: { id: true } })).map((c) => c.id);
}

export type 平均结果 = { ok: true; 发起: { 交接: string; 接手人: string; 客户: string[] }[]; 排除: number; /** 谁都接不了（每位接手人对它都在冷却）、没发起的客户：提示「这几位需单独交接」 */ 单列: string[]; /** 别线项目不随客户交、留在原负责人名下的个数（1212A-70f） */ 留别线?: number } | { ok: false; error: string };

export type 分法 = { 接手人: string; 客户: string[] }[];
export const 出分法 = (分: ReadonlyMap<string, readonly string[]>): 分法 => [...分].filter(([, ids]) => ids.length).map(([接手人, ids]) => ({ 接手人, 客户: [...ids] }));
/** 比对用：不看先后；形状不对 = null */
const 分法键 = (x: unknown): string | null =>
  Array.isArray(x) && x.every((g) => typeof g?.接手人 === "string" && Array.isArray(g.客户))
    ? JSON.stringify((x as 分法).map((g) => [g.接手人, [...g.客户].sort()]).sort())
    : null;

/** 照此刻怎么分：在等确认的、单独指定的、筛掉的不算，带冷却平均分。发起（事务里）和预看同一个 */
export async function 照此刻怎么分(
  db: Prisma.TransactionClient,
  x: { fromId: string; 接手们: readonly string[]; 排除: readonly string[]; 筛?: 线筛选 | null; org: 组织 | null; 离职线: string | null | undefined; 冷表: ReadonlyMap<string, ReadonlySet<string>> },
) {
  const { fromId, 接手们, 筛, org, 离职线, 冷表 } = x;
  const 不带 = new Set(x.排除);
  const 行们: 待确认行[] = await db.entHandover.findMany({ where: { kind: "离职", fromUserId: fromId, status: 待确认 }, select: { id: true, way: true, toUserId: true, customerIds: true, projectIds: true, counts: true } });
  const 整包 = 行们.find((h) => 离职范围of(h.way) === "全部" && !是分线行(h.way));
  if (整包) return { ok: false as const, error: "TA 名下的已经全部交给别人、在等确认：先撤回这笔，或等对方确认" };
  const 盖 = 行们.map((h) => 离职盖住的客户(h)).filter((x): x is Set<string> => !!x);
  const 他的 = await db.customer.findMany({ where: { salesOwnerId: fromId, pool: { is: null } }, select: { id: true, bizLine: true, salesOwnerId: true, ownerLogs: { where: { kind: "pool-release" }, select: { fromOwnerId: true } }, addrCountry: true, addrProvince: true, addrCity: true, addrDistrict: true, extra: { select: { level: true } } }, orderBy: [{ name: "asc" }, { id: "asc" }] });
  // E-805 第二阶段：筛了只在筛出的里面分（名单在这里按条件重算，前端传来的客户 id 一概不认）
  const 在内 = 他的.filter((c) => 筛中({ 国家: c.addrCountry, 省: c.addrProvince, 市: c.addrCity, 区: c.addrDistrict, 级别: c.extra?.level }, 筛) && 线合(客户交接行(c), 筛, org, 离职线));
  const 要 = 在内.filter((c) => !不带.has(c.id) && !盖.some((s) => s.has(c.id)));
  if (!要.length) return { ok: false as const, error: 筛选了(筛) ? "筛出的客户里没有可以交的（筛选后没有客户，或都已单独指定、在等确认）" : "没有可以平均移交的客户（都已单独指定或在等确认）" };
  const { 分, 单列 } = 平均分配带冷却(要.map((c) => ({ id: c.id, 级别: c.extra?.level })), 接手们, 冷表);
  return { ok: true as const, 他的, 要, 分, 单列 };
}

/**
 * 平均移交（发起，E-805）：把他名下的客户按 平均分配 分给每位接手人，一人一笔「客户」交接（和单条交客户同一种，接手人各自点确认才生效）。
 * 整批在一个事务里：撞了就整批一笔都不发。客户清单在事务里自己查，不信前端传的：
 *   已经被别的待确认交接盖住的客户、前端说「已单独指定」的客户（排除）都不参与；已有「全部交给」在等 = 整批不发。
 *   不动线索、渠道、挂在别人客户上的项目和待办（只有没筛的「全部交给」才带）。筛 = 国家 / 省 / 市 / 区 / 级别条件，只在筛出的里面分。接手人是否能接由调用方先用 交接挡 逐个核
 */
export async function 发起平均交给(me: 谁, fromId: string, 接手们: readonly string[], 排除: readonly string[] = [], 筛?: 线筛选 | null, 现在: Date = new Date(), 批?: { 确认?: readonly 线确认[]; 带项目: boolean }, 平均?: { 确认?: readonly 线确认[]; 分法?: unknown }): Promise<平均结果> {
  const org = await 权限组织(); // 组织在事务外读好传进去：事务里读会占着唯一连接（1212A-70f）
  // E-926：冷却表和设置事务前读好（事务里读会占着唯一连接）；名单以事务里重查为准，事务前读到之后才进名下的客户没有冷却表项（= 不冷却），分完还会按每人实际拿到的那批再核一遍
  const 设置 = await 读冷却设置();
  const 冷表 = await 客户冷却表(await 名下客户ids(fromId), 现在, prisma, 设置, true);
  const 离职线 = await 离职人线of(fromId);
  const 带项目 = !批 && (await getBusiness()).projectMode === true;
  let 旧: 了结掉的[] = [];
  const 结 = await 看全部(() => 查完再写(async (tx) => {
    const 现分 = await 照此刻怎么分(tx, { fromId, 接手们, 排除, 筛, org, 离职线, 冷表 });
    if (!现分.ok) return 现分;
    const { 他的, 要, 分, 单列 } = 现分;
    // 1212A-70d：只按这次实际交的这批判线：两条线都有 = 不发，说清各几位、请按业务线分两次交
    // T-1752：带了确认的整批（只来自「全部交给」，一位接手人）按确认核，不再走下面两道旧守卫
    const 核 = 批 ? await 发起带确认(tx, org, me.id, fromId, 接手们[0], 要.map((c) => c.id), 批) : null;
    if (核?.拒 != null) return { ok: false as const, error: 核.拒 };
    const 两线 = !批 || 核 ? null : 交接两线问题(要.map(客户交接行), 离职线, org);
    if (两线) return { ok: false as const, error: 两线 };
    if (单列.length === 要.length) return { ok: false as const, error: `这 ${单列.length} 位客户谁都接不了（接手人都在冷却期内），需单独交接` };
    // T-1752：平均那条带了看到的分法就核对；几位接手人带确认必须带分法，免得照旧名单勾的线落到别人头上
    if (!批 && (平均?.分法 != null || (平均?.确认?.length && 接手们.length > 1)) && 分法键(平均?.分法) !== 分法键(出分法(分))) return { ok: false as const, error: "名单刚变过，请重新看一下" };
    // 先把每位接手人实际拿到的那批都核完，再一笔一笔建：中途返回 { ok: false } 不会回滚已建的行，先建后核会留下半批（1212A-70f 修）
    for (const [to, ids] of 分) {
      if (!ids.length) continue;
      // 分完核每人实际拿到的那批（和分的时候同一份冷却表，兜底：不该有被挡的；挡了 = 事务前读的冷却表之后名单变过，整批不发，让人刷新重来）
      const 冷却满 = await 客户冷却问题(ids, to, me.id, 现在, true, tx, 设置);
      if (冷却满) return { ok: false as const, error: "名单刚变过，请刷新重试" };
      const 跨线 = !批 || 核 ? null : await 交接跨线问题(to, { 客户: ids }, tx, org);
      if (跨线) return { ok: false as const, error: 跨线 };
    }
    const 均 = 批 ? null : await 平均核线(tx, org, me.id, fromId, 分, 带项目, 平均?.确认, 离职线, new Map(要.map((c) => [c.id, 客户交接行(c)])));
    if (均 && 均.拒 !== null) return { ok: false as const, error: 均.拒 };
    旧 = await 离职前了结旧转让(tx, [...分.values()].flat(), me.id);
    const 发起: { 交接: string; 接手人: string; 客户: string[] }[] = [];
    for (const [to, ids] of 分) {
      if (!ids.length) continue;
      const h = await tx.entHandover.create({ data: { kind: "离职", way: "客户", fromUserId: fromId, toUserId: to, byUserId: me.id, customerIds: JSON.stringify(ids), counts: JSON.stringify({ 客户: ids.length }), ...记确认(均 ? { 拒: null, 确认: 均.各!.get(to) ?? [] } : 核) } });
      发起.push({ 交接: h.id, 接手人: to, 客户: ids });
    }
    return { ok: true as const, 发起, 排除: 他的.length - 要.length, 单列 };
  }, { timeout: 30_000 }));
  if (!结.ok) return 结;
  await 旧转让作废通知(旧, fromId, me.id);
  let 留 = 0;
  for (const x of 结.发起) 留 += await 留别线数(x.客户, fromId, x.接手人, prisma, 确认过的项目(批?.确认 ?? 平均?.确认));
  return 留 ? { ...结, 留别线: 留 } : 结;
}

/** 发起前看一眼：照此刻怎么分、哪几处要确认、能不能发起。只读；能不能办交接由调用方先挡 */
export async function 平均预看(me: 谁, fromId: string, 接手们: readonly string[], 排除: readonly string[], 筛?: 线筛选 | null, 现在: Date = new Date()) {
  const org = await 权限组织();
  const 冷表 = await 客户冷却表(await 名下客户ids(fromId), 现在, prisma, await 读冷却设置(), true);
  const 离职线 = await 离职人线of(fromId);
  const 带项目 = (await getBusiness()).projectMode === true;
  return 看全部(async () => {
    const 现分 = await 照此刻怎么分(prisma, { fromId, 接手们, 排除, 筛, org, 离职线, 冷表 });
    if (!现分.ok) return { 位们: [], 能发起: false, 拒: 现分.error, 分法: [] as 分法, 单列: [] as string[] };
    const { 要, 分, 单列 } = 现分;
    const 均 = await 平均核线(prisma, org, me.id, fromId, 分, 带项目, null, 离职线, new Map(要.map((c) => [c.id, 客户交接行(c)])));
    const 位们 = 均?.位们 ?? [];
    // 「还差几处要选」是要界面去选，不算拒
    const 拒 = 单列.length === 要.length ? `这 ${单列.length} 位客户谁都接不了（接手人都在冷却期内），需单独交接`
      : 均?.拒 === 请上级转话 || (均?.拒 && !位们.length) ? 均.拒 : 位们.find((x) => x.拒话)?.拒话 ?? null;
    return { 位们, 能发起: 拒 === null, 拒, 分法: 出分法(分), 单列 };
  });
}
