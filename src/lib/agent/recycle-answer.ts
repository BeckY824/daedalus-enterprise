/**
 * 首页 AI 答「几天内回公海」「还有几天被收回」（1214A-ai3）：给 search_customers 用，不另写算法。
 *
 * 回收日、剩余天数一律来自客户列表那一格用的 三态标们（lib/enterprise/tri-state-list.ts：钟上存的最早进公海日，没存的按提醒次数排），
 * 所以和页面「N 天后进公海」同一个数；可见范围 = search_customers 已经算好的 where（和客户页同一套限定层），这里不放宽。
 * 「即将回收」（待回收且没被挡）有回收日；沉睡待定的按现在的动静推出最早进公海日（沉睡进公海们，用算三态那套节点，1215A-31），
 * 名下有同事在推的会被暂缓、不给日期；暂缓待收、不计时、驻场暂缓、已在公海、三态没开的，答法写在 说明 里，不给数字。
 * 天数按北京日历日：今天由调用方注入（默认 beijingDay(new Date())，测试用固定时钟）。
 */
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { beijingDay } from "@/lib/business-clock";
import { 分段查 } from "@/lib/sql-chunk";
import { 生效组织规则 } from "@/lib/project/org-rules-store";
import { 加天, 三态扫过键, 扫过的是这份规则 } from "@/lib/enterprise/tri-state";
import { getSetting } from "@/lib/settings";
import { 三态界面开着, 三态标们, 沉睡最少还要天, 沉睡进公海们, type 沉睡进公海 } from "@/lib/enterprise/tri-state-list";
import { 三态叫法, 三态标说明, type 三态标 } from "@/lib/enterprise/tri-state-label";

/** 一次最多核多少位「即将回收」的客户（超了照实说被截断，不假装数全） */
const 回收候选上限 = 3000;
/** 答案里最多列几行（同 search_customers 的 30） */
const 回收列出上限 = 30;

type 回收答 = {
  /** 正常跟进 / 沉睡待定 / 即将回收 / 暂缓待收 / 不计时 / 驻场暂缓 / 已在公海 / 没开客户回收 */
  状态: string;
  /** 即将回收、沉睡待定（没被挡的）才有，YYYY-MM-DD（北京日）；已到天数、等提醒发够的没有确切日期，不编 */
  回收日: string | null;
  /** 即将回收、沉睡待定（没被挡的）才有，≥0 的整数 */
  剩余天数: number | null;
  说明: string;
};

const 回收没开答: 回收答 = { 状态: "没开客户回收", 回收日: null, 剩余天数: null, 说明: "这家没开客户回收，客户不会按时间自动进公海，没有回收日" };

/** 一位客户的答案：标 = 三态标们 给的（活跃、公海的没有）；无效客户不计时、没有钟，不能说成「正常跟进」 */
function 回收答之(标: 三态标 | undefined, 在公海: boolean, 今天: string, 无效 = false, 沉睡?: 沉睡进公海): 回收答 {
  if (在公海) return { 状态: "已在公海", 回收日: null, 剩余天数: null, 说明: "已经在公海里，没有回收倒计时" };
  if (无效) return { 状态: "无效客户", 回收日: null, 剩余天数: null, 说明: "无效客户：不计回收时间，没有回收日" };
  if (!标) return { 状态: 三态叫法.活跃, 回收日: null, 剩余天数: null, 说明: `${三态叫法.活跃}：还没进入回收倒计时，没有回收日` };
  if (标.态 === "待回收") {
    const n = 标.几天后进公海;
    if (n === undefined) return { 状态: 三态叫法.待回收, 回收日: null, 剩余天数: null, 说明: 三态标说明(标) };
    if (n > 0) return { 状态: 三态叫法.待回收, 回收日: 加天(今天, n), 剩余天数: n, 说明: 三态标说明(标) };
    return { 状态: 三态叫法.待回收, 回收日: null, 剩余天数: 0, 说明: 三态标说明(标) };
  }
  if (标.态 === "沉睡") {
    if (!沉睡) return { 状态: 三态叫法.沉睡, 回收日: null, 剩余天数: null, 说明: "沉睡待定：还没到即将回收，暂时算不出回收日" };
    if (沉睡.被挡) return { 状态: 三态叫法.沉睡, 回收日: null, 剩余天数: null, 说明: "沉睡待定：名下有同事在推的项目，到期会先暂缓回收、等条线总管理裁决，没有回收日" };
    const [, 月, 日] = /^\d+-(\d+)-(\d+)$/.exec(沉睡.最早进公海日) ?? [];
    return { 状态: 三态叫法.沉睡, 回收日: 沉睡.最早进公海日, 剩余天数: Math.max(0, 沉睡.几天后进公海), 说明: `沉睡待定：再没有有效沟通，最早 ${Number(月)} 月 ${Number(日)} 日进公海` };
  }
  if (标.态 === "暂缓回收中") return { 状态: 三态叫法.暂缓回收中, 回收日: null, 剩余天数: null, 说明: "暂缓待收：先不回收，等条线总管理裁决，没有回收日" };
  return { 状态: 标.态, 回收日: null, 剩余天数: null, 说明: 三态标说明(标) };
}

