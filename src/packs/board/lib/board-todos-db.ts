import { 读项目 } from "@/lib/pack-read";
import { 包库, 整库不限范围 } from "@/lib/pack-db";
import { 限定的我 } from "@/lib/team-scope";
import { 缓存着 } from "@/lib/home-cache";
import { 未完成轻列表, 取详情 } from "@/lib/plans-page";
import { 回访计划去项目 } from "@/lib/project/after-sale-plan-link";
import { 看得到的客户 } from "@/lib/biz-core/visible-customers";
import { 市场进不了详情的 } from "@/lib/enterprise/market-view-db";
import type { 谁 } from "@/lib/biz-core/permissions";
import { 别线计划们 } from "@/lib/enterprise/pool-line-ai";
import { 别线公海客户们, 别线公海只给名, 别线公海项目只给名, 别线内容不显示 } from "@/lib/enterprise/pool-line-view";
import { 项目链接们 } from "@/lib/project/customer-detail-direct";
import { dayjs } from "@/lib/utils";
import type { 组 } from "@/lib/plans-groups";
import {
  挑一页, 挑看板, 逾期按人, 复盘待办每页, 看板列们, 看板每列,
  type 复盘待办, type 复盘待办行, type 复盘看板, type 看板列, type 待办卡,
} from "@/packs/board/lib/board-todos";
import { 统计按未收窄范围算 } from "@/lib/biz-core/coach-scope-stats";
import { 统计起算客户条件 } from "@/lib/enterprise/stats-start";

const prisma = 包库("看板");

/**
 * 复盘页「待办」页签四处（概况「逾期任务」、按负责人表、点开的名单 / 看板、四张卡）共用的轻列表：
 * 设了数据核算起始时间（E-1372）按待办 / 计划所属客户的建档日截，数 = 点开名单；没设 = 和以前同一份（走共用缓存，逐字不变）。
 * 待办列表本身（计划页、首页待办）不走这里、不截
 */
async function 复盘轻列表() {
  const 起算 = await 统计起算客户条件();
  const 共用 = (await 限定的我(整库不限范围("看板"))) || 起算 ? undefined : 缓存着;
  return 未完成轻列表(prisma, 共用, 起算 ? { customer: 起算 } : undefined);
}

/**
 * 复盘页「待办」页签取数（P15）。查询全走带限定的 prisma：业务员看不到别人客户上的事项，和「数据」页签同一层限定；
 * 只看 再按负责人筛：一个人的 id，或 看板的人 给的 谁（一组人；业务员强制成本人、上级是自己 + 下属）——
 * 这一层是服务端兜底，不靠「按组织看客户」开着。
 * 不限定时轻列表走计划页同一个短时缓存（同一个键），30 人同时开复盘页不各查一遍。
 * 分页在服务端：轻列表上挑出当页的 20 条（挑一页），只取这 20 条的详情和它们客户的进行中项目。
 */
/**
 * 只要四张卡的条数时（首页「今日待办」卡）：同一份轻列表、同一层限定、同一个 挑一页，
 * 所以首页卡上的数 = 点进 /overview?f=today（或 f=overdue）列出来的条数。不取详情
 */
export const 复盘待办计数 = (...a: Parameters<typeof 复盘待办计数内>): ReturnType<typeof 复盘待办计数内> => 统计按未收窄范围算(() => 复盘待办计数内(...a));
async function 复盘待办计数内(只看?: string | readonly string[], now: ReturnType<typeof dayjs> = dayjs()): Promise<复盘待办["计数"]> {
  return 挑一页(await 复盘轻列表(), { 只看, now }).计数;
}

/** 每个人逾期几条（数据页签按负责人表）：同一份轻列表、同一层限定，口径同 复盘待办计数 的 overdue；转成普通对象好给客户端组件 */
export const 复盘逾期按人of = (...a: Parameters<typeof 复盘逾期按人of内>): ReturnType<typeof 复盘逾期按人of内> => 统计按未收窄范围算(() => 复盘逾期按人of内(...a));
async function 复盘逾期按人of内(只看?: string | readonly string[], now: ReturnType<typeof dayjs> = dayjs()): Promise<Record<string, number>> {
  return Object.fromEntries(逾期按人(await 复盘轻列表(), { 只看, now }));
}

