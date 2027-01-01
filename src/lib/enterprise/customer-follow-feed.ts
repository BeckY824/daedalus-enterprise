/**
 * 企业版客户页的「沟通记录」（2026-10-29 P14 第 6 条）：只读时间线，汇总这位客户在各项目里的跟进。
 *
 * 收哪些：
 *   - 客户本身挂的老跟进（不属于任何项目的）；
 *   - 这位客户是主客户的项目、或以关联客户挂进去的项目（ProjectCustomer，P17），这些项目下的跟进。
 * 看不到的项目一条都不出、也不报数：
 *   - 候选项目全走带限定的客户端（Project / ProjectCustomer / FollowUpProject 都按项目可见范围滤，team-scope.ts）；
 *   - 再照项目详情页的口子（lib/project/db.ts 露客户）：公海里同事客户的项目，沟通内容领了再看——这里也不出。
 * 最后那一查用 看全部：关联项目的跟进挂在那个项目的主客户名下，限定层按客户滤会把我看得到的项目的记录也滤掉；
 * 项目 id 已经是上面滤过的，跟项目详情页「沟通」卡给的是同一批。
 */
import { 沟通录音开着 } from "./follow-rec";
import { 附件名公海码 } from "@/lib/biz-core/pool-attach-name";
import { 汇总按档收 } from "./pool-line-own-talk";
import { 读沟通底 } from "@/lib/biz-core/cooldown-talk-hide";
import { 挂项目的客户们 } from "./follow-feed-sql";
import { 别线沟通给看, 收起话 } from "@/lib/biz-core/pool-line-scope";
import { 别线公海项目只给名 } from "@/lib/biz-core/pool-line-view";
import { 下一步有效时刻, 下一步墙钟 } from "@/lib/project-core/next-step-time";
import { 改过的沟通们 } from "./follow-edited";
import { 沟通标记们, 标记字段 } from "./follow-marks";
import { 沟通附件们 } from "@/lib/attachments";
import { 附件带删权 } from "./follow-attach-del";
import { prisma, defaultClient } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma";
import { 看全部, 客户读条件, 项目读条件, 现在的限定 } from "@/lib/team-scope";
import { 仅创建或市管 as 仅创建或市管库 } from "@/lib/biz-core/market-built-scope";
import { 看已删 } from "@/lib/biz-core/soft-delete-core";
import { 能改项目下一步时间 } from "@/lib/biz-core/project-can"; import { 看得到的客户 } from "@/lib/biz-core/visible-customers";
import { 露客户 } from "@/lib/project-core/db";
import { 能往项目记沟通, 能记售后回访, 售后客户 } from "@/lib/biz-core/follow-needs-project";
import { 按最近在跟排, 最近在跟们 } from "@/lib/project-core/follow-needs-project";
import { 是交付 } from "@/lib/project-core/stage-dict";
import { 有规矩 } from "@/lib/house-rules";
import { 客户名下交付结清 } from "@/lib/project-core/after-sale";
import { 权限组织 } from "@/lib/biz-core/org";
import { 视图中跳过 } from "@/lib/biz-core/view-as";
import { 企业版只用项目 } from "@/lib/biz-core/project-only";
import { 被遮沟通条件, 被遮沟通条件宽, 被遮的沟通们, 市场可全看创建人们, 是市场创建全看客户, 是导入旧跟进们, 客户非导入跟进ids, 创建人们客户非导入跟进ids } from "@/lib/biz-core/market-view-db";
import { 分段查, 分片 } from "@/lib/sql-chunk";

/** 判客户看不看得到用哪个：服务端动作（翻页）现读 看得到的客户；客户页渲染传请求内缓存的 页面看得到的客户（lib/project/visible-customers.ts） */
export type 可见法 = (ids: string[]) => Promise<Set<string>>;
import { 我回避的公海项目, 不回避条件, 回避豁免 } from "@/lib/biz-core/pool-owner";
import { 公海文字打码, 在公海的客户们 } from "@/lib/biz-core/phone-mask";
import { 下一步教练打码 } from "./next-step-coach-mask";
import { 空值符 } from "@/lib/empty-value";
import { followHistoryInclude, followHistoryOrder, serializeFollowHistory } from "@/app/(app)/customers/[id]/follow-history-query";
import type { FollowUpRow } from "@/app/(app)/customers/[id]/types";
import type { 附件 } from "@/lib/attachment-rules";
import { 是同号留痕 } from "@/lib/project-core/same-number-mark";
import { 本人限时可改of, 本人可改到, 系统记的沟通们 } from "./follow-perm";
import { 要挂项目的类型 } from "@/lib/project-core/follow-needs-project-text";

export type 沟通游标 = { occurredAt: string; id: string };
/** 一页汇总。被遮 = 市场成员看已分给销售的客户时，已分出去的项目上的沟通只给条数和最近一次时间（不分谁记的）（P-看-20，正文、截图、附件一概不带；没有被遮的不给这一格；创建人只读那支 = 别人记的那几条，翻页不带，本人记的不进这一格） */
export type 汇总页 = { rows: FollowUpRow[]; hasMore: boolean; 被遮?: { 条数: number; 最近: string; 创建人?: true } };
export const 汇总每页 = 50;
/** 一位客户最多汇总多少个项目（查询里 in 的上限；正常远到不了） */
const 项目上限 = 500;

type 项目行 = { id: string; name: string; customerId: string; ownerId: string; pooledAt: Date | null; awaitAssignAt: Date | null; result: string | null; nextStepAt: Date | null; nextStepText: string | null; updatedAt: Date; members: { inviteStatus: string }[] };

/**
 * 这位客户、当前这位看得到沟通内容的项目（主客户是它的 + 关联进来的；连挂过 = 再加历史上挂过这位跟进的）。
 * 只挂过 = 这一个只因「挂过」才在里面（主客户不是它、也没关联它）：连挂过 = true 的结果滤掉这些，就是连挂过 = false 的结果
 * （每个项目自己过可见、回避，不看别的项目；顺序按 updatedAt 排，滤掉几个不改别的先后）
 */