type 行 = { id: string; salesOwnerId?: string | null; 在公海?: boolean };

/** 这些客户的标（一段 500 位，同客户页一页一次查的做法，分段拼起来）；三态没开 = 开 false */
async function 回收标们(行们: readonly 行[], 今天: string = beijingDay(new Date())): Promise<{ 开: boolean; 标: Record<string, 三态标>; 沉睡: Record<string, 沉睡进公海> }> {
  if (!(await 三态界面开着())) return { 开: false, 标: {}, 沉睡: {} };
  const 规则 = (await 生效组织规则()).三态;
  const 对 = await 分段查(行们.filter((r) => !r.在公海), async (段) => Object.entries(await 三态标们(段.map((r) => ({ id: r.id, salesOwnerId: r.salesOwnerId ?? undefined, 在公海: false })), 规则, 今天)));
  const 标 = Object.fromEntries(对);
  // 沉睡待定的再排最早进公海日（三态标们 排掉了市场成员、驻场暂缓、公海的，这里只剩真在计时的沉睡客户）
  const 睡们 = 行们.filter((r) => 标[r.id]?.态 === "沉睡");
  const 沉睡 = Object.assign({}, ...(await 分段查(睡们, async (段) => [await 沉睡进公海们(段.map((r) => ({ id: r.id, salesOwnerId: r.salesOwnerId ?? undefined })), 规则, 今天)])));
  return { 开: true, 标, 沉睡 };
}

export type 回收匹配 = { 开: boolean; 匹配: { id: string; salesOwnerId: string | null; 剩余天数: number; 回收日: string | null }[]; 截断: boolean; 上限: number };

/**
 * 「N 天内回公海」：在 where（search_customers 已按可见范围和别的条件算好的）里，找即将回收（待回收、没被挡）、
 * 按列表同一个算法剩余 ≤ N 天的客户，按剩余天数从近到远排。N 不给 = 全部即将回收的（只排序、计数）。
 * 剩余 0 = 已到进公海的天数、等提醒发够（页面写「马上进公海」），算在任何 N 里。
 * 已在公海的不算（手动放回公海、夜扫还没改钟的，钟上仍写待回收）。
 * 候选超过 上限 位：按钟上存的最早进公海日从早到晚取（没存日期的老钟排最前，库里升序空值在前），
 * 照实说被截断；老钟太多时「最近的」仍不一定都在内，所以只说「至少这么多」。上限可注入（测试用小数）。
 * 最多批 > 1（首页卡和客户列表的 3 天筛选用，1215A-16）：按编号一批 上限 位分批算，最多 最多批 批，不再悄悄少算；超出最多批才算截断
 */