async function 复盘待办of内(
  只看?: string | readonly string[],
  q: { 卡?: 待办卡; 页?: number; now?: ReturnType<typeof dayjs>; 每页?: number; 我id?: string; 我?: 谁 } = {},
): Promise<复盘待办> {
  const 全部 = await 复盘轻列表();
  const { 计数, 总数, 页, 要 } = 挑一页(全部, { 只看, 卡: q.卡, 页: q.页, now: q.now ?? dayjs(), 每页: q.每页 ?? 复盘待办每页 });
  return { 计数, 总数, 页, 行: await 补详情(要, q.我id, q.我) };
}

/** 「全部待办」的三列看板（挑看板）：同一份轻列表、同一层限定，三列各取前几条的详情，一次查 */
async function 复盘看板of内(
  只看?: string | readonly string[],
  q: { now?: ReturnType<typeof dayjs>; 每列?: number; 我id?: string; 我?: 谁 } = {},
): Promise<复盘看板> {
  const 全部 = await 复盘轻列表();
  const { 计数, 列 } = 挑看板(全部, { 只看, now: q.now ?? dayjs(), 每列: q.每列 ?? 看板每列 });
  const 行们 = await 补详情(看板列们.flatMap((k) => 列[k].要), q.我id, q.我);
  const 按键 = new Map(行们.map((r) => [r.key, r]));
  const 摆 = (k: 看板列) => ({ 总数: 列[k].总数, 行: 列[k].要.flatMap((x) => (按键.has(x.key) ? [按键.get(x.key)!] : [])) });
  return { 计数, 列: { overdue: 摆("overdue"), today: 摆("today"), later: 摆("later") } };
}

/**
 * 挑出来的那几条取详情 + 客户的进行中项目（名字、级别、去哪）；顺序照 要。
 * 给了 我（id + 角色）：去项目页的直接给它会跳去的客户页地址（customer-detail-direct.ts 项目链接们，跳转优化 PR-A：不经过重定向那段空白）
 */
