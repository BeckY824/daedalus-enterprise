/**
 * 1212A-70c：转让 / 分配 / 交接框里的候选人只列和对象同一条业务线的人（服务端算好下发，不只前端藏）。
 * 纯函数在 owner-same-line-core.ts（对象的线 / 接手人的线），这里查库取对象的线、再列出这条线的人。
 *   范围里的对象全是同一条线 = 只列这条线的人；对象线说不清 / 暂不分配 = 不筛；
 *   一批里两条线都有 = 一个人都不列，话里说清各几个、请分开转（不悄悄漏掉）；
 *   筛完没人 = 话：「没有外贸线的可选同事」。非企业版 = 不筛。
 */
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 权限组织 } from "@/lib/biz-core/org";
import { 交接范围对象, type 交接范围 } from "@/lib/biz-core/owner-same-line";
import { 对象的线, 接手人的线, 接手人对线, 真两边, 没同线可选话, 分开转话, type 线名 } from "@/lib/biz-core/owner-same-line-core";

export type 同线可选 = {
  /** 能接的人 id；null = 不筛 */
  可选: string[] | null;
  /** 为什么没人 / 为什么不能一起转（有人可选时 null） */
  话: string | null;
  /** 范围里内贸、外贸各几个（说不清的不计） */
  各线数: { 内贸: number; 外贸: number };
};

const 不筛: 同线可选 = { 可选: null, 话: null, 各线数: { 内贸: 0, 外贸: 0 } };

/** 一批客户 / 项目各自是哪条线（键「c:客户id」「p:项目id」；说不清 / 暂不分配 = null）。org 是 null（非企业版）= 空 Map */
export async function 各对象的线(客户ids: readonly string[], 项目ids: readonly string[]): Promise<Map<string, 线名 | null>> {
  const org = await 权限组织();
  const 出 = new Map<string, 线名 | null>();
  if (!org) return 出;
  if (客户ids.length) {
    const 行们 = await 分段查([...new Set(客户ids)], (段) => 看全部(() => prisma.customer.findMany({ where: { id: { in: 段 }, deletedAt: null }, select: { id: true, bizLine: true, salesOwnerId: true, pool: { select: { customerId: true } }, ownerLogs: { where: { kind: "pool-release" }, select: { fromOwnerId: true } } } })));
    for (const c of 行们) 出.set(`c:${c.id}`, 对象的线({ bizLine: c.bizLine, ownerId: c.salesOwnerId, 在公海: !!c.pool, 公海前负责人们: c.ownerLogs.map((l) => l.fromOwnerId) }, org));
  }
  if (项目ids.length) {
    const 行们 = await 分段查([...new Set(项目ids)], (段) => 看全部(() => prisma.project.findMany({ where: { id: { in: 段 }, deletedAt: null }, select: { id: true, bizLine: true, ownerId: true, pooledAt: true, logs: { where: { kind: "pool-release" }, select: { fromOwnerId: true } } } })));
    for (const p of 行们) 出.set(`p:${p.id}`, 对象的线({ bizLine: p.bizLine, ownerId: p.ownerId, 在公海: !!p.pooledAt, 公海前负责人们: p.logs.map((l) => l.fromOwnerId) }, org));
  }
  return 出;
}

type 页面客户型 = { id: string; bizLine: string | null; salesOwnerId: string | null };
async function 线们of(org: NonNullable<Awaited<ReturnType<typeof 权限组织>>>, 范围: { 客户?: readonly string[]; 项目?: readonly string[] }, 页面客户?: 页面客户型) {
  return 页面客户 && (["内贸", "外贸", "暂不分配"].includes(页面客户.bizLine ?? "") || org.成员.has(页面客户.salesOwnerId ?? ""))
    ? new Map([[页面客户.id, 对象的线({ bizLine: 页面客户.bizLine, ownerId: 页面客户.salesOwnerId, 在公海: false, 公海前负责人们: [] }, org)]])
    : await 各对象的线(范围.客户 ?? [], 范围.项目 ?? []);
}

/** 页面客户 = 客户页手里那一行（只给不在公海的）：给了就不再查客户；没标线、负责人又不在组织里的要看公海历史，照旧去查 */
export async function 同线可选人(范围: { 客户?: readonly string[]; 项目?: readonly string[] }, 页面客户?: 页面客户型): Promise<同线可选> {
  const org = await 权限组织();
  if (!org) return 不筛;
  const 线们 = await 线们of(org, 范围, 页面客户);
  const 数 = { 内贸: 0, 外贸: 0 };
  for (const l of 线们.values()) if (l) 数[l]++;
  return 按线列人(org, 数);
}

export type 人的线标 = 线名 | "两边都做" | "没设" | null;
export type 两线可选 = 同线可选 & { 线: Record<string, 人的线标> };

/**
 * T-1752 跨线转让：两条线的人都列，各带自己的线；对象一批里两条线都有也照列、不给话。非企业版 = 不筛。
 * 两边都做认单独那一格（T-1755），线空着又没勾的是没设；连业务角色都没设的人说不上做哪条线 = null。
 */
export async function 两线可选人(范围: { 客户?: readonly string[]; 项目?: readonly string[] }, 页面客户?: 页面客户型): Promise<两线可选> {
  const org = await 权限组织();
  if (!org) return { ...不筛, 线: {} };
  const 数 = { 内贸: 0, 外贸: 0 };
  for (const l of (await 线们of(org, 范围, 页面客户)).values()) if (l) 数[l]++;
  const 线: Record<string, 人的线标> = {};
  for (const [id, m] of org.成员) 线[id] = 真两边(org, id) ? "两边都做" : 接手人的线(org, id) ?? (m.角色们.length ? "没设" : null);
  return { 可选: [...org.成员.keys()], 线, 话: null, 各线数: 数 };
}

/** 纯：按各线个数算可选的人（拆出来给用例直接测） */
export function 按线列人(org: Parameters<typeof 接手人的线>[0], 数: { 内贸: number; 外贸: number }): 同线可选 {
  if (数.内贸 && 数.外贸) {
    const 两边的 = [...org.成员.keys()].filter((id) => 真两边(org, id)); // 两条线混着一批只有他们接得了
    return { 可选: 两边的, 话: 两边的.length ? null : 分开转话(数.内贸, 数.外贸), 各线数: 数 };
  }
  const 线: 线名 | null = 数.内贸 ? "内贸" : 数.外贸 ? "外贸" : null;
  if (!线) return { ...不筛, 各线数: 数 };
  const 人们 = 接手线成员(org, 线);
  return { 可选: 人们, 话: 人们.length ? null : 没同线可选话(线), 各线数: 数 };
}

/** 能接这条线的组织成员 id（同线的人，加上两边都做的人） */
export function 接手线成员(org: Parameters<typeof 接手人的线>[0], 线: 线名): string[] {
  return [...org.成员.keys()].filter((id) => 接手人对线(org, id, 线) === 线);
}

/** 改接手人下拉用：一笔交接真会换人的那批对象（和 交接跨线问题 同一份范围）里能接的人；点开「改接手人」时才取 */
export async function 交接同线可选人(范围: 交接范围): Promise<同线可选> {
  const org = await 权限组织();
  if (!org) return 不筛;
  const { 客户, 项目 } = await 交接范围对象(范围);
  const 线们 = await 各对象的线(客户, 项目);
  const 数 = { 内贸: 0, 外贸: 0 };
  for (const l of 线们.values()) if (l) 数[l]++;
  return 按线列人(org, 数);
}
