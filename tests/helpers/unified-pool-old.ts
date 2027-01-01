/**
 * 统一公海取数的改前写法（ent/main dc53fcb5 的 src/lib/enterprise/unified-pool-db.ts），原样抄来只给对拍用：
 * tests/ent-unified-pool-paging.test.ts 拿它和现在的 读公海页 逐个筛选组合、逐页比。
 * 除了两个导出改名（读公海行 → 旧读公海行、读公海页 → 旧读公海页）、相对路径的 import 改成 @/，一个字不改；别在这里修东西。
 * 例外：11-11 进程格改写名下最新创建的项目（进程显示项目），这里的 进程们 跟着改了一处，标了「11-11 跟进」。
 * 例外：11-11 四池改了规矩（不是取数的写法），这里跟着改了两处，标了「11-11」：项目行属性一律客户池；名下一个项目都没有的客户进程写 没项目进程
 */
import { prisma } from "@/lib/prisma";
import { 加有电话 } from "./unified-pool-mem";
import { 看全部 } from "@/lib/team-scope";
import { 公海客户原负责人是 } from "@/lib/biz-core/owner-log-db";
import { 公海超时收回 } from "@/lib/flows/timeout-reclaim"; import { 看得到的客户 } from "@/lib/biz-core/visible-customers";
import { 露客户 } from "@/lib/project-core/db";
import { 字典of, 本套位置 } from "@/lib/project-core/nodes";
import { 阶段与进程 } from "@/lib/project-core/stage-dict";
import { 生效组织规则 } from "@/lib/project-core/org-rules-store";
import { 自动掉公海 } from "@/lib/enterprise/pool-db";
import { 拦原负责人 } from "@/lib/project-core/pool-rules";
import { 回避豁免 } from "@/lib/biz-core/pool-owner";
import { 原负责人回避 } from "@/lib/project-core/pool-owner";
import {
  客户定状态, 客户公海属性, 进程显示项目, 进程格, 客户入池类, 项目入池类, 入池原因文字, 归到快捷, 筛排, 没项目进程, 项目行属性,
  type 公海行, type 公海筛选, type 入池类,
} from "@/lib/enterprise/unified-pool";

import { 公海取上限 } from "@/lib/enterprise/unified-pool-db";

type 项目片 = { id: string; createdAt: Date; name: string; phase: string; node: string; result: string | null }; // 11-11 跟进：加 id、createdAt
type 字典 = ReturnType<typeof 字典of>;

/** 一个项目的 阶段 / 节点 / 结局（老节点名、老结局名换成本套叫法；有结局的阶段按结局归） */
function 位置(p: 项目片, 字典: 字典) {
  const x = 阶段与进程(本套位置(p, 字典), 字典);
  return { 阶段: x.阶段, 节点: x.进程, 结局: x.结局 };
}

/**
 * 「当前进程」那一格 + 鼠标停上去的明细（U-公海-04）：按 客户定状态 取定状态的那个项目，写「阶段-节点」（11-01 用户：「应该是阶段+进程名。例如线索-潜客培育」），有结局再带结局；
 * 名下不止一个项目时明细列出每个项目
 */
function 进程们(projects: readonly 项目片[], 字典: 字典) {
  const 定 = 客户定状态(projects);
  const 显示 = 进程显示项目(projects); // 11-11 跟进
  const 进程 = 显示 ? 进程格(定.属性, 位置(显示, 字典)) : null;
  const 进程明细 = projects.length > 1
    ? projects.map((p) => { const x = 位置(p, 字典); return `${p.name}：${进程格(定.属性, x)}`; }).join("；")
    : null;
  return { 属性: 定.属性, 进程, 进程明细 };
}

/**
 * 取全量公海行（还没筛）。先跑一遍两种自动回收（同客户页 / 项目页：先收再列），收不动不挡列表
 */