async function 看得到的项目们(me: { id: string; role?: string }, customerId: string, 连挂过: boolean, 可见: 可见法): Promise<{ 行: 项目行; 主: boolean; 只挂过: boolean }[]> {
  const [主, 关联, 挂过] = await Promise.all([
    prisma.project.findMany({ where: { customerId }, select: { id: true }, take: 项目上限 }),
    prisma.projectCustomer.findMany({ where: { customerId }, select: { projectId: true }, take: 项目上限 }),
    // 历史上记在这位客户名下、后来挂到项目上的（项目主客户改过的老数据）
    连挂过 ? prisma.followUpProject.findMany({ where: { followUp: { customerId } }, select: { projectId: true }, distinct: ["projectId"], take: 项目上限 }) : Promise.resolve([]),
  ]);
  const 直接 = new Set([...主.map((p) => p.id), ...关联.map((r) => r.projectId)]);
  const ids = [...new Set([...直接, ...挂过.map((r) => r.projectId)])];
  if (ids.length === 0) return [];
  // 分段查（F-057）：主客户 + 关联 + 挂过三处最多约 1,500 个 id，整串 in 走限定层（带回避否定条件）+ orderBy 时 Prisma 拆不了批 → P2029；
  // 每段各查、合起来再按 updatedAt 倒序排（和原来整句 orderBy 同序）
  const ps: Awaited<ReturnType<typeof 查一段>> = [];
  const 查一段 = (段: string[]) => prisma.project.findMany({
    where: { id: { in: 段 } },
    select: { id: true, name: true, customerId: true, ownerId: true, pooledAt: true, awaitAssignAt: true, result: true, nextStepAt: true, nextStepText: true, updatedAt: true, members: { where: { userId: me.id }, select: { inviteStatus: true } } },
  });
  for (let i = 0; i < ids.length; i += 400) ps.push(...(await 查一段(ids.slice(i, i + 400))));
  ps.sort((x, y) => y.updatedAt.getTime() - x.updatedAt.getTime());
  // 公海里我是历史负责人的项目：沟通入口、时间线都不出（C-01，lib/project/pool-owner.ts；总管理 / 管理员照出）
  const [看得到, 回避表] = await Promise.all([可见(ps.map((p) => p.customerId)), 回避豁免(me).then((免) => (免 ? ([] as string[]) : 我回避的公海项目(prisma, me.id)))]);
  const 回避 = new Set(回避表);
  // 项目自己在别线公海（T-0766，P-公海-21）：只给名，下一步的时间和文字都不往下发
  const 只名 = await 别线公海项目只给名(me.id, ps.filter((p) => p.pooledAt).map((p) => p.id));
  return ps.filter((p) => 露客户(me, p, 看得到) && !回避.has(p.id)).map((p) => ({ 行: 只名.has(p.id) ? { ...p, nextStepAt: null, nextStepText: null } : p, 主: p.customerId === customerId, 只挂过: !直接.has(p.id) }));
}

const 项目名表 = (们: { 行: 项目行 }[]) => new Map(们.map(({ 行 }) => [行.id, 行.name]));

/** 汇总时间线收哪些项目：id → 名称 */
export async function 汇总的项目(me: { id: string; role?: string }, customerId: string, 可见: 可见法 = 看得到的客户): Promise<Map<string, string>> {
  return 项目名表(await 看得到的项目们(me, customerId, true, 可见));
}

/** 「跟进」菜单列的项目（第 3 条）：主客户的 + 关联进来的，进行中的在前、各自按最近改动排 */
export type 跟进去处 = {
  id: string;
  名: string;
  /** 这位是主客户（否则是关联进来的） */
  主: boolean;
  /** 有结局或在公海里：还能点进去看，排到后面、菜单上标一句 */
  结束: boolean;
  说明: "已结束" | "在公海" | null;
  /** 项目下一步时间（ISO）；待办里摆一行只读的（第 2 条） */
  下一步: string | null;
  /** 北京墙钟 YYYY-MM-DD HH:mm，选择器初值用；没填 null。老数据北京 00:00 按当天 08:30 */
  下一步墙钟: string | null;
  /** 这位能直接改这个项目的下一步时间（F-062）：能管、不在公海、没结局，且不在切换视图。不能 = 纯文字 */
  能改下一步: boolean;
  /** 项目下一步做什么（10-29 起记沟通时自己写的一句话）；老数据只有时间、这里是空 */
  下一步文字: string | null;
  /** 我能往这个项目记沟通（和项目详情记沟通同一条：负责人或已进组的组员，11-17；只看的上级是 false）。客户页「关联项目」下拉只列这些 */
  能记: boolean;
  /** 能记的在推项目按「最近在跟」的名次（0 最前，同 按最近在跟排）：记沟通框「关联项目」照它排。能记的在推项目不到两个时不给 */
  记序?: number;
  /**
   * 售后回访（11-25，E-283）：这是交付结清的项目、我能在上面记售后回访（项目负责人 / 已进组组员 / 客户负责人，客户不在公海；同 能记售后回访）。
   * 客户页记沟通框「关联项目」另列一组「已交付结清 · 售后回访」只列这些；不给 = 不能
   */
  能记售后?: true;
};
/** 客户页渲染时手上已有的两格（客户负责人、在不在公海），给了就不再查一句 */
export type 售后客户格 = { 客户负责人: string | null; 客户在公海: boolean };
export async function 跟进去处们(me: { id: string; role?: string }, customerId: string, 可见: 可见法 = 看得到的客户, 客?: 售后客户格): Promise<跟进去处[]> {
  const [org, 跳过] = await Promise.all([权限组织(), 视图中跳过()]);
  const 们 = await 看得到的项目们(me, customerId, false, 可见);
  return 带记序(await 下一步教练打码(me.id, 排去处(me, 们, org, await 售后去处(me, customerId, 们, org, 客), 跳过, await 下一步公海客户们(们)), 们), 们);
}

/** 只在能记的在推项目（权限已判）里排名次，列表本身的先后不动；不到两个不用排，也就不查沟通 */
async function 带记序(去处: 跟进去处[], 项目们: { 行: 项目行 }[]): Promise<跟进去处[]> {
  const 更新 = new Map(项目们.map(({ 行 }) => [行.id, 行.updatedAt]));
  const 能记 = 去处.filter((x) => !x.结束 && x.能记).map((x) => ({ id: x.id, updatedAt: 更新.get(x.id)! }));
  if (能记.length < 2) return 去处;
  const 排好 = 按最近在跟排(能记, await 最近在跟们(能记.map((p) => p.id), new Date()));
  const 名次 = new Map(排好.map((p, i) => [p.id, i]));
  return 去处.map((x) => (名次.has(x.id) ? { ...x, 记序: 名次.get(x.id) } : x));
}

/**
 * 售后回访的去处（11-25）：看得到的交付结清项目（主客户是这位的）逐个判我能不能记；我是客户负责人时，
 * 看不到的交付结清项目（企业版项目不跟客户走，别人负责、我没进组）按 id 取全补进来——服务端 可记沟通项目们 同一批。
 * 客户在公海一个都不给。只在有交付结清项目、或我是客户负责人时才多查（不是企业版不查）
 */
