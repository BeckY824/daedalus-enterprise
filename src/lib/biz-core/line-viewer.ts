/**
 * 企业版「按线只读」（11-02）：业务角色 管理员（admin，不兼总管理）又设了业务线 = 只看这条线、一律不能改。
 * 没设业务线的管理员照旧看全部、不能改（权限在 permissions.ts 只读角色）。
 *
 * 看得到（负责人、创建人任一条对上就算）：
 *   - 负责人或创建人是这条线的成员（EntMember.line），不管项目业务线（bizLine）是内贸还是外贸；
 *   - 负责人或创建人是下属（实线整条链 + 虚线下属和他们的实线下属），不按线滤；
 *   - 标签是这条线的（bizLine；没填按负责人的线算，同 项目业务线）；
 *   - 公海（公海不按线分）。
 *
 * 纯函数：不碰 prisma、team-scope。team-scope 是底层，这里只算名单和 where，算好了放进范围里传下去。
 */
import type { 业务线 } from "@/lib/role-policy";
import { 三种业务线 } from "@/lib/biz-core/assign-line";
import { 实线下属, 虚线下属, 全部下级, type 组织 } from "@/lib/project-core/org-core";

export type 按线范围 = {
  本人: string;
  线: 业务线;
  /** 本人 + 下属（含混合链，E-1228）+ 这条线的成员：负责人或创建人是他们就看得到。**只给「看」用**，改 / 转让 / 发主题用下面那份 */
  人们: string[];
  /** 「改」那一侧认的人：本人 + 实线下属 + 原来的虚线下属圈（不含混合链新增的人）+ 这条线的成员；E-1228 只改看，写侧判定不随 人们 放大 */
  写人们: string[];
  /**
   * 「转让」那一侧认的人（E-1226「虚线上级只读」，1213A）：本人 + 实线下属整条链 + 这条线的成员。比 写人们 少了「别线的虚线下属和他们的实线下属」：
   * 虚线上级对虚线下属名下的客户 / 项目只看不转；虚线下属本身标的是本线的，算本线成员、照旧能转。只给 permissions.ts 能转让名下 用
   */
  转让人们: string[];
  /** 标记外贸的成员：没填标签的按负责人算线时要用（没设线、内贸都算内贸，同 项目业务线） */
  外贸们: string[];
};

/** 这个人按哪条线只读；null = 不是（不是管理员、兼了总管理、没设业务线） */
export function 按线的线(org: 组织, id: string): 业务线 | null {
  const m = org.成员.get(id);
  if (!m?.line || !m.角色们.includes("admin") || m.角色们.includes("director")) return null;
  return m.line;
}

export function 按线范围of(org: 组织, id: string): 按线范围 | null {
  const 线 = 按线的线(org, id);
  return 线 ? 范围(org, id, 线) : null;
}

/**
 * 条线总管理（V3.5.1，11-03）：总管理（director）又设了业务线 = 管这条线。没设业务线的总管理是系统管理员（permissions.ts 是系统管理员）。
 * 带「系统管理员」标记又设了线的（P-判定-06）两个身份并存：这里照样回他的线（三态提醒第三级、只读横幅「本线」按这个认），全局权限另由 是系统管理员 放行。
 * 看本线人员名下全部、条线内能转让；不能编辑、不能删、进不了设置
 */
export function 条线的线(org: 组织, id: string): 业务线 | null {
  const m = org.成员.get(id);
  return m?.line && m.角色们.includes("director") ? m.line : null;
}

/** 条线总管理管得到的人：同 按线范围of（本人 + 下属 + 这条线的成员） */
export function 条线范围of(org: 组织, id: string): 按线范围 | null {
  const 线 = 条线的线(org, id);
  return 线 ? 范围(org, id, 线) : null;
}