export async function 旧读公海行(me: { id: string; name: string; role?: string }): Promise<{ 行: 公海行[]; 截断: boolean }> {
  await Promise.all([
    自动掉公海(me).catch((e) => console.error("[自动掉公海] 扫的时候出错，这次先不掉", e)),
    公海超时收回(me).catch((e) => console.error("[超时回收] 扫的时候出错，这次先不收", e)),
  ]);
  const [查到客户, 项目们, 规则] = await Promise.all([
    // 带限定的客户端：公海里的客户人人看得到（限定层说了算，这里不另写）
    prisma.customer.findMany({
      where: { pool: { isNot: null } },
      orderBy: { pool: { at: "desc" } },
      take: 公海取上限,
      select: {
        id: true, name: true, salesOwnerId: true, lastFollowAt: true, createdAt: true, poolInvalidAt: true, poolReturns: true, channelId: true,
        pool: { select: { userId: true, reason: true, at: true } },
      },
    }),
    // 项目公海里、客户不在客户公海的：客户在客户公海的那些已经算在客户行里（领客户即领项目）
    prisma.project.findMany({
      where: { pooledAt: { not: null }, customer: { pool: null } },
      orderBy: { pooledAt: "desc" },
      take: 公海取上限,
      select: {
        id: true, name: true, phase: true, node: true, result: true, pooledAt: true, ownerId: true, customerId: true, createdAt: true, channelId: true,
        customer: { select: { name: true, lastFollowAt: true, poolReturns: true, channelId: true } },
      },
    }),
    生效组织规则(),
  ]);
  // Prisma 分批查关联，中间这行被别人领走 pool 就是 null（11-03 测试 B2-8：整页 500），跳过这行
  const 客户们 = 查到客户.flatMap((c) => (c.pool ? [{ ...c, pool: c.pool }] : []));
  const 字典 = 字典of(true, 规则.阶段.出口叫法);
  // 取满了才按最早入池那一行框，没取满就是公海全部。框出来的可能比这些行多（同一刻入池的），下面按行取，多的不用
  const 最早客户 = 客户们.length >= 公海取上限 ? 客户们[客户们.length - 1].pool!.at : null;
  const 最早项目 = 项目们.length >= 公海取上限 ? 项目们[项目们.length - 1].pooledAt! : null;
  const 框客户 = { customer: { pool: 最早客户 ? { at: { gte: 最早客户 } } : { isNot: null } } };
  const [客户的项目们, 定属性的项目们, 留痕们, 可见] = await Promise.all([
    客户们.length
      ? prisma.project.findMany({
        where: 框客户,
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: { customerId: true, id: true, name: true, phase: true, node: true, result: true, createdAt: true },
      })
      : [],
    客户们.length
      ? 看全部(() => prisma.project.findMany({ where: 框客户, select: { customerId: true, phase: true, result: true } }))
      : [],
    项目们.length
      ? prisma.projectNodeLog.findMany({
        where: { kind: "pool-release", project: { pooledAt: 最早项目 ? { gte: 最早项目 } : { not: null }, customer: { pool: null } } },
        orderBy: [{ at: "desc" }, { id: "desc" }],
        select: { projectId: true, userId: true, reason: true, fromOwnerId: true },
      })
      : [],
    看得到的客户(项目们.map((p) => p.customerId)),
  ]);
  const 项目of客户 = new Map<string, (typeof 客户的项目们)[number][]>();
  for (const p of 客户的项目们) {
    const 们 = 项目of客户.get(p.customerId);
    if (们) 们.push(p);
    else 项目of客户.set(p.customerId, [p]);
  }
  const 全部项目of客户 = new Map<string, (typeof 定属性的项目们)[number][]>();
  for (const p of 定属性的项目们) {
    const 们 = 全部项目of客户.get(p.customerId);
    if (们) 们.push(p);
    else 全部项目of客户.set(p.customerId, [p]);
  }
  // 每个项目最近一条放回：入池类、入池原因认它；fromOwnerId 就是原负责人 = 最后一次进公海前的负责人
  // （11-01 C-01 起企业版进公海清负责人，只在留痕里，同 lib/biz-core/pool-owner.ts 历史负责人们）
  const 最近放回 = new Map<string, (typeof 留痕们)[number]>();
  for (const l of 留痕们) if (!最近放回.has(l.projectId)) 最近放回.set(l.projectId, l);
  const 拦 = 拦原负责人();
  // 客户进公海清负责人后（M-公海-03）原负责人在历史记录里；管理员不回避、看得到这一行，按钮照样要灰
  const 我放走的 = 拦 ? await 看全部(() => 公海客户原负责人是(prisma, [me.id], 客户们.map((c) => c.id))) : new Map<string, string>();
  // 历史负责人看不到公海里的这个项目（总管理 / 管理员不算）
  const 回避 = 原负责人回避() && !(await 回避豁免(me));

  const 客户行: 公海行[] = 客户们.map((c) => {
    const 原类 = 客户入池类(c.pool!);
    const 类: 入池类 = c.poolInvalidAt ? "无效" : 原类;
    const 名下 = 项目of客户.get(c.id) ?? [];
    const 一个 = 名下.length === 1 ? 名下[0] : null;
    const 进 = 进程们(名下, 字典);
    return {
      id: `c:${c.id}`, 种: "客户", customerId: c.id, projectId: 一个?.id ?? null,
      客户名: c.name,
      项目名: 名下.length ? 名下.map((p) => p.name).join("、") : null,
      进程: (全部项目of客户.get(c.id) ?? []).length ? 进.进程 : 没项目进程, 进程明细: 进.进程明细, // 11-11
      属性: 客户公海属性(全部项目of客户.get(c.id) ?? []),
      最后跟进: c.lastFollowAt?.toISOString() ?? null,
      入池时间: c.pool!.at.toISOString(),
      创建时间: c.createdAt.toISOString(),
      类, 累计: c.poolReturns, 入池原因: 入池原因文字(原类, c.pool!.reason), 快捷: 归到快捷({ 类, 累计: c.poolReturns }),
      原负责人是我: 拦 && (c.salesOwnerId === me.id || 我放走的.has(c.id)),
      来源id: c.channelId,
    };
  });
  const 项目行: 公海行[] = 项目们.filter((p) => !(回避 && 最近放回.get(p.id)?.fromOwnerId === me.id)).map((p) => {
    const 留痕 = 最近放回.get(p.id) ?? null;
    const 类 = 项目入池类(留痕);
    const 累计 = p.customer.poolReturns;
    const 进 = 进程们([p], 字典);
    return {
      id: `p:${p.id}`, 种: "项目", customerId: p.customerId, projectId: p.id,
      客户名: 露客户(me, p, 可见) ? p.customer.name : null,
      项目名: p.name,
      进程: 进.进程, 进程明细: null,
      属性: 项目行属性, // 11-11
      最后跟进: p.customer.lastFollowAt?.toISOString() ?? null,
      入池时间: p.pooledAt!.toISOString(),
      创建时间: p.createdAt.toISOString(),
      类, 累计, 入池原因: 入池原因文字(类, 留痕?.reason), 快捷: 归到快捷({ 类, 累计 }),
      // 项目公海原负责人一律领不回（企业版看规则，别的版本本来就不能）
      原负责人是我: (留痕?.fromOwnerId || p.ownerId) === me.id,
      来源id: p.channelId ?? (露客户(me, p, 可见) ? p.customer.channelId : null),
    };
  });
  return { 行: [...客户行, ...项目行], 截断: 客户们.length >= 公海取上限 || 项目们.length >= 公海取上限 };
}

/** 页面用：取全量 → 筛排 → 切这一页 */
export async function 旧读公海页(me: { id: string; name: string; role?: string }, sp: 公海筛选, page: number, pageSize: number) {
  const { 行: 全部, 截断 } = await 旧读公海行(me);
  const { 行, 快捷数, 属性数 } = 筛排(全部, sp);
  const 页数 = Math.max(1, Math.ceil(行.length / pageSize));
  const 当前页 = Math.min(Math.max(1, page), 页数);
  // 审核 11-18 统计 P2-2：总数里几位客户、几个项目（新写法同口径，对拍一起核）
  const 分项 = { 客户: 行.filter((r) => r.种 === "客户").length, 项目: 行.filter((r) => r.种 !== "客户").length };
  return { 行: await 加有电话(行.slice((当前页 - 1) * pageSize, 当前页 * pageSize)), 总数: 行.length, 分项, 当前页, 快捷数, 属性数, 截断, 库里有: 全部.length > 0 };
}