async function 售后去处(me: { id: string; role?: string }, customerId: string, 们: { 行: 项目行; 主: boolean }[], org: Awaited<ReturnType<typeof 权限组织>>, 给的?: 售后客户格): Promise<{ 能记: Set<string>; 补: 跟进去处[] }> {
  const 空 = { 能记: new Set<string>(), 补: [] };
  if (!有规矩("跟进") || !org) return 空;
  const 交付 = 们.filter((x) => x.主 && 是交付(x.行.result));
  const 客 = 给的 ?? (交付.length ? await 售后客户(customerId) : null);
  if (!客 || 客.客户在公海) return 空;
  const 谁 = { id: me.id, role: me.role ?? "" };
  const 能记 = new Set(交付.filter((x) => 能记售后回访(谁, { ...x.行, ...客 }, org, x.行.members[0]?.inviteStatus)).map((x) => x.行.id));
  const 补 = (await 补进来的售后项目(me, customerId, new Set(们.map((x) => x.行.id)), org, 客)).map((p): 跟进去处 => ({
    id: p.id, 名: p.name, 主: true, 结束: true, 说明: "已结束", 下一步: null, 下一步墙钟: null, 能改下一步: false, 下一步文字: null, 能记: false, 能记售后: true,
  }));
  return { 能记, 补 };
}

/**
 * 我是客户负责人时、看不到却能记售后回访的交付结清项目（企业版项目不跟客户走：别人负责、我没进组）：按 id 取全、逐个判 能记售后回访。
 * 不是客户负责人、客户在公海 = 空，不查
 */
async function 补进来的售后项目(me: { id: string; role?: string }, customerId: string, 有: Set<string>, org: Awaited<ReturnType<typeof 权限组织>>, 客: 售后客户格): Promise<{ id: string; name: string }[]> {
  if (!org || 客.客户在公海 || 客.客户负责人 !== me.id) return [];
  const 谁 = { id: me.id, role: me.role ?? "" };
  // 和判后售共用一句（after-sale.ts 客户名下交付结清，请求内只查一遍）；最近改的 50 个，同原来 take: 50
  const 看不到的 = (await 客户名下交付结清(customerId)).slice(0, 50);
  return 看不到的.filter((p) => !有.has(p.id) && 能记售后回访(谁, { ...p, ...客 }, org, null));
}

/**
 * 本人记的售后回访（11-25 审查）：客户负责人能在看不到的交付结清项目上记售后回访（补进来的售后项目），记完客户页沟通记录、翻页、重读一条、AI 查询都要看得到——
 * 只多收「这位客户名下、挂在这批项目上、我自己记的、标了售后回访的」，同项目别人记的照旧不出，项目本身也不放开。项目 id → 名称；不是企业版 / 不是客户负责人 = 空。
 * 给了 客 就不再查客户那一句（客户页渲染手上有）
 */
async function 本人售后项目(me: { id: string; role?: string }, customerId: string, 有: Set<string>, 给的?: 售后客户格): Promise<Map<string, string>> {
  if (!有规矩("跟进")) return new Map();
  const [org, 客] = await Promise.all([权限组织(), 给的 ?? 售后客户(customerId)]);
  return new Map((await 补进来的售后项目(me, customerId, 有, org, 客)).map((p) => [p.id, p.name]));
}

/** 汇总里「本人售后」那一段的查询条件：只我记的、标了售后回访的、挂在这几个项目上的 */
const 本人售后条件 = (meId: string, 们: Map<string, string>): Prisma.FollowUpWhereInput[] =>
  们.size ? [{ ownerId: meId, afterSale: true, projectNode: { projectId: { in: [...们.keys()] } } }] : [];

/** 写了下一步的项目，它的客户在不在公海（待办栏的下一步文字打不打码）：关联进来的项目按它自己的客户判；一条都没写就不查 */
const 下一步公海客户们 = (们: { 行: 项目行 }[]): Promise<Set<string>> => 在公海的客户们(们.flatMap(({ 行 }) => (行.nextStepText ? [行.customerId] : [])));

function 排去处(me: { id: string; role?: string }, 项目们: { 行: 项目行; 主: boolean }[], org: Awaited<ReturnType<typeof 权限组织>>, 售后: { 能记: Set<string>; 补: 跟进去处[] } = { 能记: new Set(), 补: [] }, 跳过 = false, 公海们: ReadonlySet<string> = new Set()): 跟进去处[] {
  const 谁 = { id: me.id, role: me.role ?? "" };
  const 行们 = 项目们.map(({ 行, 主 }) => ({
    id: 行.id,
    名: 行.name,
    主,
    结束: !!行.result || !!行.pooledAt,
    说明: 行.result ? ("已结束" as const) : 行.pooledAt ? ("在公海" as const) : null,
    // F-062：老数据北京 00:00 = 只有日期，给有效时刻（当天 08:30），页面不再写「明天 00:00」、今天到期不提前整天标红
    下一步: 下一步有效时刻(行.nextStepAt)?.toISOString() ?? null,
    下一步墙钟: 下一步墙钟(行.nextStepAt),
    // 一页一次「跳过」（调用方 await），行内同步算，不再查库
    能改下一步: !跳过 && 能改项目下一步时间(谁, 行, org),
    下一步文字: 公海文字打码(行.nextStepText, 公海们.has(行.customerId)),
    能记: 能往项目记沟通(谁, 行, org, 行.members[0]?.inviteStatus),
    ...(售后.能记.has(行.id) ? { 能记售后: true as const } : {}),
  }));
  return [...行们.filter((x) => !x.结束), ...行们.filter((x) => x.结束), ...售后.补];
}

/** 和 followHistoryOrder 同一个顺序（occurredAt 倒序、同一刻按 id 倒序；id 按字节比，同 SQLite 的 BINARY） */
function 按时间线顺序(a: { occurredAt: Date; id: string }, b: { occurredAt: Date; id: string }): number {
  return +b.occurredAt - +a.occurredAt || Buffer.compare(Buffer.from(b.id), Buffer.from(a.id));
}

/**
 * 一页：新的在前，游标是不可变的排序边界（同 loadFollowHistory）。
 * 调用方先确认这位客户当前这位看得到（客户页本身就要看得到）。
 */
export async function 客户沟通汇总(me: { id: string; role?: string }, customerId: string, before?: 沟通游标, 可见: 可见法 = 看得到的客户): Promise<汇总页> {
  const 项目们 = await 汇总的项目(me, customerId, 可见);
  return 汇总一页(customerId, 项目们, before, { me, 项目: await 本人售后项目(me, customerId, new Set(项目们.keys())) }, undefined, me);
}

/**
 * 汇总里的一条（客户页改完一条后重读，11-25 复审）：同 客户沟通汇总 那几段、那几格（项目 / 附件 / 已修改 / 本人售后 / 本人可改到），只多一个 id 条件；
 * 不在这位当前看得到的那几段里 = null（客户页就把这条收起）
 */