/**
 * 条线总管理按「本线」认项目（P-看-18，用户 11-24）：负责人或创建人是本线的人（条线范围of 的 人们）。详情和列表认同一份：
 *   - 详情 permissions.ts 能看项目 逐个判，调 本线的项目；
 *   - 列表（数据层）visibility.ts 把 本线建的项目条件 带进范围（team-scope 限定.条线建的）——负责人在本线那一半数据层早已按 读 认（组织范围of 把 人们 并进 读）；
 *   - 客户：名下有本线建的、没进回收站的项目就看得到（本线建的客户条件），只读（visibility.ts 并进 别人的），写范围不放宽
 */
export function 本线的项目(x: Pick<按线范围, "人们">, p: { ownerId: string; creatorId?: string | null }): boolean {
  return x.人们.includes(p.ownerId) || (!!p.creatorId && x.人们.includes(p.creatorId));
}

/** 本线的人建的项目（项目 where）：本线的项目 的创建人那一半 */
export function 本线建的项目条件(x: Pick<按线范围, "人们">): Record<string, unknown> {
  return { creatorId: { in: [...x.人们] } };
}

/** 名下有本线建的项目（没进回收站）的客户（客户 where） */
export function 本线建的客户条件(x: Pick<按线范围, "人们">): Record<string, unknown> {
  return { projects: { some: { deletedAt: null, ...本线建的项目条件(x) } } };
}

function 范围(org: 组织, id: string, 线: 业务线): 按线范围 {
  // 写侧（原口径，不动）：本人 + 实线下属 + 每个虚线下属和他的实线下属
  const 写 = new Set<string>([id, ...实线下属(org, id)]);
  for (const d of 虚线下属(org, id)) for (const x of [d, ...实线下属(org, d)]) 写.add(x);
  // 读侧（E-1228）：再并入混合链上的人
  const 人们 = new Set<string>([id, ...写, ...全部下级(org, id).经虚线]);
  const 转 = new Set<string>([id, ...实线下属(org, id)]);
  const 外贸们: string[] = [];
  for (const [uid, m] of org.成员) {
    if (m.line === 线) { 人们.add(uid); 写.add(uid); 转.add(uid); }
    if (m.line === "外贸") 外贸们.push(uid);
  }
  return { 本人: id, 线, 人们: [...人们], 写人们: [...写], 转让人们: [...转], 外贸们 };
}

/** 标签是这条线；标签没填（或存坏了）按负责人的线算 */
function 标签条件(x: 按线范围, 负责人列: "ownerId"): Record<string, unknown> {
  const 未填 = { OR: [{ bizLine: null }, { bizLine: { notIn: [...三种业务线] } }] };
  const 负责人 = { [负责人列]: x.线 === "外贸" ? { in: x.外贸们 } : { notIn: x.外贸们 } };
  return { OR: [{ bizLine: x.线 }, { AND: [未填, 负责人] }] };
}

/** 项目：负责人或创建人在 人们 里，或标签是这条线 */
export function 按线项目(x: 按线范围): Record<string, unknown> {
  return { OR: [{ ownerId: { in: x.人们 } }, { creatorId: { in: x.人们 } }, 标签条件(x, "ownerId")] };
}

/**
 * 客户的标签条件：同 标签条件，只多一件——公海里的客户负责人清空了（M-公海-03，挂占位账号，占位账号不在 外贸们 里），
 * 标签没填时按历史负责人判线：曾由外贸的人放进公海的算外贸。写不出「最近一次」，曾有 pool-release 就算（待解决：只认最近一次要不要收窄）
 */
function 客户标签条件(x: 按线范围): Record<string, unknown> {
  return 客户属线条件(x.线, x.外贸们);
}

/** 标签没填（或存坏了）：「暂不分配」是填了的，不算没填 */
const 标签未填 = { OR: [{ bizLine: null }, { bizLine: { notIn: [...三种业务线] } }] };

/** 客户算线的两块共用条件（客户属线条件、客户别线条件） */
const 客户曾属外贸 = (外贸们: readonly string[]) => ({ pool: { isNot: null }, ownerLogs: { some: { kind: "pool-release", fromOwnerId: { in: [...外贸们] } } } });
const 销售负责人在外贸 = (外贸们: readonly string[], 在: boolean) => ({ salesOwnerId: 在 ? { in: [...外贸们] } : { notIn: [...外贸们] } });