export async function 回收匹配们(where: Prisma.CustomerWhereInput, 天内: number | null, 今天: string = beijingDay(new Date()), 上限: number = 回收候选上限, 最多批 = 1): Promise<回收匹配> {
  if (!(await 三态界面开着())) return { 开: false, 匹配: [], 截断: false, 上限 };
  // 库里先把日子筛掉（1215A-16，一万客户不全量取）：钟上存了最早进公海日、又是按现在这份规则存的（同 三态标们 的 读存的），
  // 剩余天数 = 差天(今天, 存的日)，≤ N 等价于 存的日 ≤ 今天 + N；没存日期的老钟、规则白天改过的不能只看日期，留给下面逐个算
  const 存的算数 = 天内 !== null && 扫过的是这份规则(await getSetting<string>(三态扫过键), (await 生效组织规则()).三态);
  const 日筛: Prisma.CustomerWhereInput[] = 存的算数 && 天内 !== null ? [{ entClock: { is: { OR: [{ poolDueDay: null }, { poolDueDay: { lte: 加天(今天, 天内) } }] } } }] : [];
  const 待回收们: Prisma.CustomerWhereInput = { AND: [{ entClock: { is: { state: "待回收", blocked: false } } }, ...日筛] };
  // 沉睡待定的也算（1215A-31）：问了天数才算；最早进公海日不会早于 进入日 + 两套里最短的「沉睡到进公海」天数，≤ N 要求 进入日 ≤ 今天 + N − 这个数，库里先按它压小，再逐个按算三态那套排
  const 睡们: Prisma.CustomerWhereInput | null = 天内 === null ? null : { entClock: { is: { state: "沉睡", enteredDay: { lte: 加天(今天, 天内 - 沉睡最少还要天((await 生效组织规则()).三态)) } } } };
  // 无效客户不计时（钟停在原状态不再更新），不算
  const 条件: Prisma.CustomerWhereInput = { AND: [where, { pool: { is: null } }, { poolInvalidAt: null }, 睡们 ? { OR: [待回收们, 睡们] } : 待回收们] };
  let 截断: boolean;
  const 核: { id: string; salesOwnerId: string | null }[] = [];
  if (最多批 <= 1) {
    const 候选 = await prisma.customer.findMany({ where: 条件, select: { id: true, salesOwnerId: true }, orderBy: [{ entClock: { poolDueDay: "asc" } }, { id: "asc" }], take: 上限 + 1 });
    截断 = 候选.length > 上限;
    核.push(...(截断 ? 候选.slice(0, 上限) : 候选));
  } else {
    // 分批：按编号排、游标往后翻，每批 上限 位；够 最多批 批还有剩 = 截断
    let 游标: string | undefined;
    截断 = false;
    for (let 批 = 0; ; 批++) {
      const 一批 = await prisma.customer.findMany({ where: 条件, select: { id: true, salesOwnerId: true }, orderBy: { id: "asc" }, take: 上限, ...(游标 ? { cursor: { id: 游标 }, skip: 1 } : {}) });
      核.push(...一批);
      if (一批.length < 上限) break;
      游标 = 一批[一批.length - 1].id;
      if (批 + 1 >= 最多批) { 截断 = (await prisma.customer.findFirst({ where: { AND: [条件, { id: { gt: 游标 } }] }, select: { id: true } })) !== null; break; }
    }
  }
  const 标们: Record<string, 三态标> = {};
  const 睡的: Record<string, 沉睡进公海> = {};
  for (let i = 0; i < 核.length; i += 上限) {
    const { 标, 沉睡 } = await 回收标们(核.slice(i, i + 上限).map((r) => ({ id: r.id, salesOwnerId: r.salesOwnerId, 在公海: false })), 今天);
    Object.assign(标们, 标);
    Object.assign(睡的, 沉睡);
  }
  const 匹配 = 核.flatMap((r) => {
    const 答 = 回收答之(标们[r.id], false, 今天, false, 睡的[r.id]);
    if ((答.状态 !== 三态叫法.待回收 && 答.状态 !== 三态叫法.沉睡) || 答.剩余天数 === null) return [];
    if (天内 !== null && 答.剩余天数 > 天内) return [];
    return [{ id: r.id, salesOwnerId: r.salesOwnerId, 剩余天数: 答.剩余天数, 回收日: 答.回收日 }];
  });
  匹配.sort((a, b) => a.剩余天数 - b.剩余天数 || (a.id < b.id ? -1 : 1));
  return { 开: true, 匹配, 截断, 上限 };
}