export async function 客户沟通汇总一条(me: { id: string; role?: string }, customerId: string, id: string, 可见: 可见法 = 看得到的客户): Promise<FollowUpRow | null> {
  const 项目们 = await 汇总的项目(me, customerId, 可见);
  const { rows } = await 汇总一页(customerId, 项目们, undefined, { me, 项目: await 本人售后项目(me, customerId, new Set(项目们.keys())) }, id, me);
  return rows[0] ?? null;
}

/** 沟通汇总那一句顺带问过、确定没有从 人 手里收回过的范围：这些项目上沟通记在的客户和项目本身（T-0804）。项目区读详情拿它省一句 */
export type 问过收回 = { 人: string; 项目: ReadonlySet<string> };

/**
 * 客户页渲染一次要两样（沟通记录第一页 + 「跟进」菜单）：看得到的项目只算一遍（连挂过 = true），
 * 菜单滤掉只从「挂过」来的——和分开调 客户沟通汇总、跟进去处们 结果一样，少算一遍项目（主客户、关联、项目行、客户可见、回避各一句）
 */
export async function 客户页沟通两样(me: { id: string; role?: string }, customerId: string, 可见: 可见法 = 看得到的客户, 客?: 售后客户格): Promise<[汇总页, 跟进去处[], Set<string>, 问过收回?]> {
  const [们, org, 跳过] = await Promise.all([看得到的项目们(me, customerId, true, 可见), 权限组织(), 视图中跳过()]);
  const 菜单 = 们.filter((x) => !x.只挂过);
  const 名表 = 项目名表(们);
  // 售后去处补进来的那批（客户负责人看不到的交付结清项目）顺带给汇总收「本人售后」那一段：不另查
  const 售后 = await 售后去处(me, customerId, 菜单, org, 客);
  const 本人售后 = new Map(售后.补.filter((p) => !名表.has(p.id)).map((p) => [p.id, p.名]));
  // 第三样：这位客户页上我看得到的项目 id（含本人售后那段），客户页滤同事项目上的待办计划用（P-看-12、P-界面-62），不另查库
  const 可见项目 = new Set<string>([...名表.keys(), ...本人售后.keys()]);
  const [{ 页: 汇总, 没收回 }, 去处们] = await Promise.all([
    汇总一页带收回(customerId, 名表, undefined, { me, 项目: 本人售后 }, undefined, me, 客?.客户在公海),
    下一步公海客户们(菜单).then(async (公海们) => 带记序(await 下一步教练打码(me.id, 排去处(me, 菜单, org, 售后, 跳过, 公海们), 菜单), 菜单)),
  ]);
  return [汇总, 去处们, 可见项目, 没收回 ? { 人: me.id, 项目: new Set(名表.keys()) } : undefined];
}

/**
 * 客户页上我看得到的项目 id（含本人售后那段，看得到的就放行，不按角色）：和 客户页沟通两样 第三个返回值同一份，不取沟通汇总。
 * 服务端写计划的挡（plan-project-guard.ts）用，和页面滤同事项目计划同一把尺
 */
export async function 客户页可见项目ids(me: { id: string; role?: string }, customerId: string, 可见: 可见法 = 看得到的客户): Promise<Set<string>> {
  const [们, org] = await Promise.all([看得到的项目们(me, customerId, true, 可见), 权限组织()]);
  const 菜单 = 们.filter((x) => !x.只挂过);
  const 名表 = 项目名表(们);
  // 和 客户页沟通两样 同一写法：不传「客」时按客户取一次，客户负责人才看得到同事交付结清的项目（售后补）
  const 售后 = await 售后去处(me, customerId, 菜单, org, org ? await 售后客户(customerId) : undefined);
  return new Set<string>([...名表.keys(), ...售后.补.filter((p) => !名表.has(p.id)).map((p) => p.id)]);
}

/** 客户列表「最近跟进」那一句最多给多少字（列里一行省略，悬停看全文） */
/** 只给本人记的那批：创建人只读的 + 只因市场下级建过项目才看得到的（T-0527）；不挂项目的老沟通也一样不露 */
const 仅创建或市管 = (ids: readonly string[]) => 仅创建或市管库(defaultClient, ids);
/** 这个请求里「只给本人记的」客户全集（创建人只读 ∪ 只因市场下级建过项目才看得到）：跨客户那一道按它挡 */
const 仅本人记的全集 = async () => {
  const x = await 现在的限定(defaultClient);
  return new Set<string>([...(x.创建人客户?.仅 ?? []), ...(x.市管建仅 ?? [])]);
};
export const 一句字数 = 300;

/**
 * 客户列表这一页取「最近跟进那一条」的查询（员工反馈 2I）：一页一句，不随行数加查询。
 * 只按 customerId 筛、先按 customerId 排，走 (customerId, occurredAt) 索引（同记录页窄名单，tests/perf-85k-indexes.test.ts 钉着）；
 * 不在句子里给 occurredAt 加上下界：带着时间范围 SQLite（没统计信息）改挑 (deletedAt, occurredAt) 把这段时间的跟进全扫一遍再排（试过、计划里钉着）。
 * 「不晚于现在」（同 customers/[id]/actions.ts 重算 lastFollowAt 的口径）在读回来以后滤。这一页没有跟进过的客户不查；都没有 = null
 */
export function 最近一句取法(行们: readonly { id: string; lastFollowAt: Date | null }[]) {
  const 有 = 行们.filter((r) => r.lastFollowAt);
  if (!有.length) return null;
  return {
    where: { customerId: { in: 有.map((r) => r.id) } },
    orderBy: [{ customerId: "asc" as const }, { occurredAt: "desc" as const }, { id: "desc" as const }],
    select: { id: true, customerId: true, ownerId: true, occurredAt: true, content: true, title: true, projectNode: { select: { projectId: true } } },
  } satisfies Prisma.FollowUpFindManyArgs;
}

/**
 * 客户列表「最近跟进」后面那一句（员工反馈 2I，11-17：「最近跟进（时间 + 一句）」）：客户 id → 一句。
 * 时间就是 Customer.lastFollowAt（#307 筛选、排序同一个字段，全量），一句 = 它背后那一条（没删、不晚于现在里最晚的）的内容，空白收拢、截到 一句字数。
 * 内容的可见范围同客户页「沟通记录」（上面 看得到的项目们 / 汇总一页）：按项目滤开着时，那一条挂在我看不到的项目上（不在限定层给的项目里、
 * 露客户 不过、公海里我回避的）就不给这一句——不退回去给更早那条，时间和一句要对得上；挂在这位客户名下删了的项目上照给（客户页也照摆）。
 * 行们只能是这个人看得到的客户（列表这一页）：跟进那句用 看全部，挂项目那一格不让限定层滤成空（滤成空会被当成「没挂项目」露出来）
 */