/**
 * 客户算不算这条线（客户 where）：同 客户标签条件，只要线和标外贸的成员。公海操作按线（pool-line-guard.ts，P-公海-07）也用这一份。
 * 标签是这条线；没填按负责人的线；公海里的（负责人清空了）按放进公海的历史负责人，曾由外贸的人放进来的算外贸
 */
export function 客户属线条件(线: 业务线, 外贸们: readonly string[]): Record<string, unknown> {
  const 曾属外贸 = 客户曾属外贸(外贸们);
  return 线 === "外贸"
    ? { OR: [{ bizLine: 线 }, { AND: [标签未填, 销售负责人在外贸(外贸们, true)] }, { AND: [标签未填, 曾属外贸] }] }
    : { OR: [{ bizLine: 线 }, { AND: [标签未填, 销售负责人在外贸(外贸们, false), { NOT: 曾属外贸 }] }] };
}

/**
 * 客户算别的线（客户 where）：客户属线条件 和 客户说不清线 两样都不中的那些（改上面两样要一起改，tests/ent-t1153-pool-line-search.test.ts 逐格对）。
 * 写成正面条件：套 NOT 时标签空的行在 SQL 里是 NULL，会两边都不中。别线公海客户直接在库里筛、带 take，不先取全部 id（一个 in 超过约一千个就拆不开，P2029）
 */
export function 客户别线条件(线: 业务线, 外贸们: readonly string[]): Record<string, unknown> {
  const 放过 = { ownerLogs: { some: { kind: "pool-release" } } };
  const 曾属外贸 = 客户曾属外贸(外贸们);
  const 没填 = 线 === "外贸"
    ? [标签未填, 放过, 销售负责人在外贸(外贸们, false), { NOT: 曾属外贸 }]
    : [标签未填, 放过, { OR: [销售负责人在外贸(外贸们, true), 曾属外贸] }];
  return { OR: [{ bizLine: { in: 三种业务线.filter((x) => x !== 线) } }, { AND: 没填 }] };
}

/** 客户标签没填、也从没进过公海（没有 pool-release）：说不清哪条线，公海操作按线放行（X-34） */
export const 客户说不清线 = { AND: [标签未填, { ownerLogs: { none: { kind: "pool-release" } } }] };

/**
 * 项目算不算这条线（项目 where），照 客户属线条件：标签是这条线；没填按负责人的线；
 * 公海里的项目负责人清空了（pool-owner.ts），按放进公海的历史负责人（项目留痕 pool-release 的 from）判，曾由外贸的人放进来的算外贸
 */
export function 项目属线条件(线: 业务线, 外贸们: readonly string[]): Record<string, unknown> {
  const 曾属外贸 = { pooledAt: { not: null }, logs: { some: { kind: "pool-release", fromOwnerId: { in: [...外贸们] } } } };
  return 线 === "外贸"
    ? { OR: [{ bizLine: 线 }, { AND: [标签未填, { ownerId: { in: [...外贸们] } }] }, { AND: [标签未填, 曾属外贸] }] }
    : { OR: [{ bizLine: 线 }, { AND: [标签未填, { ownerId: { notIn: [...外贸们] } }, { NOT: 曾属外贸 }] }] };
}

/** 项目业务线（bizLine）没填、也从没进过公海：说不清哪条线，放行（这里的「标签」指业务线，不是项目标签 projTag） */
export const 项目说不清线 = { AND: [标签未填, { logs: { none: { kind: "pool-release" } } }] };

/** 客户：标签是这条线，或名下有这条线的项目。「按人」那一半（负责人、创建人、建过 / 负责项目）走 市场相关客户(人们) */
export function 按线客户(x: 按线范围): Record<string, unknown> {
  return { OR: [客户标签条件(x), { projects: { some: { deletedAt: null, ...标签条件(x, "ownerId") } } }] };
}