/** 认入参：recycleWithinDays 0–3650 的整数；不是数字 / 越界 = 无效 */
export function 认回收天内(v: unknown): number | null | "无效" {
  if (v === undefined || v === null || v === "") return null;
  const n = typeof v === "number" ? v : /^\d{1,4}$/.test(String(v).trim()) ? Number(String(v).trim()) : NaN;
  return Number.isInteger(n) && n >= 0 && n <= 3650 ? n : "无效";
}

/** 这次是不是在问回收（recycleWithinDays 给了合法天数，或 recycleSort=true）；null / 空串当没给 */
export const 问回收吗 = (args: Record<string, unknown>): boolean => args.recycleSort === true || typeof 认回收天内(args.recycleWithinDays) === "number";
/** 在公海页问回收、又没明说范围：按「我负责的」（公海里的客户本来就没有倒计时，默认查公海必是 0），页面上的筛选也不带 */
export const 公海页回收默认我的 = (args: Record<string, unknown>, 页面: string | undefined): boolean =>
  页面 === "公海" && 问回收吗(args) && !(args.mine === true || args.scope === "mine" || args.scope === "team" || args.scope === "pool");

/** 取前几位的 id（答案里最多列 回收列出上限 位） */
export const 回收前几位 = (r: 回收匹配): string[] => r.匹配.slice(0, 回收列出上限).map((m) => m.id);
/** 把按 id 取回来的行（顺序不定）按匹配的顺序排好 */
export const 回收排好 = <T extends { id: string }>(r: 回收匹配, 行们: T[]): T[] => 回收前几位(r).flatMap((id) => 行们.filter((f) => f.id === id));

/**
 * search_customers 收尾：给每行补「回收」一栏（三态开着才补，没开不往每行加字）；问回收的再补 回收口径，
 * 并返回要接在 summary 里的一句话（没开 / 被截断才有，否则空串）
 */
export async function 回收收尾(
  data: Record<string, unknown> & { customers?: unknown },
  行们: readonly { id: string; salesOwnerId: string | null; pool?: unknown; poolInvalidAt?: Date | null }[],
  问回收: boolean,
  匹配: 回收匹配 | null,
  天内: number | null,
  今天: string,
): Promise<string> {
  const 标 = 行们.length || 问回收 ? await 回收标们(行们.map((r) => ({ id: r.id, salesOwnerId: r.salesOwnerId, 在公海: !!r.pool })), 今天) : { 开: false, 标: {} as Record<string, 三态标>, 沉睡: {} as Record<string, 沉睡进公海> };
  if (标.开) {
    const 在 = new Map(行们.map((r) => [r.id, r]));
    for (const c of (data.customers ?? []) as { id: string; 回收?: 回收答 }[]) { const r = 在.get(c.id); c.回收 = 回收答之(标.标[c.id], !!r?.pool, 今天, !!r?.poolInvalidAt, 标.沉睡[c.id]); }
  }
  if (!问回收) return "";
  // 说明放在 customers 之前：模型只看得到 data 的前 12000 字，口径和截断说明不能排在长长的客户行后面被切掉
  const 客户们 = data.customers;
  delete data.customers;
  Object.assign(data, {
    ...(标.开 && 匹配?.截断 ? { 回收已截断: `即将回收的客户太多，只核了到期靠前的 ${匹配.上限} 位（按钟上存的最早进公海日从早到晚取），total 和名单至少这么多；最近的不一定都在内，回答要说明数字可能偏少` } : {}),
    回收口径: !标.开 ? 回收没开答.说明 : `即将回收 = 客户回收开着、客户进入「即将回收」且没被暂缓、不在公海；回收日和剩余天数按北京日历日、和客户列表「N 天后进公海」同一算法；剩余 0 = 已到天数、等提醒发够就进公海${天内 !== null ? `；只列 ${天内} 天内进公海的（沉睡待定的客户按现在的动静推出最早进公海日，再没有有效沟通也在 ${天内} 天内会进公海的，同样列出，状态写沉睡待定）` : ""}；沉睡待定的名下有同事在推的项目、暂缓待收 / 不计时 / 无效客户 / 已在公海 的客户没有回收日，不在这里`,
    customers: 客户们,
  });
  return !标.开 ? `；${回收没开答.说明}` : 匹配?.截断 ? `；即将回收的客户太多，只核了到期靠前的 ${匹配.上限} 位，数字可能偏少` : "";
}