export async function 列表最近一句们(me: { id: string; role?: string }, 行们: readonly { id: string; lastFollowAt: Date | null }[], 按项目滤: boolean, 可见: 可见法 = 看得到的客户): Promise<Record<string, string>> {
  const 取法 = 最近一句取法(行们);
  if (!取法) return {};
  const 今 = Date.now();
  const 全 = await 看全部(() => prisma.followUp.findMany(取法));
  // 只因创建人身份看得到的客户（E-602 / E-613）：最近那一句是别人记的就不给（只留 lastFollowAt 时间），本人记的给，同市场那条（P-看-20）
  const 仅创建 = await 仅创建或市管(全.map((f) => f.customerId));
  const 最近 = new Map<string, (typeof 全)[number]>();
  // 同号再次录入的系统留痕不续最近跟进（same-number-mark.ts），句子也跳过它，和 lastFollowAt 对得上；读回来再滤，不改句子（计划钉在 perf-85k-indexes）
  for (const f of 全) if (f.occurredAt.getTime() <= 今 && !是同号留痕(f.title) && !最近.has(f.customerId)) 最近.set(f.customerId, f);
  const pids = 按项目滤 ? [...new Set([...最近.values()].flatMap((f) => (f.projectNode ? [f.projectNode.projectId] : [])))] : [];
  const 能看 = new Set<string>();
  const 删了的 = new Map<string, string>();
  if (pids.length) {
    // 限定层给的项目（没删的）；常见情形到这一句就够了，下面三样只在用得上时才查（一页最多多这几句，和行数无关）
    const ps = await prisma.project.findMany({ where: { id: { in: pids } }, select: { id: true, customerId: true, ownerId: true, pooledAt: true } });
    // 这一页的客户本来就是我看得到的（列表那句走的限定层）：主客户是别家的才另判
    const 本页 = new Set(行们.map((r) => r.id));
    const 别家 = [...new Set(ps.map((p) => p.customerId).filter((c) => !本页.has(c)))];
    const 给了 = new Set(ps.map((p) => p.id));
    const 没给 = pids.filter((id) => !给了.has(id));
    const [看得到别家, 回避表, 删] = await Promise.all([
      别家.length ? 可见(别家) : Promise.resolve(new Set<string>()),
      // 回避只管公海里的项目（我回避的公海项目）：这几个都不在公海就不读回避名单
      ps.some((p) => p.pooledAt) ? 回避豁免(me).then((免) => (免 ? ([] as string[]) : 我回避的公海项目(prisma, me.id))) : Promise.resolve([] as string[]),
      // 没给的里面可能是删了的项目（客户页照摆挂在这位名下删了的项目上的沟通）
      没给.length ? 看全部(() => 看已删(() => prisma.project.findMany({ where: { id: { in: 没给 }, deletedAt: { not: null } }, select: { id: true, customerId: true } }))) : Promise.resolve([]),
    ]);
    const 看得到 = new Set([...本页, ...看得到别家]);
    const 回避 = new Set(回避表);
    for (const p of ps) if (露客户(me, p, 看得到) && !回避.has(p.id)) 能看.add(p.id);
    for (const p of 删) 删了的.set(p.id, p.customerId);
  }
  // 市场视角 / 部门市场：最近那一句挂在被遮的项目上（尺同客户页，含回收站里的项目）就不给这一句（P-看-20；时间在 lastFollowAt 里照旧）。不是这两种人不读项目
  const 被遮的 = await 被遮的沟通们(me, [...最近.values()].map((f) => f.id));
  // E-745：有市场角色的人对自己（市场管理含直属下级）创建的客户放开非导入沟通；导入旧跟进保持基线不变
  const 创建人们 = await 市场可全看创建人们(me.id);
  const 全看客 = 创建人们 && 最近.size
    ? new Set((await 分段查([...最近.keys()], (段) => 看全部(() => defaultClient.customerCreator.findMany({ where: { customerId: { in: 段 } }, select: { customerId: true, userId: true } }))))
        .filter((c) => 创建人们.has(c.userId)).map((c) => c.customerId))
    : new Set<string>();
  const 导入集 = 全看客.size
    ? await 是导入旧跟进们([...最近.entries()].filter(([cid]) => 全看客.has(cid)).map(([, f]) => f.id))
    : new Set<string>();
  const 结果: Record<string, string> = {};
  // 公海里的客户：这一句里写的号码打公海码（E-628 三 审查必改 1），先打码再截
  const 底 = await 读沟通底(me.id, [...最近.values()]), 公海们 = 底.公海客户; // 一句取齐：在不在公海、挂的项目、有没有从我手里收回过
  // 同客户页沟通：本人回避期内的不给这一句（T-0804）；客户、项目、或项目的客户在别线公海（T-0766 / T-0803），别人写的不给、自己写的给、打码
  const 给看 = await 别线沟通给看(me, [...最近.values()], 公海们, { 底 });
  for (const [cid, f] of 最近) {
    const 档 = 给看.get(f.id);
    if (收起话(档)) continue;
    const 市场全看 = 全看客.has(cid) && !导入集.has(f.id);
    if (!市场全看) {
      if (被遮的.has(f.id)) continue;
      const 仅 = 仅创建.has(cid);
      if (仅 && f.ownerId !== me.id) continue;
      // 创建人只读那一支：本人记的不再按项目可见滤（项目本来就看不到）
      const pid = 按项目滤 && !仅 ? f.projectNode?.projectId : undefined;
      if (pid && !能看.has(pid) && 删了的.get(pid) !== cid) continue;
    }
    const 句 = 公海文字打码(f.content || f.title, 公海们.has(cid) || !!档?.打码).replace(/\s+/g, " ").trim().slice(0, 一句字数);
    // 只带附件的沟通文字是空的：摘要显示「—」（K-03），不是整格消失
    结果[cid] = 句 || 空值符;
  }
  return 结果;
}

function 非导入条件(非导入ids: readonly string[]): Prisma.FollowUpWhereInput {
  const 是: Prisma.FollowUpWhereInput[] = [];
  for (const 段 of 分片(非导入ids, 400)) 是.push({ id: { in: 段 } });
  return 是.length === 1 ? 是[0] : 是.length ? { OR: 是 } : { id: { in: [] } };
}

/**
 * 这位客户名下的跟进、当前这位能看的那些（审核 11-18 权限 P1-5，P-看-12）：给按客户直接读跟进的老接口（翻页、重读一条、挑客户近况、临战简报）用，
 * 同 汇总一页 这位客户那一句——不挂项目的 + 挂在我看得到的项目上的 + 挂在这位名下删了的项目上的。
 * 不是企业版只用项目 = null（不滤，照原样）
 */