async function 补详情(要: readonly { key: string; 组: 组 }[], 给的我id?: string, 我?: 谁): Promise<复盘待办行[]> {
  if (!要.length) return [];
  const 我id = 我?.id ?? 给的我id;
  const { plans, tasks } = await 取详情(prisma, 要.map((x) => x.key));
  const 客户们 = [...new Set([...plans.map((p) => p.customerId), ...tasks.map((t) => t.customerId)])];
  // Task / FollowPlan 不挂项目：客户有进行中的项目就带它的名字、点了去项目页；同一个客户几个都在进行的，取最近动过的那个
  const 项目们 = await 读项目("看板").project.findMany({
    where: { customerId: { in: 客户们 }, result: null },
    orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
    select: { id: true, name: true, customerId: true, level: true, pooledAt: true },
  });
  const 项目of = new Map<string, { id: string; name: string; level: string | null; pooledAt: Date | null }>();
  for (const p of 项目们) if (!项目of.has(p.customerId)) 项目of.set(p.customerId, p);
  // 没有进行中项目的去客户页，但客户详情不一定进得去（只负责项目的人、把客户分出去的市场，P-转-10）。
  // 进不去的退到自己看得到的最近一个项目（已结束的也算）；市场已分出去的项目详情也进不去（P-看-06）。都没有就不给去处，行上照样能勾完成
  const 进得去 = await 看得到的客户(客户们);
  const 进不去 = 客户们.filter((c) => !项目of.has(c) && !进得去.has(c));
  const 退路 = new Map<string, string>();
  if (进不去.length)
    for (const p of await 读项目("看板").project.findMany({
      where: { customerId: { in: 进不去 } },
      orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
      select: { id: true, customerId: true },
    }))
      if (!退路.has(p.customerId)) 退路.set(p.customerId, p.id);
  /*
    回访计划（E-283 第 3 条，带 afterSaleProjectId）：去它的交付结清项目、带它的名字（after-sale-plan-link.ts，看的人 = 我）；
    核不过的不挂客户的在推项目，回落客户页（进不去不给去处）
  */
  const 看的人 = 我 ? { id: 我.id, role: 我.role ?? "" } : 我id ? { id: 我id, role: "" } : null;
  const 回访 = await 回访计划去项目(plans, () => 看的人);
  const 项目id们 = [...[...项目of.values()].map((p) => p.id), ...退路.values(), ...[...回访.values()].map((p) => p.id)];
  const [市场挡, 直达] = await Promise.all([
    我id && 项目id们.length ? 市场进不了详情的(我id, 项目id们) : new Set<string>(),
    我 && 项目id们.length ? 项目链接们(我, 项目id们) : new Map<string, string>(),
  ]);
  const 去处 = (customerId: string): string | null => {
    const 项目id = 项目of.get(customerId)?.id ?? 退路.get(customerId);
    if (项目id && !市场挡.has(项目id)) return 直达.get(项目id) ?? `/projects/${encodeURIComponent(项目id)}`;
    return 进得去.has(customerId) ? `/customers/${encodeURIComponent(customerId)}` : null;
  };
  const 挂 = (customerId: string) => {
    const p = 项目of.get(customerId);
    return { projectName: p?.name ?? null, projectLevel: p?.level || null, 去: 去处(customerId) };
  };

  const 回访挂 = (planId: string, customerId: string) => {
    const x = 回访.get(planId);
    if (x) return { projectName: x.name, projectLevel: x.level, 去: 直达.get(x.id) ?? `/projects/${encodeURIComponent(x.id)}` };
    return { projectName: null, projectLevel: null, 去: 进得去.has(customerId) ? `/customers/${encodeURIComponent(customerId)}` : null };
  };

  // 开关「公海按业务线」开着：别人在别线公海客户上的事项只给客户名（P-公海-21），正文、项目名遮掉，行和条数不变；自己名下的照给
  const 公海ids = [...plans, ...tasks].filter((x) => x.客户在公海 && x.ownerId !== 我id).map((x) => x.customerId);
  const 别线 = 我 ? await 别线公海客户们(我, 公海ids) : 我id ? await 别线公海只给名(我id, 公海ids) : new Set<string>();
  // 项目在别线公海（T-0803）：同事挂在上面的计划同样遮；带出来的项目只给名，不给级别
  const [别线计划, 只名] = 看的人 ? await Promise.all([别线计划们(看的人, plans), 别线公海项目只给名(看的人.id, [...项目of.values()].filter((p) => p.pooledAt).map((p) => p.id))]) : [new Set<string>(), new Set<string>()];
  for (const p of 项目of.values()) if (只名.has(p.id)) p.level = null;
  const 遮 = (x: { id: string; ownerId: string; customerId: string }) => (x.ownerId !== 我id && (别线.has(x.customerId) || 别线计划.has(x.id)) ? { 内容: 别线内容不显示, projectName: null, projectLevel: null } : {});

  const 详 = new Map<string, Omit<复盘待办行, "组">>();
  for (const p of plans)
    详.set(`plan:${p.id}`, {
      key: `plan:${p.id}`, kind: "plan", id: p.id, 时间: p.plannedAt, 明确钟点: p.plannedHasTime, 内容: p.subject,
      customerId: p.customerId, customerName: p.customerName, ownerId: p.ownerId, ownerName: p.ownerName, 客户负责人id: p.客户负责人id ?? null, 客户在公海: !!p.客户在公海, ...(p.接手自 ? { 接手自: p.接手自 } : {}), ...(p.afterSaleProjectId ? 回访挂(p.id, p.customerId) : 挂(p.customerId)), ...遮(p),
    });
  for (const t of tasks)
    详.set(`task:${t.id}`, {
      key: `task:${t.id}`, kind: "task", id: t.id, 时间: t.dueAt, 明确钟点: t.dueHasTime, 内容: t.title,
      customerId: t.customerId, customerName: t.customerName, ownerId: t.ownerId, ownerName: t.ownerName, 客户负责人id: t.客户负责人id ?? null, 客户在公海: !!t.客户在公海, ...(t.接手自 ? { 接手自: t.接手自 } : {}), ...挂(t.customerId), ...遮(t),
    });
  // 轻列表和详情之间有人完成了的：详情里没有，跳过（条数是轻列表那一刻的）
  return 要.flatMap((x) => {
    const d = 详.get(x.key);
    return d ? [{ ...d, 组: x.组 }] : [];
  });
}

/** 点开的明细按未收窄范围列（E-1220：名单照常列出，行数 = 汇总数；点进去走「不在你负责的范围」提示页） */
export const 复盘待办of = (...a: Parameters<typeof 复盘待办of内>): ReturnType<typeof 复盘待办of内> => 统计按未收窄范围算(() => 复盘待办of内(...a));

/** 点开的明细按未收窄范围列（E-1220：名单照常列出，行数 = 汇总数；点进去走「不在你负责的范围」提示页） */
export const 复盘看板of = (...a: Parameters<typeof 复盘看板of内>): ReturnType<typeof 复盘看板of内> => 统计按未收窄范围算(() => 复盘看板of内(...a));
