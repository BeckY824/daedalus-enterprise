/**
 * 客户中栏分组的取数（企业版，12-25 界面改版第 13 条）。口径全借现成的：
 *   - 3 天内回公海 = 首页同名卡（将回公海的客户们）；客户回收没开 = 这一组不出
 *   - 重点推进 = 首页「重点项目」卡的条件（在推、项目级别 S / A）套到客户上
 *   - 还没聊上 = 首页「暂未跟进」卡的条件套到客户上；没有在推项目、也一条沟通都没有的客户同样算
 * 项目那两条和首页一样只数「当前账号那一圈」负责人的项目（首页卡范围）。
 * 组头的数按全量数，和客户表格同一个列表条件；每组名单上只摆前 每组上限 位。
 * 取法（3000 客户时原来每组各查一遍要 0.3–1.4 秒）：谁算重点、谁算没聊上一次查成两个客户编号集合，
 * 列表条件下的客户编号按名单次序只取一遍，归组和计数在内存里做，最后只取名单上要摆的那些行
 */
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma";
import { 分段查, 分片 } from "@/lib/sql-chunk";
import { 首页卡口径, 现负责人记过沟通SQL } from "@/lib/project/home-cards";
import { 首页卡条件, 暂未跟进别的条件, 在推 } from "@/lib/project-core/home-cards";
import { 将回公海的客户们 } from "@/lib/enterprise/home-cards-db"; import { 首页卡的人, 暂未跟进负责人们 } from "@/lib/biz-core/home-card-people";
import { 生效组织规则 } from "@/lib/project-core/org-rules-store";
import { 字典of } from "@/lib/project-core/stage-dict";
import { 看全部 } from "@/lib/team-scope";
import { 归组, 跟进组们, type 跟进组 } from "@/lib/biz-core/roster-groups";

export const 每组上限 = 50;

/** 列表条件 = 名单用的那一份：空客户只在看得到的客户里找，销售只有几位客户时不必翻全公司 */
export async function 组尺(me: { id: string; role: string }, 列表条件: Prisma.CustomerWhereInput) {
  // 放在 看全部 外面，由限定层加范围；.catch 让它现在就发出去，出错仍在下面 await 时抛
  const 空客户P = prisma.customer.findMany({ where: { AND: [列表条件, { followUps: { none: { deletedAt: null } }, projects: { none: { ...在推, deletedAt: null } } }] }, select: { id: true } });
  空客户P.catch(() => undefined);
  const [规则, 圈的人, 回收] = await Promise.all([
    生效组织规则(),
    首页卡的人(me),
    // 同首页卡：这一组取数出错只少一组，名单照出
    将回公海的客户们(me).catch((e) => { console.error(`[客户名单] ${首页卡口径["due-soon"].名}取数出错，这一组先不出`, e); return null; }),
  ]);
  const 字典 = 字典of(true, 规则.阶段.出口叫法);
  // 同 首页卡范围，人已经取到了不再算一遍
  const 圈条件: Prisma.ProjectWhereInput[] = [];
  for (const 段 of 分片([...(圈的人 ?? [])])) 圈条件.push({ ownerId: { in: 段 } });
  const 项目 = (条件: Prisma.ProjectWhereInput): Prisma.ProjectWhereInput => ({ AND: [条件, { deletedAt: null }, ...(圈的人 ? [圈条件.length ? { OR: 圈条件 } : { id: { in: [] } }] : [])] });
  const 负责人们 = new Set(await 暂未跟进负责人们(圈的人));
  /*
    看全部：原来这几条是套在客户条件里的 projects.some / none，限定层不往 where 的关联里加范围，只按圈里的负责人收；
    这里直接查项目表保持同一口径。取出来的只是客户编号，露给谁看仍由列表条件那一遍决定
  */
  const [重点项目, 没聊项目, 记过, 空客户] = await 看全部(() => Promise.all([
    prisma.project.findMany({ where: 项目(首页卡条件("key", 规则, 字典)), select: { customerId: true } }),
    prisma.project.findMany({ where: 项目(暂未跟进别的条件()), select: { id: true, ownerId: true, customerId: true } }),
    prisma.$queryRawUnsafe<{ id: string }[]>(现负责人记过沟通SQL),
    空客户P,
  ]));
  const 记过集 = new Set(记过.map((x) => x.id));
  return {
    回收ids: 回收?.开 ? 回收.匹配.map((m) => m.id) : [],
    重点: new Set(重点项目.map((p) => p.customerId)),
    没聊: new Set([...没聊项目.filter((p) => 负责人们.has(p.ownerId) && !记过集.has(p.id)).map((p) => p.customerId), ...空客户.map((c) => c.id)]),
  };
}
export type 组尺 = Awaited<ReturnType<typeof 组尺>>;

/** 给名单上的行认组（归组先后见 lib/biz-core/roster-groups.ts） */
export function 认组(尺: 组尺, ids: readonly string[]): Map<string, 跟进组> {
  const 回收 = new Set(尺.回收ids);
  return new Map(ids.map((id) => [id, 归组(id, 回收, 尺.重点, 尺.没聊)]));
}

/** 一批可见客户各组几位（本周要跟用：候选已经全在手里） */
export function 数各组(尺: 组尺, ids: readonly string[]): Partial<Record<跟进组, number>> {
  const 数: Partial<Record<跟进组, number>> = {};
  for (const 组 of 认组(尺, ids).values()) 数[组] = (数[组] ?? 0) + 1;
  return 数;
}

/**
 * 「全部」或「我的」一份的分组：ids = 这一份列表条件下的全部客户编号（按名单次序），总 = 页头写的那个总数（其他 = 总 − 另三组）。
 * 取行用调用方给的 select；行里只回编号顺序，造行在调用方。已取 = 调用方按同一个 select 取过的行，不再取一遍
 */
export async function 分组取数<S extends Prisma.CustomerSelect>(尺: 组尺, ids: readonly string[], 总: number, select: S, 已取?: ReadonlyMap<string, Prisma.CustomerGetPayload<{ select: S }>>) {
  const 可见 = new Set(ids);
  const 回收 = 尺.回收ids.filter((id) => 可见.has(id));
  const 回收集 = new Set(回收);
  const 分: Record<跟进组, string[]> = { "3 天内回公海": 回收.slice(0, 每组上限), "重点推进": [], "还没聊上": [], "其他": [] };
  const n: Record<跟进组, number> = { "3 天内回公海": 回收.length, "重点推进": 0, "还没聊上": 0, "其他": 0 };
  for (const id of ids) {
    const 组 = 归组(id, 回收集, 尺.重点, 尺.没聊);
    if (组 === "3 天内回公海") continue;
    n[组]++;
    if (分[组].length < 每组上限) 分[组].push(id);
  }
  n["其他"] = Math.max(0, 总 - 回收.length - n["重点推进"] - n["还没聊上"]);
  const 取 = () => 分段查(跟进组们.flatMap((s) => 分[s]).filter((id) => !已取?.has(id)), (段) => prisma.customer.findMany({ where: { id: { in: 段 } }, select }));
  const 行 = new Map([...(已取 ?? []), ...(await 取()).map((r) => [(r as unknown as { id: string }).id, r as Prisma.CustomerGetPayload<{ select: S }>] as const)]);
  return 跟进组们.flatMap((s) => {
    const 们 = 分[s].flatMap((id) => { const r = 行.get(id); return r ? [r] : []; });
    return 们.length ? [{ s, n: n[s], 行: 们 }] : [];
  });
}