export async function 客户跟进可见条件(me: { id: string; role?: string }, customerId: string, 可见: 可见法 = 看得到的客户): Promise<Prisma.FollowUpWhereInput | null> {
  if (!(await 企业版只用项目())) return null;
  const 市场全看 = await 是市场创建全看客户(me.id, customerId);
  const 非导入ids = 市场全看 ? await 客户非导入跟进ids(customerId) : [];
  // 只给本人记的客户（创建人只读 E-602、只因市场下级建过项目才看得到 T-0527）：同 汇总一页，只剩本人记的，市场创建全看的非导入那段照 OR 上去
  if ((await 仅创建或市管([customerId])).size > 0) {
    const 本人: Prisma.FollowUpWhereInput = { ownerId: me.id };
    return 非导入ids.length ? { OR: [非导入条件(非导入ids), 本人] } : 本人;
  }
  const [项目们, 删了的] = await Promise.all([
    汇总的项目(me, customerId, 可见),
    看全部(() => 看已删(() => prisma.project.findMany({ where: { customerId, deletedAt: { not: null } }, select: { id: true }, take: 项目上限 }))),
  ]);
  const 这位的项目 = [...项目们.keys(), ...删了的.map((p) => p.id)];
  // 本人记的售后回访（11-25 审查）：同 汇总一页 那一段，AI 查询、重读一条、挑客户近况也看得到
  const 本人项目们 = await 本人售后项目(me, customerId, new Set(项目们.keys()));
  const 本人 = 本人售后条件(me.id, 本人项目们);
  const 段们: Prisma.FollowUpWhereInput[] = [{ projectNode: null }, ...(这位的项目.length ? [{ projectNode: { projectId: { in: 这位的项目 } } }] : []), ...本人];
  const 并 = 段们.length === 1 ? 段们[0] : { OR: 段们 };
  // 市场成员看已分给销售的客户：已分出去的项目上的沟通不给（P-看-20，不分谁记的），翻页、重读一条、AI 查近况、挑客户近况都过这一道
  const 被遮 = await 被遮沟通条件(me, [...这位的项目, ...本人项目们.keys()]);
  const 基线 = 被遮 ? { AND: [并, { NOT: 被遮 }] } : 并;
  if (!市场全看 || !非导入ids.length) return 基线;
  return { OR: [非导入条件(非导入ids), 基线] };
}

/**
 * 跨客户版的 客户跟进可见条件（首页 AI search_followups 跨人搜）：同样三段并起来，只是不按一位客户枚举项目，改成写进 where 的项目条件——
 *   不挂项目的；挂在我看得到的项目上的（限定层读项目那一句 项目读条件 + 露客户：客户我看得到、或不在公海且我是负责人 + 公海里我回避的不算，
 *   和 看得到的项目们 逐个过的是同一把尺）；挂在删了的项目上的（单客户版只认这位名下删了的，这里认不出「同一位」，跟进本身的客户仍过限定层）；
 *   本人记的售后回访（单客户版还只认我能补记售后的那几个项目，这里放宽到本人记的全部——是我自己写的内容，不是同事的）。
 * 不是企业版只用项目 = null（不滤，照原样）
 */
export async function 跨客户跟进可见条件(me: { id: string; role?: string }): Promise<Prisma.FollowUpWhereInput | null> {
  if (!(await 企业版只用项目())) return null;
  const [项目读, 客户读, 回避] = await Promise.all([
    项目读条件(defaultClient),
    客户读条件(defaultClient),
    // F-057：回避名单不塞 notIn（上千个过 SQLite 参数上限，P2029），用有界条件（名单长了退回按关联写）
    回避豁免(me).then((免) => (免 ? null : 不回避条件(prisma, me.id))),
  ]);
  // 总管理、系统管理员：项目读、客户读都没限定、没有要回避的 → 不加任何过滤（调用方按 null = 不滤处理）
  // 市场成员看已分给销售的沟通（P-看-20）：已分出去的项目上的不给，AI 跨客户搜沟通同一道
  const 被遮 = await 被遮沟通条件宽(me.id);
  const 仅 = await 仅本人记的全集();
  if (!项目读 && !客户读 && !回避 && !被遮 && !仅.size) return null;
  const 看得到的项目: Prisma.ProjectWhereInput = { AND: [
    ...(项目读 ? [项目读 as Prisma.ProjectWhereInput] : []),
    { OR: [{ customer: { AND: [...(客户读 ? [客户读 as Prisma.CustomerWhereInput] : []), { deletedAt: null }] } }, { pooledAt: null, ownerId: me.id }] },
    ...(回避 ? [回避] : []),
  ] };
  const 可见: Prisma.FollowUpWhereInput = { OR: [
    { projectNode: null },
    { projectNode: { project: 看得到的项目 } },
    { projectNode: { project: { deletedAt: { not: null } } } },
    // 本人售后回访也过公海回避（C-01，同单客户版：项目进公海、我是原负责人时整段不给）
    { ownerId: me.id, afterSale: true, projectNode: 回避 ? { project: 回避 } : { isNot: null } },
  ] };
  // 只给本人记的客户：这些客户名下只剩本人记的（不挂项目的老沟通、别人挂在项目上的都不给）；集合按 400 一片切
  const 仅段们: Prisma.FollowUpWhereInput[] = [];
  for (const 段 of 分片([...仅], 400)) 仅段们.push({ customerId: { in: 段 } });
  const 只本人: Prisma.FollowUpWhereInput | null = 仅.size ? { OR: [{ ownerId: me.id }, { NOT: { OR: 仅段们 } }] } : null;
  const 基线 = { AND: [可见, ...(被遮 ? [{ NOT: 被遮 }] : []), ...(只本人 ? [只本人] : [])] };
  const 创建人们 = await 市场可全看创建人们(me.id);
  if (!创建人们) return 基线;
  const 非导入ids = await 创建人们客户非导入跟进ids([...创建人们]);
  if (!非导入ids.length) return 基线;
  return { OR: [非导入条件(非导入ids), 基线] };
}

/** 汇总一页内 + 按档收：项目在别线公海时别人写的不给正文（T-0759），本人回避期内的收起（T-0804） */
const 汇总一页 = async (...a: Parameters<typeof 汇总一页内>): Promise<汇总页> => (await 汇总一页带收回(...a)).页;
const 汇总一页带收回 = async (...a: Parameters<typeof 汇总一页内>): Promise<{ 页: 汇总页; 没收回: boolean }> => {
  // 汇总按档收 要按上传人滤，所以 汇总一页内 留着上传人 id，到这里才去掉，不下发浏览器
  const { 记在哪, 没收回, ...r } = await 汇总一页内(...a);
  return { 没收回: 没收回 === true, 页: { ...r, rows: (await 汇总按档收(a[5], r.rows, a[0], 记在哪, 没收回)).map((f) => (f.附件 ? { ...f, 附件: f.附件.map(({ 传的人: _, ...x }) => x) } : f)) } };
};

/**
 * 本人售后：本人记的售后回访那一段（本人售后项目）——收进这位客户那一句；这几条标 本人售后（客户页这条能传截图 / 录音、项目名不做链接，项目页我进不去），
 * 30 分钟内的再给 本人可改到（客户页这条摆「修改」，服务端 saveFollowUp 照 本人限时改挡 核）
 */
async function 汇总一页内(customerId: string, 项目们: Map<string, string>, before?: 沟通游标, 本人售后?: { me: { id: string }; 项目: Map<string, string> }, 只这条?: string, 我?: { id: string; role?: string }, 本客户在公海?: boolean): Promise<汇总页 & { 记在哪?: Map<string, string>; 没收回?: boolean }> {
  // 只因创建人身份看得到的客户（E-602 / F-058，E-613）：沟通按记录人分，同市场那条（P-看-20）——本人记的给正文和本人的截图（不论挂在哪个项目、挂没挂项目），
  // 别人记的只给条数和最近一次时间（走 被遮 那一格）；名单过上限退回关联条件时 仅 照样是全的，判定同一份。没带 我 = 不知道是谁，什么都不给
  const 仅创建 = (await 仅创建或市管([customerId])).size > 0;
  const 市场全看 = 我 ? await 是市场创建全看客户(我.id, customerId) : false;
  if (仅创建 && !我) return { rows: [], hasMore: false };
  const 非导入ids = 市场全看 ? await 客户非导入跟进ids(customerId) : [];
  const 非导入集 = new Set(非导入ids);
  const ids = 仅创建 ? [] : [...项目们.keys()];
  /*
    这位客户名下进了回收站的项目：挂在上面、记在这位客户名下的沟通照旧留在客户下（删项目时就是这么说的），
    和客户本身的老跟进一样摆，不标项目（11-03 C2-2：原来一起藏了，客户页「还没有沟通记录」，删客户预检却数得到）
  */
  const 删了的 = 仅创建 ? [] : (await 看全部(() => 看已删(() => prisma.project.findMany({ where: { customerId, deletedAt: { not: null } }, select: { id: true }, take: 项目上限 })))).map((p) => p.id);
  /*
    收的是三段的并：这位客户不挂项目的、挂在 ids 上的（可能记在别的客户名下）、这位客户名下挂在 删了的 上的。
    按「记在哪位客户名下」拆成几句、各取一页再在这里合（8.5 万客户提速第三轮，11-14）：三段 OR 在一句里时，
    条件跨了 FollowUpProject 那张表，SQLite 用不上 customerId 的索引，改顺 (deletedAt, occurredAt) 把 25 万条跟进倒着扫、边扫边挑，
    这位客户没几条时要扫完整表（单句 95 ms，压测 p95 712 ms）。每句都带 customerId = ? 就走 (customerId, occurredAt)（0.1 ms）。
    每句各取 汇总每页 + 1 条，合起来再按同一个顺序截：全局前 n 条一定在各句的前 n 条里，所以页和 hasMore 跟原来一句时一样。
    别的客户：只能是挂在 ids 上的那几条的客户，先从 FollowUpProject 出发查出来（只多不少就行，每句自己还带着项目条件）
  */
  const 游标: Prisma.FollowUpWhereInput[] = [...(before ? [{ OR: [
    { occurredAt: { lt: new Date(before.occurredAt) } },
    { occurredAt: new Date(before.occurredAt), id: { lt: before.id } },
  ] }] : []), ...(只这条 ? [{ id: 只这条 }] : [])];
  const 这位的项目 = [...ids, ...删了的];
  // 顺带问这些客户、项目上有没有从我手里收回过（T-0804）：没有就不用再判回避，不多一句。市场全看、创建人只读时行会超出这批项目，不顺带、另判
  const 挂 = ids.length ? await 挂项目的客户们(ids, 我 && !仅创建 && !市场全看 ? { 人: 我.id, 客户: customerId, 项目: [...这位的项目, ...(本人售后?.项目.keys() ?? [])] } : null) : { 客户们: [], 没收回: false };
  const 别的客户 = 挂.客户们.filter((c) => c !== customerId);
  // 被遮的项目（P-看-20，尺 = 项目详情进不去）：先判出项目 id 再按 id 列表查，不在 where 里挂跨表子查询（85k 级每句多 35–60 ms）
  const 被遮 = 仅创建 ? { ownerId: { not: 我!.id } } satisfies Prisma.FollowUpWhereInput : 我 ? await 被遮沟通条件(我, [...这位的项目, ...(本人售后?.项目.keys() ?? [])]) : null;
  const 一位 = (c: string, 条件: Prisma.FollowUpWhereInput, 遮: Prisma.FollowUpWhereInput | null = 被遮) => 看全部(() => prisma.followUp.findMany({
    where: { AND: [{ customerId: c }, 条件, ...游标, ...(遮 ? [{ NOT: 遮 }] : [])] },
    orderBy: followHistoryOrder, take: 汇总每页 + 1,
    include: { ...followHistoryInclude, projectNode: { select: { projectId: true, node: true } } },
  }));
  const 本人们 = 本人售后?.项目 ?? new Map<string, string>();
  const 这位段们: Prisma.FollowUpWhereInput[] = 仅创建 ? [{ ownerId: 我!.id }] : [{ projectNode: null }, ...(这位的项目.length ? [{ projectNode: { projectId: { in: 这位的项目 } } }] : []), ...(本人售后 ? 本人售后条件(本人售后.me.id, 本人们) : [])];
  const 基线段 = 这位段们.length === 1 ? 这位段们[0] : { OR: 这位段们 };
  let 这位条件 = 基线段;
  let 这位遮 = 被遮;
  if (市场全看 && 非导入ids.length) {
    这位遮 = null;
    const 基线可见 = 被遮 ? { AND: [基线段, { NOT: 被遮 }] } : 基线段;
    这位条件 = { OR: [非导入条件(非导入ids), 基线可见] };
  }
  const 各句 = await Promise.all([
    一位(customerId, 这位条件, 这位遮),
    ...别的客户.map((c) => 一位(c, { projectNode: { projectId: { in: ids } } })),
  ]);
  const rows = 各句.length === 1 ? 各句[0] : 各句.flat().sort(按时间线顺序).slice(0, 汇总每页 + 1);
  const 页 = rows.slice(0, 汇总每页);
  // 公海里的客户名下的记录：内容里写的号码打公海码（E-628 三 审查必改 1）；按记在哪位客户名下认，关联项目带进来的别家记录也按它自己的
  // 调用方（客户页）已经读过这位客户在不在公海就不再查她那一份，只点名别家的（少一句 SQL）
  const 要问的 = [...new Set(页.map((f) => f.customerId))].filter((x) => 本客户在公海 === undefined || x !== customerId);
  const 公海们 = 要问的.length ? await 在公海的客户们(要问的) : new Set<string>();
  if (本客户在公海) 公海们.add(customerId);
  // 被遮的那几条（P-看-20）只数个数和最近一次时间：整位客户一份，第一页给（翻页、重读一条不带）；查询条件里已经把它们挡在 rows 外
  // E-745：市场成员对自己（市场管理含直属下级）创建的客户不显示被遮条数
  const 摘要 = !市场全看 && 被遮 && !before && !只这条
    ? await 看全部(() => prisma.followUp.aggregate({
        where: { AND: [{ customerId: { in: [customerId, ...别的客户] } }, 被遮, ...(仅创建 ? [] : [{ projectNode: { projectId: { in: 这位的项目 } } }])] },
        _count: { _all: true }, _max: { occurredAt: true },
      }))
    : null;
  // 删了的项目不标（上面的 删了的）
  const 项目of = (f: (typeof 页)[number]) => (f.projectNode && (项目们.has(f.projectNode.projectId) || 是本人售后(f)) ? f.projectNode.projectId : null);
  // 只能是这位客户名下、我记的售后回访（查询条件就是这么收的），这里再按同样几格认一遍
  const 是本人售后 = (f: (typeof 页)[number]) => !!f.projectNode && 本人们.has(f.projectNode.projectId) && !项目们.has(f.projectNode.projectId)
    && f.customerId === customerId && f.afterSale && !!本人售后 && f.ownerId === 本人售后.me.id;
  /*
    「已修改」小字（11-19 记录人 30 分钟内能改）：这一页一句留痕。
    沟通上的截图、录音（F-047）：只给挂在 项目们 上的那几条——项目们 就是限定层 + 露客户 + 公海回避滤过的，和附件接口 认沟通 → 认项目看 同一把尺；
    不挂项目的、挂在删了的项目上的，接口本来就不给看，这里也不带。这一页一句（IN），没有挂项目的就不查
  */
  /*
    只给记在这位客户名下的（审查建议 1）：附件接口 认沟通 用带限定的 followUp 查，还要求「沟通记在哪位客户名下、我也看得到那位」；
    别的客户名下那几条（关联项目带进来的）不一定过得了，带了会是点不开的破图，所以不带
  */
  // 创建人只读那一支：本人记的、挂了项目的就带（项目本身看不到，附件接口认沟通 同一道只认记录人）
  // 挂在回收站项目 / 项目公海里的不带图（附件接口 认沟通 同一道 404）；正文照给（同市场那支：本人记的不遮）
  const 创建人可带图项目 = 仅创建 && (!市场全看 || 页.some((f) => !非导入集.has(f.id) && f.projectNode)) && 页.some((f) => f.projectNode)
    ? new Set((await 看全部(() => prisma.project.findMany({ where: { id: { in: [...new Set(页.flatMap((f) => (f.projectNode ? [f.projectNode.projectId] : [])))] }, deletedAt: null, pooledAt: null }, select: { id: true } }))).map((p) => p.id))
    : new Set<string>();
  const 全看额外项目 = 市场全看
    ? [...new Set(页.filter((f) => f.customerId === customerId && 非导入集.has(f.id) && f.projectNode && !项目们.has(f.projectNode.projectId)).map((f) => f.projectNode!.projectId))]
    : [];
  const 全看可带图项目 = 全看额外项目.length
    ? new Set((await 分段查(全看额外项目, (段) => 看全部(() => prisma.project.findMany({ where: { id: { in: 段 }, deletedAt: null, pooledAt: null }, select: { id: true } })))).map((p) => p.id))
    : new Set<string>();
  const 带附件 = (f: (typeof 页)[number]) => {
    if (f.customerId !== customerId) return false;
    if (市场全看 && 非导入集.has(f.id)) {
      return !!f.projectNode && (!!项目of(f) || 全看可带图项目.has(f.projectNode.projectId));
    }
    return 仅创建 ? !!f.projectNode && 创建人可带图项目.has(f.projectNode.projectId) : !!项目of(f);
  };
  const 挂项目的 = 页.filter(带附件).map((f) => f.id);
  // 本人售后那几条里 30 分钟内的（本人限时改，follow-perm.ts）：沟通类型、不是导入 / 系统留痕；没有就不查
  const 现在 = new Date();
  const 限时候选 = 本人售后 ? 页.filter((f) => 是本人售后(f) && 要挂项目的类型(f.type) && 本人限时可改of(本人售后.me, f, 现在)) : [];
  const 删权组织 = 挂项目的.length ? await 权限组织() : null;
  const [改过的, 附件表, 系统的, 标] = await Promise.all([
    改过的沟通们(页.map((f) => f.id)),
    挂项目的.length ? 沟通附件们(prisma, 挂项目的) : Promise.resolve(new Map<string, 附件[]>()),
    限时候选.length ? 系统记的沟通们(限时候选) : Promise.resolve(new Set<string>()),
    沟通标记们(页),
  ]);
  const 可改到 = new Map(限时候选.filter((f) => !系统的.has(f.id)).map((f) => [f.id, 本人可改到(f.createdAt).toISOString()]));
  const 录音开 = await 沟通录音开着();
  return {
    rows: 页.map((f) => {
      const pid = 项目of(f);
      const 行 = serializeFollowHistory(f, 公海们.has(f.customerId));
      // 删权同项目详情一套（P-删-11：上传人本人 30 分钟内、系统管理员任何时候）；上传人 id 只在服务端算权用，算完由外层 汇总一页 去掉，不下发浏览器
      const 附 = 带附件(f) ? 附件名公海码(附件表.get(f.id) ?? [], 公海们.has(f.customerId)).map((a) => ({ ...附件带删权(我 ?? null, 删权组织, a), 传的人: a.传的人 })) : undefined;
      // 别的客户名下的记录（关联项目的）：商机是那家客户的，不在这里露
      const 本人 = 是本人售后(f);
      return {
        ...行, opportunity: f.customerId === customerId ? 行.opportunity : null, 项目: pid ? { id: pid, 名: 项目们.get(pid) ?? 本人们.get(pid) ?? "" } : null, ...(pid ? { node: f.projectNode!.node } : {}),
        ...(改过的.has(f.id) ? { 已修改: true } : {}), ...标记字段(标, f.id), ...(附?.length ? { 附件: 附 } : {}),
        ...(本人 ? { 本人售后: true as const } : {}), ...(录音开 && f.ownerId === 我?.id ? { 可挂录音: true as const } : {}), ...(可改到.has(f.id) ? { 本人可改到: 可改到.get(f.id)! } : {}),
      };
    }),
    hasMore: rows.length > 汇总每页, 记在哪: new Map(页.map((f) => [f.id, f.customerId])), 没收回: 挂.没收回,
    ...(摘要?._count._all && 摘要._max.occurredAt ? { 被遮: { 条数: 摘要._count._all, 最近: 摘要._max.occurredAt.toISOString(), ...(仅创建 ? { 创建人: true as const } : {}) } } : {}),
  };
}
