/**
 * agent 能用的工具。全部只读——AI 只起草，不落库；写操作永远由人在界面上点。
 *
 * 每个工具：一段给模型看的说明、一个参数校验、一个执行器。执行器返回
 *   summary：一句话，写进过程条给人看（「找到 1 位：陈同学」）
 *   data：   喂回模型的结构化内容（截断过，控制上下文）
 *   records：这次读到的跟进记录（带编号），最终回答里的 [n] 引用它们
 */
import { 订单展示金额 } from "@/lib/project/order-amount";
import { 后售条件, 后售项目们 } from "@/lib/project/after-sale";
import type { Dayjs } from "dayjs";
import { 负责人显示名 } from "@/lib/pool";
import { 进公海关待办尾, 转让关待办尾 } from "@/lib/enterprise/pool-rules";
import type { Prisma } from "@/generated/prisma";
import { scheduleValue, scheduleOrder, earliestScheduled } from "@/lib/schedule-date";
import { calendarColumns, readCalendarSorted } from "./calendar-query";
import { 客户筛选条件 } from "@/app/(app)/customers/query";
import { 客户关键词条件, 号码藏着 } from "../search-keyword";
import type { 页面客户筛选 } from "../ai-page-filters";
import { 签约归属人 } from "../contract-owner";
import { 是逾期, 数逾期跟进 } from "../overdue";
import { 渠道汇总 } from "../attribution";
import { 带币种, 签约币种, 签约金额, 签约合计 } from "../money-db";
import { 合计文字 } from "../currency";
import { 客户来源线索 } from "../customer-lead-origin";
import { 阶段们, 结局们, 是阶段, 是结局, 同名们, 本套位置, 字典of } from "../project/nodes";
import { 后售培育名, 显示节点名 } from "../project/stage-dict";
import { 看得到的客户, 露客户 } from "../project/db";
import { 不进统计, 历史分析的, 仅记录用的, 是历史分析, 是仅记录用, 来源字, 并条件, 人名显示 } from "../project/system-created";
import { 企业版 } from "../enterprise/switch";
import { 只算有效, 只算无效 } from "../enterprise/meaningless-dup";
import { 客户跟进可见条件, 跨客户跟进可见条件 } from "../enterprise/customer-follow-feed";
import { 认渠道触点 } from "../enterprise/touchpoint";
import { 主联系人号码选, 主联系人电话, 客户电话 } from "../enterprise/primary-contact-phone";
import { 启用渠道条件 } from "../enterprise/channel-main";
import { 渠道启用 } from "../enterprise/channel-main-core";
import { 无负责人占位邮箱 } from "../pool";
import { 现值选取, 现值表 } from "./current-values";
import { 客户显名, 客户按名条件, 显名列 } from "../enterprise/customer-title";
import { prisma } from "../prisma";
import { dayjs } from "../utils";
import { FOLLOW_TYPE_MAP } from "../constants";
import { formatTimeline } from "../ai-context";
import { runQuery } from "../report-run";
import { recapRange } from "./recap-range";
import { METRICS, VALID_GROUPS, sanitizeQuerySpec, 指标显示, 维度显示 } from "../report-query";
import { loadWatchlistPage } from "../sentinel-data";
import { statusLabel, 外贸精简 } from "../business-config";
import { 名字在别处, 别处说法, 别处附件, 找人详, 没找到话 } from "./find-name";
import type { BusinessConfig } from "../business-config";
import type { BriefRecord } from "../ai-draft";
import { 扩同义词 } from "./synonyms";
import { 校验规格, 说人话, 编译, 能查的表, 查询表, 分组上限, 关联们, 用到的名字, 用到后售培育, 认字段, 节点记录类型叫法, type 名映射, type 查询规格, type 表名 } from "./query";
import { 限定的我 } from "../team-scope";
import { 字段权限of } from "../enterprise/field-perm";
import { 能看提成 } from "../project/commission-db";
import { 读组织 } from "../enterprise/org";
import { buildProposal, 默认填到客户, describeProposal, missingFields, 可改字段表, 档案能改的字段, type Proposal, type ProposalKind } from "./proposals";
import { FOLLOW_TYPES, FOLLOW_METHODS, FOLLOW_STATUSES, DECISION_STATUSES, LEAD_STATUSES } from "../constants";
import { 项目写工具 } from "./project-tools";
import { 常用沟通方式of } from "../follow-habit-db";
const 公海放大上限 = 20_000;

/** E-494 r8：放大轮只取轻量列（主键 + 判线键 + 判在公海要的列 + 排序列 + 日历列），不带正文；滤出前 take 条后再按主键取一次整行 */
export function 公海放大轻量列(a: { 主键: string; 选键: Record<string, unknown>; 表: string; 挂项目: boolean; 挂客户: boolean; 跟进挂项目: boolean; 排序列?: string; 内部日历列: string[] }): Record<string, unknown> {
  return {
    [a.主键]: true, ...a.选键,
    ...(a.表 === "项目" ? { pooledAt: true } : {}),
    ...(a.挂项目 ? { project: { select: { id: true, pooledAt: true } } } : {}),
    ...(a.跟进挂项目 ? { projectNode: { select: { projectId: true, project: { select: { id: true, pooledAt: true } } } } } : {}),
    ...(a.挂客户 ? { customerId: true, customer: { select: { pool: { select: { customerId: true } } } } } : {}),
    ...(a.排序列 ? { [a.排序列]: true } : {}),
    ...Object.fromEntries(a.内部日历列.map((k) => [k, true])),
  };
}

/** 跟进记录判公海和判可领都按所属项目（挂了项目看项目，没挂项目看客户） */
function 跟进记录公海筛(可领: { 项目: Set<string>; 客户: Set<string> }) {
  return {
    非公海: { OR: [{ projectNode: { is: { project: { is: { pooledAt: null } } } } }, { AND: [{ projectNode: { is: null } }, { customer: { is: { pool: { is: null } } } }] }] } as Record<string, unknown>,
    公海: { OR: [{ projectNode: { is: { project: { is: { pooledAt: { not: null } } } } } }, { AND: [{ projectNode: { is: null } }, { customer: { is: { pool: { isNot: null } } } }] }] } as Record<string, unknown>,
    选键: { customerId: true, projectNode: { select: { projectId: true } } } as Record<string, unknown>,
    可领有: (r: Record<string, unknown>) => {
      const pid = (r.projectNode as { projectId?: string } | null)?.projectId;
      return pid ? 可领.项目.has(pid) : 可领.客户.has(String(r.customerId));
    },
  };
}

export type ToolContext = {
  userId: string;
  userName: string;
  页面筛选?: 页面客户筛选;
  /**
   * 在哪一页问的（页面范围的「表」：客户 / 公海 / 项目……）。首页、没带页面的入口为空。
   * 找客户的默认范围按它定（P-看-03，反馈第 1 批 1B）：公海页默认看公海，其余没有客户页筛选的入口默认只看我负责的
   */
  页面?: string;
  /**
   * 人这一轮的原话（不拼附件、不含前几轮；runAgent 的 原话）。项目类写工具判断「人是不是点名说了是哪个项目」用（project-tools.ts 本轮点名）：
   * 没点名、客户名下还有别的项目时列候选，不让模型替人挑。不给 = 当没点名
   */
  问题?: string;
  b: BusinessConfig;
  /** 已读过的记录编号偏移，保证多次读取时编号不重复 */
  recordOffset: number;
  /** 这一轮攒下的写入提议。工具只往里放，落库要人在卡片上点确认 */
  proposals: Proposal[];
  /** 只读的人这一轮要 AI 记 / 改 / 删，模型调了 say_read_only（设计语言 HC-2b）：回答里带一个固定标记，界面出一行带锁的说明 */
  拒了写?: boolean;
  /**
   * 号码脱敏器。共享工作区打码，自部署原样返回（lib/shared-ws/current.ts）。
   *
   * **2026-09-19 补上的洞**：那个脱敏器的注释写着「客户列表、联系人、记录页
   * 三处共用同一个出口」——而 AI 工具是没人接上的**第四个出口**。
   * 网页那个共享工作区是多个团队共用一套账号密码进来的，表格里显示 `139****1111`，
   * 问一句 AI 却能拿到完整号码，而且它还会原样写进回答、写进对话存档。
   * 数据多半是编的，但一串 11 位数字在截图和录屏里与真号无从分辨。
   *
   * 不给就是不打码（自部署实例、单测）——那也是 `号码脱敏器()` 在非多租户下的行为。
   */
  号?: <T extends string | null>(p: T) => T;
};


/** ctx 没带脱敏器时原样返回。自部署实例本来就该看见真号 */
export const 脱敏 = (ctx: ToolContext) => ctx.号 ?? (<T extends string | null>(p: T): T => p);
export type ToolResult = {
  summary: string;
  data: unknown;
  records?: BriefRecord[];
  /** get_customer：最近一次跟进的完整日期（YYYY-MM-DD）。不给模型，只给回答里客户名的小卡（records 的 date 是 MM-DD 不带年，#441 审查 3） */
  上次跟进?: string;
};

export type Tool = {
  name: string;
  description: string;
  args: string;
  run: (args: Record<string, unknown>, ctx: ToolContext) => Promise<ToolResult>;
};

/** get_customer 里最多带几个项目：只给近况，全量走 list_projects */
const 项目最多 = 10;
const str = (v: unknown, max = 60) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/**
 * 解析模型给的日期。和 report-query 的 asDate 一条路子：不较真格式，只看能不能解析。
 * 返回 undefined 表示没给，null 表示给了但不合法——两者要分开，
 * 「没给」是不筛，「不合法」要报错，不能当成不筛然后把全库倒出来。
 */
const 日期 = (v: unknown) => {
  const s = str(v, 20);
  if (!s) return undefined;
  const d = dayjs(s);
  return d.isValid() ? d : null;
};
/** 一对 from/to：写反了换过来。返回 null 表示有不合法的 */
const 日期区间 = (a: unknown, b: unknown) => {
  const [x, y] = [日期(a), 日期(b)];
  if (x === null || y === null) return null;
  return x && y && x.isAfter(y) ? { from: y, to: x } : { from: x, to: y };
};
/** 建成 Prisma 的 gte/lte，to 含当天——用户说「到 9 月 30 日」指那天也算 */
const 区间条件 = (r: { from?: Dayjs; to?: Dayjs }) =>
  r.from || r.to ? { ...(r.from ? { gte: r.from.startOf("day").toDate() } : {}), ...(r.to ? { lte: r.to.endOf("day").toDate() } : {}) } : null;

/** 规格里有没有用到电话列（筛选、关联上的筛选、排序、分组） */
function 用到电话(规格: 查询规格, b: BusinessConfig): boolean {
  const 是号 = (表: 表名, 名: string) => {
    const 定义 = 查询表(表, b).字段;
    return (Object.hasOwn(定义, 名) ? 定义[名] : Object.values(定义).find((f) => f.名 === 名))?.列 === "phone";
  };
  const 到 = 规格.关联 && 关联们[规格.关联.路径]?.到;
  return 规格.条件.some((c) => 是号(规格.表, c.字段))
    || (!!到 && 规格.关联!.条件.some((c) => 是号(到, c.字段)))
    || (!!规格.排序 && 是号(规格.表, 规格.排序.字段))
    || (!!规格.分组 && 是号(规格.表, 规格.分组));
}

/**
 * 找客户的范围（反馈第 1 批 1B；P-看-03：个人视角——含首页——只算自己负责的，公海只在公海页签出现）。
 *
 * 限定层给的是「看得到」：业务员 = 名下 ∪ 公海 ∪ 组员项目的客户，管理再加下属的。它没错，但比「属于我」宽；
 * 原来不传 mine 就是这一整圈混成一张名单（负责人写「公海」也照列），业务员在首页问 AI 就看到了不是自己的客户。
 * 现在按入口定默认（首页、浮窗、客户页面板共用这套工具，不在工具里一刀切）：
 * - 客户页带了页面筛选：跟页面走（页面条件里自带「客户 / 公海」页签那一层，customers/query.ts 公海条件）；
 * - 在公海页：公海；客户页上没筛什么：「客户」页签那一圈（= scope team）；
 * - 问的是某位同事名下（ownerName）：列表那一圈（不含公海），看不看得到照旧由限定层定；
 * - 其余（首页、别的页上的浮窗、MCP）：只看我负责的，另有多少位看得到但不归我负责的只给个数。
 * 模型可以明说 scope：mine = 我负责的；team = 客户列表「客户」页签那一圈（限定层 ∧ 不在公海）；pool = 公海。
 * 不管哪种，每行都标归属，我负责的排前面——回答里不把别人的、公海的混进「我的」。
 */
type 客户范围 = "mine" | "team" | "pool" | "page" | "all";
const 归属叫法 = { 我: "我负责的", 别人: "同事或下属负责的", 公海: "公海" } as const;
const 客户归属 = (me: string, c: { salesOwnerId: string | null; pool?: unknown }): string =>
  c.pool ? 归属叫法.公海 : c.salesOwnerId === me ? 归属叫法.我 : 归属叫法.别人;
/**
 * E-494 r2：首页 AI 看公海客户按业务线收（别线的、判不出的、没设线的人看的公海 = 只给名字，不给号码、档案、跟进、项目）。
 * 回这批客户里只能给名字的 id；不是企业版 / 系统管理员 = 空
 */
async function 只给名字的公海客户(ctx: { userId: string }, ids: readonly string[]): Promise<Set<string>> {
  if (!企业版() || !ids.length) return new Set();
  const [{ 公海只给名字的客户 }, { 权限组织 }] = await Promise.all([import("../enterprise/pool-line"), import("../enterprise/org")]);
  return 公海只给名字的客户({ id: ctx.userId }, await 权限组织(), ids);
}
/** 带 customerId 的表（首页 AI query_records）：所属客户在别线 / 判不出 / 没设线者看的公海里时，这张表的行只给所属客户名（E-494 r3，同「公海」表） */
const 客户挂表: readonly string[] = ["联系人", "跟进记录", "跟进计划", "商机", "签约", "任务"];
const 只给名字话 = "这是公海里别的业务线（或还没判出内贸 / 外贸、或你还没设业务线）的客户，只能告诉你名字，看不到号码、档案和跟进";
/** 公海里的客户负责人一栏只写「公海」：原负责人不该从 AI 这边露出来（公海页签同样不列原负责人） */
const 客户负责人名 = (c: { pool?: unknown; salesOwner: { name: string } }) => (c.pool ? "公海" : 负责人显示名(c.salesOwner.name));
function 认客户范围(args: Record<string, unknown>, ctx: ToolContext, 有页面条件: boolean): 客户范围 {
  if (args.mine === true || args.scope === "mine") return "mine";
  if (args.scope === "team") return "team";
  if (args.scope === "pool") return "pool";
  if (有页面条件) return "page";
  // 不是企业版（团队版 / 个人版）没有这条规矩：照旧限定层看得到的全部
  if (!企业版()) return "all";
  if (ctx.页面 === "公海") return "pool";
  // 客户页上没筛什么：就是「客户」页签那一圈（不含公海）
  if (ctx.页面 === "客户") return "team";
  if (str(args.ownerName, 20)) return "team";
  return "mine";
}
const 客户范围条件 = (r: 客户范围, me: string): Prisma.CustomerWhereInput =>
  r === "mine" ? { salesOwnerId: me, pool: { is: null } } : r === "team" ? { pool: { is: null } } : r === "pool" ? { pool: { isNot: null } } : {};
const 范围说法: Record<客户范围, string> = { mine: "我负责的", team: "我看得到的（不含公海）", pool: "公海", page: "当前客户页", all: "我看得到的" };

/**
 * query_records 的说明和参数样子（批次 20b：c1 上三次调用一次写错）。只用项目的企业版不列线索、商机、签约三张老表。
 * 规则写死在说明里：表名、运算只能是列出的词；日期 / 固定取值 / 人各自能用哪几个运算；给一个完整例子照抄
 */
export function query_records说明(只用项目: boolean): string {
  const 表 = 能查的表(只用项目);
  return (
    "通用查询：按任意条件找记录、排序、计数、分组统计。**别的工具能直接答的别用它**；" +
    "它接的是：联系人（没有专门工具）、要排序（「哪个项目最久没动」）、要跨一张表、" +
    "以及项目、卡点、节点记录、回款、线索验证、提成、公海、组织架构、同事这些没有专门工具的表。" +
    "「客户」表不含公海里的客户，问公海查「公海」表。" +
    "「节点记录」里记录类型不是改节点（node）的行——换负责人（transfer）、放回公海、公海领取——原节点 / 新节点只是照抄当时的节点，不是节点变化；" +
    "问项目节点怎么走的，加条件 记录类型 等于 node。" +
    (只用项目 ? "这一家只用项目：线索、商机、订单是项目的阶段，查「项目」表、按「阶段」筛，没有单独的线索 / 商机 / 签约表。" : "") +
    "规则：「表」只能填 " + 表.join("、") + " 之一；「字段」填中文字段名；" +
    "「运算」只能填 包含 / 等于 / 不等于 / 属于 / 大于 / 小于 / 不早于 / 不晚于 / 最近天数 / 为空 / 非空 之一。" +
    "日期字段只能用 不早于 / 不晚于 / 最近天数 / 为空 / 非空（某一天写两条：不早于 + 不晚于；值写 YYYY-MM-DD）；" +
    "固定取值的字段（跟进状态这类）用 等于 / 属于，值必须是取值表里的词；人、部门字段直接写姓名 / 部门名，用 等于 / 属于；数字用 大于 / 小于。" +
    "例：" + '{"表":"项目","条件":[{"字段":"阶段","运算":"等于","值":"商机"},{"字段":"创建时间","运算":"最近天数","值":30}],"排序":{"字段":"更新时间","降序":true},"取":20}。' +
    "填错会返回哪一处错、能填什么，照着只改那一处再调一次。"
  );
}
export function query_records参数(只用项目: boolean): string {
  return (
    '{"表": "' + 能查的表(只用项目).join("/") + '", ' +
    '"条件": [{"字段": "字段名", "运算": "包含/等于/不等于/属于/大于/小于/不早于/不晚于/最近天数/为空/非空", "值": "值；属于给数组；最近天数给天数；为空和非空不填"}], ' +
    '"关联": {"路径": "如 ' + (只用项目 ? "项目.客户" : "客户.来源渠道") + '", "条件": [同上]}（可空，只能跨一张表）, ' +
    '"排序": {"字段": "字段名", "降序": true}（可空）, "取": 20, ' +
    '"只计数": false（问「有多少」时给 true），"分组": "字段名"（可空，按它分组数个数，不能按日期）}'
  );
}

/**
 * 按渠道名找客户（search_customers、list_contracts 的 channelName）：企业版「公司资源」「客户介绍」不设主渠道、由渠道触点承载（P-渠道-08），
 * 写的是触点名时挂着这个触点的也算（F-049，11-25）；别的照旧按渠道名包含
 */
function 按渠道或触点(channel: string): Prisma.CustomerWhereInput {
  const 按名: Prisma.CustomerWhereInput = { channel: { name: { contains: channel } } };
  const 触点 = 企业版() ? 认渠道触点(channel) : null;
  return 触点 ? { OR: [按名, { touchpoint: 触点 }] } : 按名;
}

/** 跟进可见条件要的「我」（角色认本人售后能补记哪几个项目）：只在企业版查库 */
async function 读我(userId: string): Promise<{ id: string; role?: string }> {
  if (!企业版()) return { id: userId };
  return (await prisma.user.findUnique({ where: { id: userId }, select: { id: true, role: true } })) ?? { id: userId };
}

export const TOOLS: Tool[] = [
  {
    name: "search_customers",
    description:
      "按关键词或条件找一批客户，返回总数和名单。query 同时匹配姓名、学校、年级、专业、备注，外贸的 WhatsApp / 邮箱 / 微信 / 国家、联系人（「武汉大学的有几位」→ query=\"武汉大学\"）。" +
      "「小红这个渠道里有谁」用 channelName（先用 list_channels 看渠道叫什么），「李四手上有哪些客户」用 ownerName，「这周新增了哪些」用 createdFrom/To，" +
      "「这个月预计能签哪几个」用 expectedSignFrom/To（按预计签约日从近到远）。找到某一位后用 get_customer 读记录。" +
      "默认只看我负责的；问团队 / 下属 / 同事名下的用 scope=team，问公海里的用 scope=pool。每行带「归属」（我负责的 / 同事或下属负责的 / 公海），回答按归属分开说。",
    args: '{"query": "姓名 / 学校 / 年级 / 专业 / 备注 / WhatsApp / 邮箱里的关键词，可为空", "channelName": "渠道名称（也可写渠道触点：公司资源 / 客户介绍），可选", "ownerName": "销售负责人姓名，可选", "followStatus": "跟进状态，可选", "decisionStatus": "决策状态，可选", "createdFrom": "建档起始 YYYY-MM-DD，可选", "createdTo": "建档截止，可选", "expectedSignFrom": "预计签约起始，可选", "expectedSignTo": "预计签约截止，可选", "mine": true|false 可选, "scope": "mine|team|pool，可空：不给时首页默认 mine（只看我负责的），公海页默认 pool，客户页跟页面"}',
    async run(args, ctx) {
      const q = str(args.query, 20);
      const channel = str(args.channelName, 20);
      const owner = str(args.ownerName, 20);
      const status = str(args.followStatus, 20);
      const decision = str(args.decisionStatus, 20);
      // statusLabels 是「原值 → 这家的叫法」的重命名表，两个状态共用一张；反查回原值，查不到就按原样用
      const 原值 = (v: string) => (v ? (Object.entries(ctx.b.statusLabels).find(([, x]) => x === v)?.[0] ?? v) : "");
      const statusKey = 原值(status);
      const decisionKey = 原值(decision);
      const 建档 = 日期区间(args.createdFrom, args.createdTo);
      const 预签 = 日期区间(args.expectedSignFrom, args.expectedSignTo);
      if (!建档 || !预签) return { summary: "日期不合法", data: { error: "日期要写成 YYYY-MM-DD" } };
      const 建档条件 = 区间条件(建档);
      const 预签条件 = 区间条件(预签);
      const 号 = 脱敏(ctx);
      const 页面条件 = ctx.页面筛选 && Object.keys(ctx.页面筛选).length ? await 客户筛选条件(ctx.页面筛选, ctx.userId) : null;
      const 明说范围 = args.mine === true || args.scope === "mine" || args.scope === "team" || args.scope === "pool";
      if (!页面条件 && !q && !channel && !owner && !status && !decision && !明说范围 && !建档条件 && !预签条件)
        return { summary: "没给条件", data: { error: "query / channelName / ownerName / followStatus / decisionStatus / scope / createdFrom-To / expectedSignFrom-To 至少给一个" } };
      const 范围 = 认客户范围(args, ctx, Boolean(页面条件));
      const me = ctx.userId;
      // 不带范围的那一份：数「另有几位看得到但不归我负责」用
      const 条件: Prisma.CustomerWhereInput = {
        AND: [await 客户关键词条件(q, false, ctx.userId), ...(页面条件 ? [页面条件] : []), ...(预签条件 ? [{ OR: [
          { expectedSignOn: { ...(预签.from ? { gte: 预签.from.format("YYYY-MM-DD") } : {}), ...(预签.to ? { lte: 预签.to.format("YYYY-MM-DD") } : {}) } },
          { expectedSignOn: null, expectedSignAt: 预签条件 },
        ] }] : [])],
        // 用 channelId（推荐链**最顶端**的渠道，所有后代继承），不是 attributionChannelId
        // （那个是「往上第二代」的归属口径，算提成用的）。「小红这个渠道里有谁」问的是
        // 整条链上的人，包括转介绍来的后代——所以是前者。两个口径的数字会不一样。
        // 企业版「公司资源」「客户介绍」不设主渠道、由渠道触点承载（P-渠道-08）：问这两个也要找得到挂着触点的（F-049，11-25）
        ...(channel ? 按渠道或触点(channel) : {}),
        ...(owner ? { salesOwner: { name: { contains: owner } } } : {}),
        ...(statusKey ? { followStatus: statusKey } : {}),
        ...(decisionKey ? { decisionStatus: decisionKey } : {}),
        ...(建档条件 ? { createdAt: 建档条件 } : {}),
      };
      const where: Prisma.CustomerWhereInput = { AND: [条件, 客户范围条件(范围, me)] };
      // 我负责的排前面（库里排不出「等于我」，分两句取）
      const 我的条件 = { salesOwnerId: me, pool: { is: null } } satisfies Prisma.CustomerWhereInput;
      const 我的 = { AND: [where, 我的条件] };
      const 别的 = { AND: [where, { OR: [{ salesOwnerId: { not: me } }, { pool: { isNot: null } }] }] };
      const select = { id: true, name: true, shortName: true, customerNo: true, phone: true, contacts: 主联系人号码选, school: true, grade: true, major: true, followStatus: true, decisionStatus: true, salesOwnerId: true, pool: { select: { customerId: true } }, salesOwner: { select: { name: true } }, channel: { select: { name: true } }, touchpoint: true, expectedSignAt: true, expectedSignOn: true, createdAt: true, lastFollowAt: true } as const;
      const read = (args: unknown) => prisma.customer.findMany({ ...(args as Prisma.CustomerFindManyArgs), select });
      type 行 = Awaited<ReturnType<typeof read>>;
      const 取 = (w: Prisma.CustomerWhereInput, n: number): Promise<行> =>
        n <= 0 ? Promise.resolve([]) : 预签条件
          ? readCalendarSorted(read, w, select, n, "expectedSignAt", "expectedSignOn", "asc") as Promise<行>
          : read({ where: w, take: n, orderBy: { lastFollowAt: "desc" } });
      const [total, 我的数, 公海数, 我的行, 另有] = await Promise.all([
        prisma.customer.count({ where }),
        prisma.customer.count({ where: 我的 }),
        范围 === "pool" || 范围 === "page" || 范围 === "all" ? prisma.customer.count({ where: { AND: [where, { pool: { isNot: null } }] } }) : Promise.resolve(0),
        取(我的, 30),
        范围 === "mine" ? prisma.customer.count({ where: { AND: [条件, { pool: { is: null } }, { salesOwnerId: { not: me } }] } }) : Promise.resolve(0),
      ]);
      const rows = 范围 === "mine" ? 我的行 : [...我的行, ...(await 取(别的, 30 - 我的行.length))];
      const 只名字 = await 只给名字的公海客户(ctx, rows.filter((r) => r.pool).map((r) => r.id));
      const data = {
        total,
        shown: rows.length,
        范围: 范围说法[范围],
        分组: { [归属叫法.我]: 我的数, [归属叫法.别人]: total - 我的数 - 公海数, [归属叫法.公海]: 公海数 },
        ...(另有 ? { 另有, 另有说明: `另有 ${另有} 位你看得到、但不归你负责（同事或下属负责的、你在组里的项目挂的）；用户问团队 / 下属 / 同事的才用 scope=team 查，别混进「我的客户」` } : {}),
        customers: rows.map((r) => 只名字.has(r.id) ? { id: r.id, name: 客户显名(r), 归属: 归属叫法.公海, 说明: 只给名字话 } : ({ id: r.id, name: 客户显名(r), 归属: 客户归属(me, r), phone: 号(客户电话(r)), school: r.school, grade: r.grade, major: r.major, followStatus: statusLabel(ctx.b, r.followStatus), decisionStatus: statusLabel(ctx.b, r.decisionStatus), owner: 客户负责人名(r), channel: r.channel?.name ?? null, touchpoint: r.touchpoint || null, expectedSignAt: r.expectedSignOn ?? (r.expectedSignAt ? dayjs(r.expectedSignAt).format("YYYY-MM-DD") : null), createdAt: dayjs(r.createdAt).format("YYYY-MM-DD"), lastFollowAt: r.lastFollowAt ? dayjs(r.lastFollowAt).format("MM-DD") : null })),
      };
      const 区间说法 = (r: { from?: Dayjs; to?: Dayjs }, 名: string) =>
        r.from || r.to ? `${名} ${r.from ? r.from.format("YYYY-MM-DD") : "最早"}~${r.to ? r.to.format("YYYY-MM-DD") : "今天"}` : "";
      const cond = [页面条件 && "当前客户页筛选", q && `「${q}」`, channel && `渠道 ${channel}`, owner && `负责人 ${owner}`, status && `状态 ${status}`, decision && `决策 ${decision}`, 区间说法(建档, "建档"), 区间说法(预签, "预计签约")].filter(Boolean).join("、") || "全部";
      if (total) {
        return { summary: `${范围说法[范围]} · ${cond}：${total} 位${total > rows.length ? `，列出前 ${rows.length}` : ""}——${rows.slice(0, 6).map((r) => 客户显名(r)).join("、")}${rows.length > 6 ? "…" : ""}`, data };
      }
      // 我负责的里没有、但看得到的别人名下有：照实说「你负责的里没有」，不去别的表找（那一位就在客户表里）
      if (另有) return { summary: `${范围说法[范围]}里没有匹配 ${cond} 的${ctx.b.customer}（另有 ${另有} 位不归你负责）`, data: { ...data, 没有匹配: cond } };
      /*
        **搜空的时候，别只说「没有」。**

        「找一个人」原来只有这一条路，客户表空了模型就没线索了，只能反过来问用户
        「给个更完整的姓名」——而那个人可能好好地躺在渠道表里（2026-09-19 首页那一问：
        明杰哥是一个渠道）。这里顺手把另外四张有人名的表查一遍，**连电话一起给回去**：
        一次调用就够，不用第二次往返，也不指望模型愿意跟进一句「你去别处看看」的提示。

        只在 q 非空且真的一条都没有时才多查这四次。有结果的那条路一次都不多花。
      */
      const 别处 = q ? await 名字在别处(q, 号) : [];
      const 附 = 别处附件(q, 别处);
      return {
        summary: `${范围说法[范围]}里没有匹配 ${cond} 的${ctx.b.customer}${别处说法(q, 别处)}`,
        data: 附 ? { ...data, ...附 } : { ...data, 没有匹配: cond },
      };
    },
  },
  {
    name: "find_person",
    description:
      "**按名字或号码找一个人 / 一家公司**：客户、联系人（含联系人的号码）、渠道、线索、同事几张表一起找，返回每一条的电话和身份；联系人带所属客户的 id。" +
      "问「某某的电话」「某某是谁」「某某的联系方式」「这个号码是谁的」「这个号 / 这家有没有人在跟（查重、查归属）」都先用它；是客户、还要看跟进时间线时，再用它给的 id 调 get_customer。" +
      "名字原样传（「李老师」就传「李老师」，不要传「李」）；号码原样传，空格、横杠、+86 不用去，给一段（后四位、中间几位）也能找。" +
      "原样找不到时它会自己退一步模糊找（去掉称呼、公司后缀），回话里写着是怎么找到的。",
    args: '{"name": "人名、公司名或号码，原样传"}',
    async run(args, ctx) {
      const name = str(args.name, 40);
      if (!name) return { summary: "没给名字", data: { error: "name 必填" } };
      const r = await 找人详(name, 脱敏(ctx), (v) => statusLabel(ctx.b, v), ctx.userId);
      const 找的 = r.号码 ? `号码「${r.号码}」` : `「${name}」`;
      if (r.号码藏着)
        return {
          summary: "电话对你不可见，没按号码找",
          data: { error: `你的字段权限里电话是隐藏的，不能按号码找人或查重。请用户给名字或公司名再找；号码查重在新建线索 / 客户时系统会自动做。` },
        };
      if (!r.命中.length) {
        const 话 = 没找到话(找的, !!r.号码);
        return {
          summary: `当前可访问范围内没找到${找的}`,
          data: {
            找到: 0,
            结论: 话,
            该怎么办: `照「结论」那段话告诉用户（查过哪些、下一步怎么确认）。不要说库里没有，也不要只回一句「无法据此区分」。`,
          },
        };
      }
      const 条 = r.命中.reduce((n, h) => n + h.条数, 0);
      const 模糊话 = r.模糊
        ? `没有正好叫「${name}」的；下面是按「${r.模糊.用的词}」${r.模糊.开头 ? "开头" : ""}模糊找到的，不一定是同一个人——列出来让用户认，别替他认定。`
        : "";
      return {
        summary: `${找的}${r.模糊 ? `（按「${r.模糊.用的词}」模糊）` : ""}：${r.命中.map((h) => `${h.表} ${h.条数} 条`).join("、")}`,
        data: {
          找到: 条,
          ...(r.号码 ? { 按号码: r.号码 } : {}),
          ...(r.模糊 ? { 模糊: 模糊话 } : {}),
          结果: r.命中,
          该怎么办: r.模糊
            ? 模糊话
            : `上面就是${找的}在这个库里的全部身份。电话、状态都在记录里，直接据此回答；不要说「没找到」，也不要反过来让用户给更完整的姓名。`,
        },
      };
    },
  },
  {
    name: "get_customer",
    description: "读一位客户的档案、联系人（家长/对接人的电话微信）、待办、下次计划和最近的跟进记录（含聊天原文）；企业版另给这位名下的项目。回答里引用记录时用它给的 [编号]。",
    args: '{"id": "客户 id", "name": "或者直接给姓名，重名会让你去挑"}',
    async run(args, ctx) {
      let id = str(args.id, 40);
      const name = str(args.name, 20);
      const 号 = 脱敏(ctx);
      /*
        schema 从 0.37.0 起就声明了 name，实现却一直只认 id——模型照着 schema 传姓名，
        拿回的是「客户不存在」，等于对着库里明明有的人说没有。比缺功能更伤。
        重名不猜：把候选摆出来让人挑，挑错人比查不到严重得多。
      */
      if (!id && name) {
        const 候选 = await prisma.customer.findMany({
          // 全称、简称、客户编号都认（11-19 客户名称选填：没全称的按简称 / 编号也找得到）
          where: 客户按名条件(name),
          take: 6,
          orderBy: { lastFollowAt: "desc" },
          select: { ...显名列, school: true, phone: true, contacts: 主联系人号码选, pool: { select: { customerId: true } }, salesOwner: { select: { name: true } } },
        });
        if (!候选.length) {
          // 和 search_customers 同一条：查无此人时把别的表一起看了，别让模型只会说「没有」
          const 别处 = await 名字在别处(name, 号);
          const 附 = 别处附件(name, 别处);
          return {
            summary: `当前可访问范围内未找到叫「${name}」的${ctx.b.customer}${别处说法(name, 别处)}`,
            data: 附 ?? { 找到: 0, error: "当前可访问范围内未找到该客户；无法据此判断记录不存在还是无权访问" },
          };
        }
        if (候选.length > 1) {
          const 候选只名字 = await 只给名字的公海客户(ctx, 候选.filter((c) => c.pool).map((c) => c.id));
          return {
            summary: `叫「${name}」的有 ${候选.length} 位，要哪一位`,
            data: { 需要挑一位: 候选.map((c) => 候选只名字.has(c.id) ? { id: c.id, 姓名: 客户显名(c), 归属: 归属叫法.公海, 说明: 只给名字话 } : { id: c.id, 姓名: 客户显名(c), 学校: c.school, [企业版() ? "主联系人电话" : "电话"]: 号(客户电话(c)), 负责人: 客户负责人名(c) }) },
          };
        }
        id = 候选[0].id;
      }
      if (!id) return { summary: "没给客户", data: { error: "id / name 至少给一个" } };
      // E-494 r2：别线 / 判不出 / 没设线的人看的公海客户只给名字（档案、联系人、跟进原文、名下项目都不读）
      if ((await 只给名字的公海客户(ctx, [id])).has(id)) {
        const 名 = await prisma.customer.findUnique({ where: { id }, select: 显名列 });
        if (!名) return { summary: "当前可访问范围内未找到这位", data: { 找到: 0, error: "当前可访问范围内未找到该客户；无法据此判断记录不存在还是无权访问" } };
        return { summary: `${客户显名(名)}：${只给名字话}`, data: { id, name: 客户显名(名), 归属: 归属叫法.公海, 说明: 只给名字话 } };
      }
      // 企业版：挂在我看不到的项目上的沟通不给模型（同客户页沟通记录，P-看-12）；条数、上次跟进都从这批算。非企业版 null 照旧
      const 可见跟进 = await 客户跟进可见条件(await 读我(ctx.userId), id);
      const c = await prisma.customer.findUnique({
        where: { id },
        include: {
          salesOwner: { select: { name: true } },
          pool: { select: { customerId: true } },
          referrerCustomer: { select: { name: true } },
          channel: { select: { name: true } },
          contracts: { select: { amount: true, signedAt: true, ...带币种.签约 } },
          // 外贸档案（2026-10-05）：国家、WhatsApp、微信、邮箱、来源。问「他 WhatsApp 多少」「哪国的」时要看得到
          extra: true,
          // 联系人是另一张表。不给的话，问「张三家长的微信是多少」时模型只能说没有——
          // 而数据就在库里，等于向用户断言 CRM 丢了东西（同下面电话那条的道理）
          // 排序同 主联系人号码选（主联系人优先、再按建的先后、id 兜底），带上号码几行：第一位就是主联系人，电话取 主联系人电话（E-260 审查 12）
          contacts: {
            select: { name: true, position: true, phone: true, wechat: true, email: true, isPrimary: true, contactMethods: 主联系人号码选.select.contactMethods },
            orderBy: 主联系人号码选.orderBy,
          },
          tasks: { where: { done: false }, select: { title: true, dueAt: true, dueOn: true } },
          plans: { where: { done: false }, select: { id: true, subject: true, plannedAt: true, plannedOn: true, method: true } },
          followUps: { ...(可见跟进 ? { where: 可见跟进 } : {}), orderBy: { occurredAt: "desc" }, take: 20, select: { id: true, type: true, title: true, content: true, occurredAt: true, duration: true, owner: { select: { name: true } }, source: { select: { text: true } } } },
        },
      });
      if (!c) return { summary: "当前可访问范围内未找到这位", data: { 找到: 0, error: "当前可访问范围内未找到该客户；无法据此判断记录不存在还是无权访问" } };
      c.plans = earliestScheduled(c.plans, p => scheduleOrder(p.plannedAt, p.plannedOn), 1);
      const offset = ctx.recordOffset;
      const records: BriefRecord[] = c.followUps.map((f, i) => ({ n: offset + i + 1, id: f.id, date: dayjs(f.occurredAt).format("MM-DD"), label: FOLLOW_TYPE_MAP[f.type]?.label ?? f.type, excerpt: (f.source?.text ?? f.content).slice(0, 160) }));
      // 编号接着上次的走
      const timeline = formatTimeline(c.followUps, { numbered: true }).replace(/^\[(\d+)\]/gm, (_m, n) => `[${Number(n) + offset}]`);
      const sources = c.followUps.filter((f) => f.source?.text).length;
      const b = ctx.b;
      /*
        企业版只用项目（10-28）：商机是项目的一个阶段，问「他那个项目到哪了」要看得到这位名下的项目。
        和客户页同一份取法（customers/[id]/page.tsx 的 项目们）：带限定的 prisma 按客户取，看得到哪些由限定层
        （lib/team-scope.ts 的 看得到的项目）说了算；最近动过的 10 个，再多的用 list_projects 按客户名查
      */
      const 只用项目 = 企业版() && b.projectMode === true;
      const 项目行 = 只用项目
        ? await prisma.project.findMany({
            where: { customerId: c.id },
            orderBy: { updatedAt: "desc" },
            take: 项目最多 + 1,
            select: { id: true, name: true, phase: true, node: true, result: true, nextStepAt: true, nextStepText: true, ownerId: true, pooledAt: true, source: true },
          })
        : [];
      const 项目负责人 = 项目行.length
        ? new Map((await prisma.user.findMany({ where: { id: { in: [...new Set(项目行.map((p) => p.ownerId))] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]))
        : new Map<string, string>();
      // 后售培育（P-界面-63）：这几个项目一次判，节点按显示名报
      const 后售们 = 项目行.length ? await 后售项目们(项目行.map((p) => ({ ...p, customerId: c.id }))) : new Set<string>();
      // 改名后（10-31）库里旧节点名按新名报（本套位置，旧名换新名）
      const 项目 = 项目行.slice(0, 项目最多).map((p) => 本套位置(p, 字典of(企业版()))).map((p) => ({
        id: p.id,
        名称: p.name,
        阶段: p.phase,
        节点: 显示节点名(p.node, 后售们.has(p.id), 字典of(企业版())),
        结局: p.result ?? "进行中",
        下一步: p.nextStepText ?? null, 下一步时间: p.nextStepAt ? dayjs(p.nextStepAt).format("YYYY-MM-DD") : null,
        负责人: p.pooledAt ? "在公海" : (项目负责人.get(p.ownerId) ?? "已不在的成员"),
        // 历史分析回填的照列、标来源，不计入个数（system-created.ts，25E）
        ...(是历史分析(p) ? { 数据来源: `${来源字(p.source)}（旧沟通还原的，不计入个数和统计）` } : {}),
        // 仅记录用的（X-147）：为记一条沟通建的，标来源、说不算在推
        ...(是仅记录用(p) ? { 数据来源: `${来源字(p.source)}（为记一条沟通建的，不算在推、不计入统计）` } : {}),
      }));
      const 回填个 = 项目行.slice(0, 项目最多).filter(是历史分析).length;
      const data = {
        id: c.id,
        // 全称选填（11-19）：没全称给显名（简称 → 客户编号），全称另给一格，模型别把显名当全称写回
        name: 客户显名(c),
        全称: c.name || "（没填）",
        归属: 客户归属(ctx.userId, c),
        sourceLead: await 客户来源线索(c.id),
        // 电话一定要给：不给的话模型会如实说「系统里没存电话」，
        // 然后建议人去补一条**本来就存在**的数据——比缺功能更伤，
        // 它是在向用户断言 CRM 丢了东西
        profile: `${[c.school, c.grade, c.major].filter(Boolean).join(" / ") || "档案未填"}；${企业版() ? `电话（主联系人的，客户本身没有电话）${号(主联系人电话(c.contacts)) || "未填"}` : `电话 ${号(c.phone) || "未填"}`}；${外贸说法(c.extra && { ...c.extra, whatsapp: c.extra.whatsapp && 号(c.extra.whatsapp) })}跟进状态「${statusLabel(b, c.followStatus)}」，决策状态「${statusLabel(b, c.decisionStatus)}」；负责人 ${负责人显示名(c.salesOwner.name)}；${
          外贸精简(b)
            ? // 外贸模版（2026-10-05）：不说推荐来源、预计签约（界面上没有）；签约就叫订单（订单号那张表 2026-10-29 删了）
              `订单 ${c.contracts.length ? 合计文字(签约合计(c.contracts)) : "无"}`
            : `推荐来源 ${c.referrerCustomer?.name ?? c.channel?.name ?? "无"}；预计签约 ${c.expectedSignOn ?? (c.expectedSignAt ? dayjs(c.expectedSignAt).format("YYYY-MM-DD") : "未定")}；已签约 ${c.contracts.length ? 合计文字(签约合计(c.contracts)) : "无"}`
        }；备注：${c.remark || "无"}`,
        contacts: c.contacts.map((p) => `${p.name}${p.position ? `（${p.position}）` : ""}${p.isPrimary ? " 主要联系人" : ""}：${[p.phone && `电话 ${号(p.phone)}`, p.wechat && `微信 ${p.wechat}`, p.email && `邮箱 ${p.email}`].filter(Boolean).join("、") || "没留联系方式"}`),
        openTasks: c.tasks.map((t) => `${t.title}${t.dueAt ? `（${dayjs(scheduleValue(t.dueAt, t.dueOn)).format(t.dueOn ? "MM-DD" : "MM-DD HH:mm")}）` : ""}`),
        nextPlan: c.plans[0] ? `${dayjs(scheduleValue(c.plans[0].plannedAt, c.plans[0].plannedOn)).format(c.plans[0].plannedOn ? "MM-DD" : "MM-DD HH:mm")} ${c.plans[0].method}：${c.plans[0].subject}` : null,
        timeline: timeline || "（从未跟进过）",
        ...(只用项目 ? { 项目, ...(项目行.length > 项目最多 ? { 项目说明: `只列最近动过的 ${项目最多} 个，更早的用 list_projects 按客户名查` } : {}) } : {}),
      };
      return {
        summary: `${客户显名(c)}：${c.followUps.length} 条跟进${sources ? `、${sources} 段原文` : ""}${项目.length ? `、${项目行.length > 项目最多 ? `${项目最多}+` : 项目.length - 回填个} 个项目${项目行.length <= 项目最多 && 回填个 ? `（另有 ${回填个} 个历史分析回填的，不计入）` : ""}` : ""}${c.plans[0] ? "、1 条计划" : ""}`,
        data,
        records,
        ...(c.followUps[0] ? { 上次跟进: dayjs(c.followUps[0].occurredAt).format("YYYY-MM-DD") } : {}),
      };
    },
  },
  {
    name: "query_metric",
    description: `查业务数字，只查已发生的事、不做预测。各 metric 能用的 groupBy：${Object.entries(VALID_GROUPS).map(([m, g]) => `${m}: ${g.join("|") || "无"}`).join("; ")}。`,
    args: '{"metric": "...", "groupBy": "..." 或 null, "from": null, "to": null}',
    async run(args, ctx) {
      let spec;
      try {
        spec = sanitizeQuerySpec(args, ctx.b);
      } catch (e) {
        return { summary: "查询规格不合法", data: { error: e instanceof Error ? e.message : "规格不合法" } };
      }
      const 页面条件 = ctx.页面筛选 && Object.keys(ctx.页面筛选).length ? await 客户筛选条件(ctx.页面筛选, ctx.userId) : undefined;
      if (页面条件 && (spec.metric === "leads_count" || spec.metric === "lead_conversion")) return { summary: "当前范围是客户", data: { error: "客户页筛选不能用于线索统计。请移除页面上下文后查询线索。" } };
      const rows = await runQuery(spec, ctx.b, 页面条件);
      const months = spec.groupBy === "month" ? [...new Set(rows.map(r => r.label.slice(0, 7)))].slice(-12) : [];
      const shown = spec.groupBy === "month" ? rows.filter(r => months.includes(r.label.slice(0, 7))) : rows.slice(0, 12);
      const truncation = rows.length > shown.length ? spec.groupBy === "month" ? "仅列最近12个月；更早月份请指定起止日期查询" : "仅列数值最高的12行；完整范围共" + rows.length + "行" : null;
      const meta = METRICS[spec.metric];
      // 指标名跟这家的叫法：外贸「签约金额」说「订单金额」（G.3 实测模型照抄成「这个月签了 2 单」）
      const 指标名 = 指标显示(spec.metric, ctx.b);
      return {
        summary: `${页面条件 ? "当前客户页范围 · " : ""}${指标名}${spec.groupBy ? ` · ${维度显示(spec.groupBy, ctx.b)}` : ""}：${rows.length} 行${truncation ? `（显示${shown.length}行）` : ""}`,
        data: { metric: 指标名, unit: meta.unit, groupBy: spec.groupBy ? 维度显示(spec.groupBy, ctx.b) : null, range: spec.from || spec.to ? `${spec.from ?? "最早"} ~ ${spec.to ?? "今天"}` : "不限时间", rows: shown, 总行数: rows.length, ...(truncation ? { 说明: truncation } : {}) },
      };
    },
  },
  {
    /*
      **「我这周做了什么」在单人场景下是周五下午和周一早上最常问的那一句**，
      而在此之前一个工具都答不了：跟进记录要 search_followups（必须给关键词）、
      签约要 list_contracts、新客户要 search_customers，三次调用分三张表，
      而免费提问一共只有开户那 30 次（10-03 起不再每天补）。

      跟进与签约按业务记录统计；建档人仅从创建留痕和导入批次核实，不能用转交后的负责人推断。
    */
    name: "my_recap",
    description:
      "我这一段时间做了什么：跟了哪些人、记了几笔、签了几单、新建了几位客户。" +
      "问「我这周做了什么」「上个月我的情况」「最近怎么样」用它。新建按可核实建档人统计，旧记录缺失不推断。" +
      "只看**我自己**的；问全团队用 query_metric 或 list_contracts。",
    args: '{"period": "recent/this_month/last_month/this_week/last_week", "days": "recent时最近多少天，默认7，1~90"}',
    async run(args, ctx) {
      const range = recapRange(args);
      if (!range) return { summary: "时间范围不合法", data: { error: "请选择自然月/周或最近N天" } };
      const n = range.days;
      const 时间范围 = { gte: range.from, lte: range.to };
      const 号 = 脱敏(ctx);
      /*
        条数、金额一律数全量（count / aggregate / groupBy），列表只是给模型看几条样子。
        原来拿只取了 50 / 30 条的列表去数：这个月 80 笔记录，AI 说 50 笔（2026-10-01 排查 C4）。
        「我签的单」按签约那一刻是谁的单算（ContractOwner，排查 B2）；老签约没有那一行，按客户现在的负责人。
      */
      // 这里只数「我自己记的」：市场视角 / 部门市场只遮别人记的沟通（E-585，P-看-20），记录人 = 我的照常给，所以不再加遮挡条件
      // 沟通条数默认只算有效沟通（P-沟通-16）；不算有效沟通的单报一个数（无效跟进笔数）
      const 我的跟进: Prisma.FollowUpWhereInput = { ownerId: ctx.userId, occurredAt: 时间范围, ...只算有效 };
      const 我的无效跟进: Prisma.FollowUpWhereInput = { ownerId: ctx.userId, occurredAt: 时间范围, ...只算无效 };
      const 我的签约 = {
        signedAt: 时间范围,
        OR: [{ owner: { is: { salesOwnerId: ctx.userId } } }, { owner: { is: null }, customer: { salesOwnerId: ctx.userId } }],
      };
      // 建档人由操作留痕/导入记录核实，不能用现在的负责人推断历史创建。
      const [created, imported, converted] = await Promise.all([
        prisma.auditLog.findMany({ where: { userId: ctx.userId, action: "create", entity: "Customer", at: 时间范围 }, select: { entityId: true } }),
        prisma.importRow.findMany({ where: { kind: "create", batch: { userId: ctx.userId, revertedAt: null, at: 时间范围 } }, select: { customerId: true } }),
        prisma.auditLog.findMany({ where: { userId: ctx.userId, action: "convert", entity: "Lead", at: 时间范围 }, select: { detail: true } }),
      ]);
      const convertedIds = converted.flatMap(row => {
        try { const detail = JSON.parse(row.detail ?? "null"); return detail && !detail.并入 && typeof detail.customerId === "string" ? [detail.customerId] : []; }
        catch { return []; }
      });
      const ids = [...new Set([...created.map(x => x.entityId), ...imported.map(x => x.customerId), ...convertedIds].filter((id): id is string => typeof id === "string"))];
      const 我新建的 = { id: { in: ids }, createdAt: 时间范围 };
      const [跟进笔数, 跟过的, 全部签约, 新建数, 无效笔数] = await Promise.all([
        prisma.followUp.count({ where: 我的跟进 }),
        prisma.followUp.groupBy({ by: ["customerId"], where: 我的跟进 }),
        // 取行按币种合计（不换汇）：币种在 ContractMoney 上，aggregate 分不了
        prisma.contract.findMany({ where: 我的签约, select: { amount: true, ...带币种.签约 } }),
        prisma.customer.count({ where: 我新建的 }),
        prisma.followUp.count({ where: 我的无效跟进 }),
      ]);
      const [跟进, 签约, 新建, 完成的计划] = await Promise.all([
        prisma.followUp.findMany({
          where: 我的跟进,
          orderBy: { occurredAt: "desc" },
          take: 50,
          select: { type: true, title: true, content: true, occurredAt: true, customer: { select: { ...显名列, followStatus: true } } },
        }),
        prisma.contract.findMany({
          where: 我的签约,
          orderBy: { signedAt: "desc" },
          take: 30,
          select: { amount: true, signedAt: true, customer: { select: 显名列 }, ...带币种.签约 },
        }),
        prisma.customer.findMany({
          where: 我新建的,
          orderBy: { createdAt: "desc" },
          take: 30,
          select: { ...显名列, phone: true, contacts: 主联系人号码选, followStatus: true, createdAt: true },
        }),
        prisma.followPlan.count({ where: { ownerId: ctx.userId, done: true, doneAt: 时间范围, NOT: [{ subject: { endsWith: 进公海关待办尾 } }, { subject: { endsWith: 转让关待办尾 } }] } }),
      ]);
      // 同一个人这一段里跟了几次，合成一行——一周跟同一位五次，列五行只是噪音
      const 按人 = new Map<string, { 姓名: string; 次数: number; 最近: string; 最近聊了: string; 跟进状态: string }>();
      for (const f of 跟进) {
        const k = f.customer.id;
        const 有 = 按人.get(k);
        if (有) 有.次数++;
        else
          按人.set(k, {
            姓名: 客户显名(f.customer),
            次数: 1,
            最近: dayjs(f.occurredAt).format("MM-DD"),
            最近聊了: (f.title || f.content).slice(0, 60),
            跟进状态: statusLabel(ctx.b, f.customer.followStatus),
          });
      }
      const 完成时间未知 = await prisma.followPlan.count({ where: { ownerId: ctx.userId, done: true, doneAt: null, NOT: [{ subject: { endsWith: 进公海关待办尾 } }, { subject: { endsWith: 转让关待办尾 } }] } });
      const 金额 = 合计文字(签约合计(全部签约));
      const 签约数 = 全部签约.length;
      return {
        summary:
          `${range.label}：跟了 ${跟过的.length} 位${ctx.b.customer}、${跟进笔数} 笔${无效笔数 ? "有效" : ""}记录${无效笔数 ? `（另有 ${无效笔数} 笔不算有效沟通）` : ""}` +
          `${签约数 ? `，签了 ${签约数} 单共 ${金额}` : "，没有签约"}` +
          `，可核实本人建档 ${新建数} 位`,
        data: {
          天数: n,
          范围: `${dayjs(range.from).format("YYYY-MM-DD HH:mm")} ~ ${dayjs(range.to).format("YYYY-MM-DD HH:mm")}`,
          建档口径: "按创建/线索新建转化操作人或导入人统计；缺建档记录的旧客户不推断当前负责人为建档人",
          ...(完成时间未知 ? { 完成时间未知的旧计划: 完成时间未知, 计划说明: "旧已完成计划没有可靠完成时间，未计入本期完成数" } : {}),
          跟了几位: 跟过的.length,
          跟进笔数,
          ...(无效笔数 ? { 无效跟进笔数: 无效笔数 } : {}),
          ...(跟进笔数 > 跟进.length || 签约数 > 签约.length || 新建数 > 新建.length ? { 说明: "下面的明细只列了最近的一部分，数字以上面为准" } : {}),
          完成的计划: 完成的计划,
          跟过的人: [...按人.values()],
          签约: 签约.map((c) => ({ 客户: 客户显名(c.customer), 金额: 签约金额(c), 币种: 签约币种(c), 签约日: dayjs(c.signedAt).format("YYYY-MM-DD") })),
          签约合计: 金额,
          新建的客户: 新建.map((c) => ({ 姓名: 客户显名(c), [企业版() ? "主联系人电话" : "电话"]: 号(客户电话(c)), 跟进状态: statusLabel(ctx.b, c.followStatus), 建档日: dayjs(c.createdAt).format("YYYY-MM-DD") })),
        },
      };
    },
  },
  {
    name: "get_watchlist",
    description: "盯盘清单，默认只看我名下，scope=team 看当前权限内团队。返回总数和前 12 位。",
    args: '{"scope":"mine|team，可空，默认mine"}',
    async run(args, ctx) {
      if (args.scope !== undefined && args.scope !== "mine" && args.scope !== "team") return { summary: "范围不正确", data: { error: "scope只能是mine或team" } };
      const team = args.scope === "team";
      const page = await loadWatchlistPage(dayjs(), team ? {} : { ownerId: ctx.userId }, 0, 12);
      return { summary: `${team ? "当前可见团队" : "我名下"}共 ${page.total} 位，显示 ${page.items.length} 位`, data: {
        范围: team ? "当前权限内团队" : "我名下", 总数: page.total, 显示: page.items.length,
        items: page.items.map((w) => ({ customerId: w.customerId, name: w.customerName, owner: w.ownerName, reason: w.reason })),
      } };
    },
  },
  {
    name: "get_my_plans",
    /*
      跟进计划和待办是**两张表**（FollowPlan / Task），而用户问「我今天要做什么」
      「我有哪些待办」时心里只有一件事：接下来该干的活。原来这里只查 FollowPlan，
      Task 表除非逐个 get_customer 否则够不着——于是「我有哪些待办」答不全。
      合在一起给，各自标明是哪一类；工具名不改，改了直连表和前端文案都要跟着动。
    */
    description: "我手上没做完的活：跟进计划 + 待办，按时间从早到晚，逾期的会标出来。问「今天该做什么」「我有哪些待办」用它。",
    args: "{}",
    async run(_args, ctx) {
      const [pendingPlans, pendingTasks] = await Promise.all([
        prisma.followPlan.findMany({ where: { done: false, ownerId: ctx.userId }, orderBy: [{ plannedAt: "asc" }, { id: "asc" }], select: { id: true, subject: true, plannedAt: true, plannedOn: true, method: true, carriedFrom: true, customer: { select: 显名列 } } }),
        prisma.task.findMany({ where: { done: false, ownerId: ctx.userId }, orderBy: [{ dueAt: "asc" }, { id: "asc" }], select: { id: true, title: true, dueAt: true, dueOn: true, carriedFrom: true, customer: { select: 显名列 } } }),
      ]);
      const plans = earliestScheduled(pendingPlans, p => scheduleOrder(p.plannedAt, p.plannedOn), 10);
      const tasks = earliestScheduled(pendingTasks, t => scheduleOrder(t.dueAt, t.dueOn), 10);
      /*
        口径和首页、左栏角标、Dock 一个（lib/overdue.ts）：早于**今天零点**才算逾期，今天上午 9 点没做的还算今天的。
        条数用 count 数全量，不拿只取了 10 条的列表去数——手上 15 条，原来会说 10 条（2026-10-01 排查 C4）。
      */
      const [计划数, 待办数, 逾期数] = await Promise.all([
        prisma.followPlan.count({ where: { done: false, ownerId: ctx.userId } }),
        prisma.task.count({ where: { done: false, ownerId: ctx.userId } }),
        数逾期跟进(prisma, { ownerId: ctx.userId }),
      ]);
      const data = {
        跟进计划: plans.map((p) => ({ customerId: p.customer.id, name: 客户显名(p.customer), when: dayjs(scheduleValue(p.plannedAt, p.plannedOn)).format(p.plannedOn ? "MM-DD" : "MM-DD HH:mm"), method: p.method, subject: p.subject, overdue: 是逾期(scheduleValue(p.plannedAt, p.plannedOn)), ...(p.carriedFrom ? { 接手自: p.carriedFrom } : {}) })),
        待办: tasks.map((t) => ({ customerId: t.customer.id, name: 客户显名(t.customer), when: t.dueAt ? dayjs(scheduleValue(t.dueAt, t.dueOn)).format(t.dueOn ? "MM-DD" : "MM-DD HH:mm") : null, title: t.title, overdue: 是逾期(scheduleValue(t.dueAt, t.dueOn)), ...(t.carriedFrom ? { 接手自: t.carriedFrom } : {}) })),
        ...(计划数 > plans.length || 待办数 > tasks.length ? { 说明: "下面只列了最早的各 10 条，条数以 summary 为准" } : {}),
      };
      const 段 = [计划数 && `${计划数} 条计划`, 待办数 && `${待办数} 条待办`].filter(Boolean).join("、");
      return { summary: 段 ? `${段}${逾期数 ? `，其中 ${逾期数} 条已逾期` : ""}` : "手上没有没做完的", data };
    },
  },
  /*
    下面四个是 2026-09-18 补的「清单类」工具。在这之前 agent 手上只有客户那条线
    （search_customers / get_customer）加一个指标聚合，于是问「我目前的渠道有哪些」
    这种最普通的问题，它够不着数据，只能拿 query_metric(customers_count, groupBy=channel)
    硬凑——那个结果里**没带来过客户的渠道根本不出现**，答案必然是错的，
    而且模型会为了圆这个答案想很久。补工具比换模型、换框架都直接。
  */
  {
    name: "list_channels",
    description: "列渠道（客户从哪儿来：合作方、中介、转介绍人），每个渠道的负责人、直接带来多少客户、连转介绍一共多少、签约额、停用与否。问「有哪些渠道」「哪个渠道带来的客户最多」用它。",
    args: '{"keyword": "名字里的关键词，可空", "includeInactive": true|false 可空，默认不列停用的}',
    async run(args, ctx) {
      const 号 = 脱敏(ctx);
      const q = str(args.keyword, 20);
      const rows = await prisma.channel.findMany({
        where: {
          ...(q ? { name: { contains: q } } : {}),
          // 停用按 渠道启用（P-渠道-13）：主渠道停了的子渠道也算停用，和渠道页一个口径
          ...(args.includeInactive === true ? {} : 启用渠道条件),
        },
        orderBy: { createdAt: "desc" },
        take: 50,
        select: {
          id: true, name: true, phone: true, active: true, remark: true, main: { select: { active: true } },
          channelOwner: { select: { name: true } },
          // 这个关系名叫 directCustomers，其实是 channelId 命中的整条链（转介绍来的也继承链顶渠道）
          directCustomers: { select: { referrerCustomerId: true, contracts: { select: { amount: true, ...带币种.签约 } } } },
        },
      });
      /*
        「直接带来」和渠道页同一个口径（lib/attribution.ts 渠道汇总）：没有上游学员的才算直接。
        原来把整条链都算成「直接带来」：渠道直接带来 5 人、转介绍 7 人，AI 答 12（2026-10-01 排查 C4）。
      */
      const 汇总 = 渠道汇总(
        rows.map((c) => c.id),
        rows.flatMap((c) => c.directCustomers.map((cu) => ({ channelId: c.id, referrerCustomerId: cu.referrerCustomerId, contracts: cu.contracts }))),
      );
      return {
        summary: `${rows.length} 个渠道`,
        data: rows.map((c) => ({
          名称: c.name,
          渠道负责人: c.channelOwner?.name ?? "未指定",
          直接带来: 汇总[c.id].directCustomers,
          连转介绍一共: 汇总[c.id].chainCustomers,
          // 按币种写（不换汇）：「US$ 3,200 · ¥ 19,800」
          这条链的签约额: 汇总[c.id].chainMoney.length ? 合计文字(汇总[c.id].chainMoney) : 0,
          电话: 号(c.phone ?? null),
          状态: 渠道启用(c) ? "在用" : "已停用",
          备注: c.remark ?? null,
        })),
      };
    },
  },
  {
    name: "list_leads",
    description: "列线索（还没建档的潜在客户）。问「有哪些线索」「哪些线索还没跟」用它；线索和客户是两张表，别用 search_customers 找线索。",
    args: `{"keyword": "名称/联系人/电话里的关键词，可空", "status": "${LEAD_STATUSES.join("/")}，可空", "source": "线索来源，可空"}`,
    async run(args, ctx) {
      const 号 = 脱敏(ctx);
      const q = str(args.keyword, 20);
      const status = str(args.status, 10);
      const source = str(args.source, 20);
      const where = {
        // 电话藏着的人不按号码搜（Y27），不然号码打了码、拿号码一搜还是能对上是哪条
        ...(q ? { OR: [{ name: { contains: q } }, { contact: { contains: q } }, ...(await 号码藏着(ctx.userId) ? [] : [{ phone: { contains: q } }])] } : {}),
        ...(status ? { status } : {}),
        ...(source ? { source } : {}),
      };
      const [total, rows] = await Promise.all([
        prisma.lead.count({ where }),
        prisma.lead.findMany({
          where, orderBy: { createdAt: "desc" }, take: 30,
          select: { id: true, name: true, contact: true, phone: true, source: true, status: true, industry: true, customerId: true, owner: { select: { name: true } } },
        }),
      ]);
      return {
        summary: `${total} 条线索${total > rows.length ? `（列出前 ${rows.length} 条）` : ""}`,
        data: {
          总数: total,
          线索: rows.map((l) => ({
            id: l.id, 名称: l.name, 联系人: l.contact, 电话: 号(l.phone),
            来源: l.source, 状态: l.status, 行业: l.industry,
            负责人: l.owner?.name ?? null,
            // 按状态认，和报表的转化率一个口径（排查 C7）：客户后来被删了，customerId 会被置空，但这条线索确实转化过
            已转化: l.status === "已转化",
          })),
        },
      };
    },
  },
  {
    name: "list_projects",
    description: `列项目。项目模式下线索、商机、订单是**同一个项目的三个阶段**（${阶段们.join(" → ")}），没有单独的线索表和商机表：\
问「有哪些新线索」用 phase=线索，「手上的商机」用 phase=商机，「在交付的订单」用 phase=订单。\
默认只列进行中的（没结局）；问「流失的 / 丢的 / 交付完的 / 异常的」用 result（${结局们.join(" / ")}，或「全部」）。\
「多久没动的」用 idleDays，「公海里的」用 pooled（不给就不含公海里的）。按最近改过排，给总数和各阶段个数；每个项目带「归属」，回答按归属分开说。`,
    args: `{"phase": "${阶段们.join("/")}，可空", "node": "当前进程名，可空（客户名下已有交付结清项目、停在潜客培育的叫「后售培育」，问复购 / 老客户再起的线索用 node=后售培育；node=潜客培育 不含后售培育）", "result": "${结局们.join("/")}/全部，可空，默认只看进行中", "ownerName": "负责人姓名，可空", "keyword": "项目名或客户名里的关键词，可空", "idleDays": 至少几天没动，可空, "pooled": 只看公海里的，可空}`,
    async run(args, ctx) {
      const phase = 是阶段(args.phase) ? args.phase : null;
      const node = str(args.node, 20);
      const r = str(args.result, 10);
      // 后售培育（P-界面-63）：不是库里的节点，翻成条件（after-sale.ts）；潜客培育排掉后售的，和项目列表、数据页一致
      const 后售筛 = node === 后售培育名 ? await 后售条件() : node && 同名们("潜客培育").includes(node) ? { NOT: await 后售条件() } : null;
      const ownerName = str(args.ownerName, 20);
      const 词 = str(args.keyword, 30);
      const 天 = typeof args.idleDays === "number" && args.idleDays > 0 ? Math.floor(args.idleDays) : null;
      const where: Prisma.ProjectWhereInput = {
        ...(phase ? { phase } : {}),
        // 新旧名都认（10-31 改名）：库里可能还是旧名，按同名们一起查
        ...(node === 后售培育名 ? {} : node ? { node: { in: 同名们(node) } } : {}),
        ...(后售筛 ? { AND: [后售筛] } : {}),
        ...(r === "全部" ? {} : r && 是结局(r) ? { result: { in: 同名们(r) } } : { result: null }),
        ...(ownerName ? { ownerId: { in: (await prisma.user.findMany({ where: { name: { contains: ownerName } }, select: { id: true } })).map((u) => u.id) } } : {}),
        ...(词 ? { OR: [{ name: { contains: 词 } }, { customer: 客户按名条件(词) }] } : {}),
        ...(天 ? { updatedAt: { lt: dayjs().subtract(天, "day").toDate() } } : {}),
        // 公海里的项目只在问公海时列（P-看-03；企业版项目列表默认也不列公海项目，lib/project/list.ts 列表条件）。团队版照旧混着、行上写「在公海」
        ...(args.pooled === true ? { pooledAt: { not: null } } : 企业版() ? { pooledAt: null } : {}),
      };
      /*
        历史沟通分析回填的项目（system-created.ts「所有统计都不算」，25E）：总数、各阶段个数不算它；
        明细照旧列出（同项目列表 / 公海页），行上标「数据来源」、写明不计入，另报有几个
      */
      // 仅记录用的（X-147，还停在潜客培育）同样照列、不计入（不进统计 = 历史分析 + 仅记录用）
      const 计数where = 并条件(where, 不进统计);
      const [total0, 各阶段0, 回填数0, rows0] = await Promise.all([
        prisma.project.count({ where: 计数where }),
        prisma.project.groupBy({ by: ["phase"], where: 计数where, _count: { _all: true } }),
        prisma.project.count({ where: 并条件(where, { OR: [历史分析的, 仅记录用的] }) }),
        prisma.project.findMany({
          where, orderBy: { updatedAt: "desc" }, take: 30,
          select: {
            id: true, name: true, customerId: true, ownerId: true, phase: true, node: true, result: true, amount: true, currency: true, contractAmount: true, contractCurrency: true, source: true,
            nextStepAt: true, nextStepText: true, updatedAt: true, pooledAt: true, customer: { select: 显名列 }, exceptionCategory: { select: { name: true } },
          },
        }),
      ]);
      // E-494 2b：公海里别的业务线的项目（和没设线的人看的公海）不列，免得首页 AI 把别线公海项目的节点、金额、负责人露出来；总数按库里数（带关键词的下面按剔过的重算）
      const rows = 企业版() && rows0.some((p) => p.pooledAt)
        ? await (async () => {
          const [{ 滤掉别线公海项目 }, { 权限组织 }] = await Promise.all([import("../enterprise/pool-line"), import("../enterprise/org")]);
          const 留 = new Set((await 滤掉别线公海项目({ id: ctx.userId }, await 权限组织(), rows0.filter((p) => p.pooledAt))).map((p) => p.id));
          return rows0.filter((p) => !p.pooledAt || 留.has(p.id));
        })()
        : rows0;
      // E-494 r2：问公海项目时，总数、各阶段数、回填数也只数看得到的（别线、没设线的不数；判不出的和公海页一样数、只给名字，r3），不然个数把别线公海项目露出来
      let total = total0, 各阶段 = 各阶段0, 回填数 = 回填数0;
      if (企业版() && args.pooled === true) {
        const [池, { 权限组织 }] = await Promise.all([import("../enterprise/pool-line"), import("../enterprise/org")]);
        const org = await 权限组织();
        if (池.公海要过滤({ id: ctx.userId }, org)) {
          const 滤 = <T extends { id: string }>(行: readonly T[]) => 池.滤掉别线公海项目({ id: ctx.userId }, org, 行);
          const 数的 = await 滤(await prisma.project.findMany({ where: 计数where, select: { id: true, phase: true } }));
          total = 数的.length;
          各阶段 = [...new Set(数的.map((p) => p.phase))].map((phase) => ({ phase, _count: { _all: 数的.filter((p) => p.phase === phase).length } })) as typeof 各阶段0;
          回填数 = (await 滤(await prisma.project.findMany({ where: 并条件(where, { OR: [历史分析的, 仅记录用的] }), select: { id: true } }))).length;
        }
      }
      const [人, 可见, 后售们] = await Promise.all([
        prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((p) => p.ownerId))] } }, select: { id: true, name: true } }),
        看得到的客户(rows.map((p) => p.customerId)),
        // 输出的进程按显示名写：这一批一次判
        企业版() ? 后售项目们(rows) : Promise.resolve(new Set<string>()),
      ]);
      const 名字 = new Map(人.map((u) => [u.id, u.name]));
      const me = { id: ctx.userId };
      // 公海里同事客户的项目不露客户名（和项目页一个规矩，见 lib/project/db.ts 的 露客户）；按客户名搜到的也剔掉，免得拿名字试出来
      const 字典 = 字典of(企业版());
      // E-494 r3：判不出内贸 / 外贸的公海项目（设了线的人看得到行）和公海页一个做法：只给名字，不给阶段、节点、金额；谁都领不了，设线后才进对应线
      const 判不出们 = 企业版() && rows.some((p) => p.pooledAt) ? await (await import("../enterprise/pool-line")).公海项目判不出(rows.filter((p) => p.pooledAt).map((p) => p.id)) : new Set<string>();
      const 列 = rows.filter((p) => !词 || p.name.includes(词) || 露客户(me, p, 可见)).map((p) => 本套位置(p, 字典));
      // 带关键词时总数也按剔过的算（最多 30 个），不然「1 个项目、列出 0 个」一样露了底；历史回填的照样不算
      const 计入 = 列.filter((p) => !是历史分析(p) && !是仅记录用(p));
      const 数 = 词 ? 计入.length : total;
      const 个数 = (ph: string) => (词 ? 计入.filter((p) => p.phase === ph).length : (各阶段.find((g) => g.phase === ph)?._count._all ?? 0));
      const 回填 = 词 ? 列.length - 计入.length : 回填数;
      return {
        summary: `${数} 个项目（${阶段们.map((ph) => `${ph} ${个数(ph)}`).join("、")}）${数 + 回填 > 列.length ? `，列出最近改过的 ${列.length} 个` : ""}${回填 ? `；另有 ${回填} 个历史分析回填 / 仅记录用的项目（照列、不计入个数）` : ""}`,
        data: {
          总数: 数,
          各阶段: Object.fromEntries(阶段们.map((ph) => [ph, 个数(ph)])),
          项目: 列.map((p) => 判不出们.has(p.id) ? {
            id: p.id,
            名称: p.name,
            客户: "（公海里还判不出内贸 / 外贸的项目，只给名字）",
            归属: 归属叫法.公海,
            说明: "判不出内贸 / 外贸，谁都领不了，要系统管理员先设线；不给阶段、节点、金额",
          } : ({
            id: p.id,
            名称: p.name,
            ...(露客户(me, p, 可见) ? { customerId: p.customerId, 客户: 客户显名(p.customer) } : { 客户: "（公海里同事的客户，看不到名字）" }),
            阶段: p.phase,
            节点: 显示节点名(p.node, 后售们.has(p.id), 字典),
            结局: p.result ?? "进行中",
            ...(p.result === "异常状态" && p.exceptionCategory ? { 异常类别: p.exceptionCategory.name } : {}),
            // 订单阶段以合同金额（合同币种）为准，合同金额空才用金额（lib/project/order-amount.ts）；商机、线索照旧
            "订单金额（合同优先）": 订单展示金额(p).数,
            币种: 订单展示金额(p).币种,
            负责人: p.pooledAt ? "在公海" : (名字.get(p.ownerId) ?? "已不在的成员"),
            归属: p.pooledAt ? 归属叫法.公海 : p.ownerId === ctx.userId ? 归属叫法.我 : 归属叫法.别人,
            下一步: p.nextStepText ?? null, 下一步时间: p.nextStepAt ? dayjs(p.nextStepAt).format("YYYY-MM-DD") : null,
            多久没动: `${dayjs().diff(p.updatedAt, "day")} 天`,
            ...(是历史分析(p) ? { 数据来源: `${来源字(p.source)}（旧沟通还原的，不计入个数和统计）` } : {}),
            ...(是仅记录用(p) ? { 数据来源: `${来源字(p.source)}（为记一条沟通建的，不算在推、不计入个数和统计）` } : {}),
          })),
        },
      };
    },
  },
  {
    /*
      签约是这个 CRM 里最重要的一件事，却一直只有聚合没有名单：
      问「这个月签了哪几单、分别是谁」，query_metric 只能回一个 {全部: 19800}。
      老板问这句的频率不低于问渠道——所以单开一个列表工具，别让模型拿总额去圆名单。
    */
    name: "list_contracts",
    description:
      "列签约记录（已经成交的单子：谁、多少钱、什么时候签的），按签约日期从近到远。" +
      "问「这个月签了哪几单」「李四这个季度签了多少」「小红这个渠道签了哪些」用它。" +
      "只要总数不要名单时用 query_metric(contract_amount / contract_count)。",
    args: '{"from": "YYYY-MM-DD，可空", "to": "YYYY-MM-DD，可空（含当天）", "customerName": "客户姓名，可空", "ownerName": "销售负责人姓名，可空", "channelName": "渠道名称（也可写渠道触点：公司资源 / 客户介绍），可空"}',
    async run(args) {
      // 写反了换过来，别回一个空名单让人以为真没签
      const 区间 = 日期区间(args.from, args.to);
      if (!区间) return { summary: "日期不合法", data: { error: "from / to 要写成 YYYY-MM-DD" } };
      const { from, to } = 区间;
      const name = str(args.customerName, 20);
      const owner = str(args.ownerName, 20);
      const channel = str(args.channelName, 20);
      // ContractOwner 只存 id、不连外键（停用的人不删）：先按名字找到这些人
      const 叫这个名字的 = owner ? (await prisma.user.findMany({ where: { name: { contains: owner } }, select: { id: true } })).map((u) => u.id) : [];
      const where = {
        // to 含当天：用户说「到 9 月 30 日」指的是那天签的也算
        ...(区间条件({ from, to }) ? { signedAt: 区间条件({ from, to })! } : {}),
        ...(name || owner || channel
          ? {
              customer: {
                ...(name ? { name: { contains: name } } : {}),
                ...(channel ? 按渠道或触点(channel) : {}),
              },
            }
          : {}),
        /*
          「李四签了多少」按**签约那一刻**的负责人算，和数据页、query_metric 同一个口径（ContractOwner，排查 X2）。
          没有这一行的老签约退回按客户现在的负责人。原来一律按现在的：数据页说张三 3 万，问 AI 张三签了哪些，它说没有
        */
        ...(owner
          ? {
              OR: [
                { owner: { is: { salesOwnerId: { in: 叫这个名字的 } } } },
                { owner: { is: null }, customer: { salesOwner: { name: { contains: owner } } } },
              ],
            }
          : {}),
      };
      const [total, 合计, rows] = await Promise.all([
        prisma.contract.count({ where }),
        prisma.contract.findMany({ where, select: { amount: true, ...带币种.签约 } }),
        prisma.contract.findMany({
          where,
          orderBy: { signedAt: "desc" },
          take: 30,
          select: {
            id: true, amount: true, signedAt: true, remark: true, ...带币种.签约,
            customer: { select: { ...显名列, salesOwner: { select: { id: true, name: true, email: true } }, channelOwner: { select: { id: true, name: true, email: true } }, channel: { select: { name: true } }, touchpoint: true } },
            owner: { select: { salesOwnerId: true, channelOwnerId: true } },
          },
        }),
      ]);
      // 按币种分开（不换汇）：「US$ 3,200 · ¥ 19,800」
      const 总额 = 合计文字(签约合计(合计));
      const 归属 = await 签约归属人(rows);
      const 段 = [from && `${from.format("YYYY-MM-DD")} 起`, to && `${to.format("YYYY-MM-DD")} 止`, name && `客户「${name}」`, owner && `负责人 ${owner}`, channel && `渠道 ${channel}`].filter(Boolean).join("、");
      return {
        // 总额要给全量的，不是这 30 行的和——否则超过 30 单时它会报一个偏小的数
        summary: total ? `${段 ? `${段}：` : ""}${total} 笔，合计 ${总额}${total > rows.length ? `（列出最近 ${rows.length} 笔）` : ""}` : `没有${段 ? `${段}的` : ""}签约记录`,
        data: {
          总数: total,
          总额,
          已列出: rows.length,
          签约: rows.map((c) => ({
            customerId: c.customer.id,
            客户: 客户显名(c.customer),
            金额: 签约金额(c),
            币种: 签约币种(c),
            签约日: dayjs(c.signedAt).format("YYYY-MM-DD"),
            负责人: 归属.销售(c)?.name ?? null,
            渠道: c.customer.channel?.name ?? null,
            触点: c.customer.touchpoint || null,
            备注: c.remark || null,
          })),
        },
      };
    },
  },
  {
    /*
      团队名单。原来「我们有几个销售」「谁是渠道负责人」够不着——
      query_metric 按 sales 分组只能列出**有数据的**那几个人，
      刚入职、这个月还没开单的一个都不出现，和「有哪些渠道」当初那个坑一模一样。
    */
    name: "list_users",
    description: "列这个工作区里的人：姓名、岗位、角色、手上多少客户、负责几个渠道。问「团队里有哪些人」「我们有几个销售」「谁是渠道负责人」用它。",
    args: '{"keyword": "姓名里的关键词，可空", "includeInactive": true|false 可空，默认不列停用的}',
    async run(args) {
      const kw = str(args.keyword, 20);
      const rows = await prisma.user.findMany({
        where: { email: { not: 无负责人占位邮箱 }, ...(kw ? { name: { contains: kw } } : {}), ...(args.includeInactive === true ? {} : { active: true }) },
        orderBy: { createdAt: "asc" },
        take: 50,
        select: {
          id: true, name: true, title: true, role: true, active: true,
          _count: { select: { salesCustomers: true, channels: true } },
        },
      });
      return {
        summary: rows.length ? `${rows.length} 人：${rows.slice(0, 6).map((u) => u.name).join("、")}${rows.length > 6 ? "…" : ""}` : "没有匹配的成员",
        data: rows.map((u) => ({
          id: u.id,
          姓名: u.name,
          岗位: u.title,
          角色: u.role === "ADMIN" ? "管理员" : u.role === "MANAGER" ? "主管" : "销售",
          负责客户: u._count.salesCustomers,
          负责渠道: u._count.channels,
          状态: u.active ? "在职" : "已停用",
        })),
      };
    },
  },
  {
    name: "search_followups",
    description: "在**所有**跟进记录里按关键词跨人搜（「谁提过预算」「哪几个人说过要对比方案」），自动连同义词一起搜（预算＝费用＝学费＝价格），不用换词重试。读某一位客户的完整跟进用 get_customer。公海客户身上的不搜；每条带客户「归属」（我负责的 / 同事或下属负责的），回答按归属分开说。",
    args: '{"keyword": "内容里的关键词", "days": 最近多少天，可空, "mine": true|false 可空}',
    async run(args, ctx) {
      const q = str(args.keyword, 30);
      if (!q) return { summary: "没给关键词", data: { error: "keyword 必填" } };
      const days = typeof args.days === "number" && args.days > 0 ? Math.min(args.days, 365) : null;
      /*
        同义词一起搜。库里写的是「费用」而人问的是「预算」——这一步不做的话，
        工具如实回「0 条」，模型只能停下来问人「要不要换个词再搜一遍」，
        而那次来回本来可以不发生（见 lib/agent/synonyms.ts）。
      */
      const 词们 = 扩同义词(q);
      const where: Prisma.FollowUpWhereInput = {
        OR: 词们.flatMap((w) => [{ content: { contains: w } }, { title: { contains: w } }]),
        // 公海客户身上的沟通不跨人搜出来（P-看-03：公海只在公海页签；要看去公海页点那一位）
        ...(企业版() ? { customer: { pool: { is: null } } } : {}),
        // 「最近 N 天」从 N 天前的零点起算，和 my_recap、query_records 一个口径（排查 C7）
        ...(days ? { occurredAt: { gte: dayjs().subtract(days, "day").startOf("day").toDate() } } : {}),
        ...(args.mine === true ? { ownerId: ctx.userId } : {}),
      };
      // 企业版：挂在我看不到的项目上的沟通不搜出来、也不进总数（P-看-12，同 get_customer）。非企业版 null 照旧
      const 可见跟进 = await 跨客户跟进可见条件(await 读我(ctx.userId));
      if (可见跟进) where.AND = [可见跟进];
      const [total, rows] = await Promise.all([
        prisma.followUp.count({ where }),
        prisma.followUp.findMany({
          where, orderBy: { occurredAt: "desc" }, take: 15,
          select: { content: true, type: true, occurredAt: true, customer: { select: { ...显名列, salesOwnerId: true } }, owner: { select: { name: true } } },
        }),
      ]);
      // 说清到底搜了哪些词：答案里出现「费用」而用户问的是「预算」时，人要能看懂为什么
      const 搜了 = 词们.length > 1 ? `「${词们.slice(0, 4).join("」「")}」` : `「${q}」`;
      return {
        summary: `${total} 条提到${搜了}${total > rows.length ? `（列出最近 ${rows.length} 条）` : ""}`,
        data: {
          搜的词: 词们,
          总数: total,
          记录: rows.map((f) => ({
            customerId: f.customer.id,
            客户: 客户显名(f.customer),
            归属: 客户归属(ctx.userId, f.customer),
            时间: dayjs(f.occurredAt).format("YYYY-MM-DD"),
            类型: FOLLOW_TYPE_MAP[f.type]?.label ?? f.type,
            跟进人: f.owner?.name ?? null,
            // 截断：搜索给的是线索，要读全文再去 get_customer
            内容: f.content.slice(0, 200),
          })),
        },
      };
    },
  },
  proposeTool("propose_status_change", "建议改一位客户的状态。", '{"id": "客户 id", "to": "新状态", "reason": "一句话：为什么"}', "set_status"),
  proposeTool("propose_followup", "建议记一条跟进记录（比如人刚跟你口述了一次沟通）。", '{"id": "客户 id", "type": "电话沟通/线上会议/上门拜访/邮件沟通/短信沟通/WhatsApp/微信沟通/跟进任务/跟进提醒/其他记录", "title": "可选，一句话标题", "content": "这次聊了什么", "occurredAt": "可选，这次沟通已经发生的时间，YYYY-MM-DD HH:mm，不给就算刚刚；不是下次约的时间", "reason": "一句话：为什么"}', "add_followup"),
  proposeTool("propose_plan", "建议排一次下次跟进计划。", '{"id": "客户 id", "subject": "下次谈什么", "plannedAt": "YYYY-MM-DD HH:mm", "method": "电话沟通/线上会议/上门拜访/邮件沟通/微信沟通", "reason": "一句话：为什么"}', "add_plan"),
  proposeTool(
    "propose_lead",
    "建议新建一条线索。只知道名字也要提，留空的字段人会在卡片上补。卡上有「分配方式」一格（指定分配 / 自动分配 / 暂不分配等，市场成员默认自动分配），还有负责人、分配方向、指定分配时间、指定回复时间：人说要自动分配、分给谁、定时分，告诉他在卡上选好再确认，不要说卡上没有对应的填写位置。",
    '{"name": "线索名称/姓名，不知道就空着；不要填号码", "contact": "联系人，可空；不要填号码", "numbers": [{"type": "手机/座机/微信/邮箱/WhatsApp/阿里国际站ID/传真/Telegram", "value": "号码"}], "source": "来源 / 渠道，人说了就原样给，可空", "status": "状态，可空", "remark": "备注，可空；需求、预算写这里；国家城市地址、职位、下一步、分给谁别写进来", "assignTo": "分给谁：人说了交给哪位同事就原样给姓名，可空", "country": "国家/地区，可空；给了城市就给上（国内给「中国」）", "province": "省/州，可空", "city": "城市，可空", "district": "区/县，可空", "address": "详细地址，可空", "position": "联系人职位，可空", "指定回复开始": "客户要求联系的开始时间 YYYY-MM-DD HH:mm，可空", "指定回复结束": "截止时间 YYYY-MM-DD HH:mm，可空", "nextAt": "下一步时间 YYYY-MM-DD，可空", "nextStep": "下一步计划，可空", "bizLine": "内贸/外贸/暂不分配，有把握才给", "regionTo": ["客户/联系人/项目：国家城市是谁的，说不清就不给（卡上默认勾客户所在区域，人可改）"], "reason": "一句话：为什么"}',
    "add_lead",
    { needsCustomer: false },
  ),
  proposeTool(
    "propose_customer_update",
    "建议修改一位客户档案里的字段。负责人 / 渠道 / 推荐人给**名字**（salesOwnerName / channelName / referrerName），不要给 id，重名时会拒绝。",
    '{"id": "客户 id", "changes": {"要改的字段名": "改成什么"}, "reason": "一句话：为什么"}',
    "update_customer",
  ),
  proposeTool(
    "propose_contract",
    "建议记一笔签约（已经成交、要入账的那笔钱）。商机是在谈，签约是谈成了。",
    '{"id": "客户 id", "amount": 金额数字, "currency": "币种代码如 USD/EUR，可空（空 = 看 amount 里写的记号：没写记号或记号也能算本位币 = 本位币，写了「$ / USD」「¥ / 元」等别的 = 按记号）", "signedAt": "YYYY-MM-DD", "remark": "可空", "reason": "一句话：为什么"}',
    "add_contract",
  ),
  /**
   * 通用查询。**别的工具答不了的问题，交给它。**
   *
   * 十一个专用工具各自只认自己那几个参数，于是一整类真实问法没人接：
   * 联系人根本没有工具（「有几个联系人是母亲」）、不能排序（「哪条线索最久没动」）、
   * 不能跨表（「9 月签约的学员里哪几个是小红老师带来的」）。
   *
   * 它**不写 SQL**，只填一段受限的规格（见 lib/agent/query.ts）——
   * 那些 SQL 护栏在这儿不是拦住的，是表达不出来。
   *
   * 排在专用工具后面登记是有意的：模型按顺序读工具表，能用专用工具解决的
   * 不该绕到这儿来（专用工具的返回更贴合问题，过程条也更好读）。
   */
  {
    name: "query_records",
    description: query_records说明(false),
    args: query_records参数(false),
    async run(args, ctx) {
      /*
        校验失败**不抛异常**，而是当成一次正常的工具结果返回错误说明。
        抛出去的话 run.ts 只会记一句「工具出错」，模型看不到哪儿错了；
        而这些错误信息全是「没有『意向高』这个取值，只能是：…」这种照着改一次就对的话。
      */
      let 规格;
      try {
        规格 = 校验规格(args, ctx.b, { 只用项目: 企业版() && ctx.b.projectMode === true });
      } catch (e) {
        // 错误原话就是改法（哪个字段 / 取值不对、能填什么）；再给一句怎么用它，模型照着改一次就对（批次 20b）
        return {
          summary: "查询写得不对",
          data: { error: e instanceof Error ? e.message : "查询规格不合法", 怎么改: "照 error 里列的可用项只改错的那一处，再调一次 query_records；别换个写法重新猜，也别据此回答「查不到」" },
        };
      }
      // 电话藏着的人不能按号码筛、排、分组（Y27）：号码打了码，按「电话包含 1234」一筛还是能试出是谁
      if (用到电话(规格, ctx.b) && (await 号码藏着(ctx.userId)))
        return { summary: "电话对你不可见", data: { error: "你的字段权限里电话是隐藏的，不能按电话筛选、排序或分组。换别的字段查。" } };

      // 痛点标注、合同状态按字段权限可能是「藏」：结果里不给，也不能拿来筛、排、分组（同电话）
      const 藏列 = new Set<string>();
      if (规格.表 === "项目") {
        const 级别 = await 字段权限of(ctx.userId);
        if (级别("痛点标注") === "藏") 藏列.add("painPoints");
        if (级别("合同状态") === "藏") 藏列.add("contractStatus");
        const 用到列 = [...规格.条件.map((c) => c.字段), ...(规格.排序 ? [规格.排序.字段] : []), ...(规格.分组 ? [规格.分组] : [])]
          .map((f) => 认字段("项目", f, ctx.b).列);
        if (用到列.some((l) => 藏列.has(l)))
          return { summary: "字段对你不可见", data: { error: "你的字段权限里痛点标注 / 合同状态是隐藏的，不能按它筛选、排序或分组。换别的字段查。" } };
      }
      if (规格.关联 && 关联们[规格.关联.路径].到 === "项目") {
        const 级别 = await 字段权限of(ctx.userId);
        const 藏 = new Set([...(级别("痛点标注") === "藏" ? ["painPoints"] : []), ...(级别("合同状态") === "藏" ? ["contractStatus"] : [])]);
        if (规格.关联.条件.some((c) => 藏.has(认字段("项目", c.字段, ctx.b).列)))
          return { summary: "字段对你不可见", data: { error: "你的字段权限里痛点标注 / 合同状态是隐藏的，不能按它筛选。" } };
      }

      /*
        条件里写的是人名 / 部门名，库里存的是 id：先查一次库对上。重名的都算；
        先精确后模糊（「小王」对不上全名时按包含找），都对不上就照实说，不瞎猜。
      */
      const 名字 = 用到的名字(规格, ctx.b);
      const 映射: 名映射 = { 人: new Map(), 部门: new Map() };
      // 「节点」比后售培育 / 潜客培育时先取好后售条件（query.ts 名映射.后售）
      if (企业版() && 用到后售培育(规格, ctx.b)) 映射.后售 = await 后售条件();
      for (const n of 名字.人) {
        let 们 = await prisma.user.findMany({ where: { name: n }, select: { id: true } });
        if (!们.length) 们 = await prisma.user.findMany({ where: { name: { contains: n } }, select: { id: true } });
        if (!们.length) return { summary: `没有叫${n}的同事`, data: { error: `没有叫「${n}」的同事。换个写法，或先用 query_records 查「同事」表看全名。` } };
        映射.人.set(n, 们.map((u) => u.id));
      }
      for (const n of 名字.部门) {
        let 们 = await prisma.entDept.findMany({ where: { name: n }, select: { id: true } });
        if (!们.length) 们 = await prisma.entDept.findMany({ where: { name: { contains: n } }, select: { id: true } });
        if (!们.length) return { summary: `没有叫${n}的部门`, data: { error: `没有叫「${n}」的部门。先查「部门」表看全名。` } };
        映射.部门.set(n, 们.map((d) => d.id));
      }

      const 话 = `${ctx.页面筛选 && Object.keys(ctx.页面筛选).length ? "当前客户页范围；" : ""}${说人话(规格, ctx.b)}`;
      const compiled = 编译(规格, ctx.b, 映射);
      const { orderBy, take } = compiled;
      let where = compiled.where;
      const 页面条件 = ctx.页面筛选 && Object.keys(ctx.页面筛选).length ? await 客户筛选条件(ctx.页面筛选, ctx.userId) : undefined;
      if (页面条件) {
        if (规格.表 === "客户") where = { AND: [where, 页面条件] };
        else if (["商机", "签约", "联系人", "跟进记录", "跟进计划", "任务", "项目"].includes(规格.表)) where = { AND: [where, { customer: { is: 页面条件 } }] };
        else return { summary: "当前范围是客户", data: { error: `当前客户页筛选不能用于${规格.表}，请移除页面上下文后查询。` } };
      }
      // 企业版「客户」表不带页面筛选时不含公海里的（P-看-03，同 search_customers）；公海里的客户查「公海」表
      else if (规格.表 === "客户" && 企业版()) where = { AND: [where, { pool: { is: null } }] };
      // 跟进记录按跟进可见条件收（P-看-12，同 search_followups）：同一客户下同事负责、我看不到的项目上的沟通不给，计数、分组、取行共用这个 where；不是企业版 = null 不变
      if (规格.表 === "跟进记录") {
        const 可见跟进 = await 跨客户跟进可见条件(await 读我(ctx.userId));
        if (可见跟进) where = { AND: [where, 可见跟进] };
      }
      const 表定义 = 查询表(规格.表, ctx.b);
      /*
        回款、线索验证、提成这几张表不在团队限定层里（lib/team-scope.ts 只管客户、项目那一串），
        这里手动收到「看得到的项目」上，和项目详情页同一口径；提成再按 能看提成 过一遍（同提成卡）。
      */
      if (["项目回款", "线索验证", "提成", "提成分配"].includes(规格.表)) {
        const 我 = await 限定的我(prisma);
        const 提成表 = 规格.表 === "提成" || 规格.表 === "提成分配";
        const 本人 = 提成表 ? await prisma.user.findUnique({ where: { id: ctx.userId }, select: { id: true, role: true } }) : null;
        // 企业版提成一律按 能看提成 过（11-01 只认业务角色，账号管理员不再整张放行）；别的版本照旧老板看全部
        if (我 !== null || (提成表 && (企业版() || 本人?.role !== "ADMIN"))) {
          const 项目们 = await prisma.project.findMany({ select: { id: true, ownerId: true, pooledAt: true } });
          let ids = 项目们.map((p) => p.id);
          if (提成表 && 本人) {
            const org = await 读组织();
            const 组员 = await prisma.projectMember.findMany({ where: { projectId: { in: ids }, inviteStatus: "JOINED" }, select: { projectId: true, userId: true } });
            const 在组of = new Map<string, Set<string>>();
            for (const m of 组员) (在组of.get(m.projectId) ?? 在组of.set(m.projectId, new Set()).get(m.projectId)!).add(m.userId);
            ids = 项目们.filter((p) => 能看提成(本人, p, 在组of.get(p.id) ?? new Set(), org)).map((p) => p.id);
          }
          where = { AND: [where, { projectId: { in: ids } }] };
        }
      }
      /*
        E-494 r5：带条件、分组、只计数的查询，公海里看不到的行（别线、判不出线、没设线者）不能进 where：
        否则条数、分组值、条件命中本身就把别线公海客户 / 项目的内容露出来（按号码查联系人等于确认号码属于谁）。
        公海行只留这个人能领的（本线、判得出线的）；项目表只用名字筛的不拦（名字本来就给，查重用）。
        表 = 项目 / 公海 / 挂在客户下的表 / 挂在项目下的表；其余表不带公海行
      */
      let 排了公海 = false;
      let 公海筛: { 非公海: Record<string, unknown> | null; 公海: Record<string, unknown>; 选键: Record<string, unknown>; 可领有: (r: Record<string, unknown>) => boolean } | null = null;
      if (企业版()) {
        const 池 = await import("../enterprise/pool-line");
        const 字段们 = 表定义.字段 as Record<string, { 列: string }>;
        const 只用名字 = 规格.表 === "项目" && !规格.分组 && !规格.只计数 && 规格.条件.length > 0 && 规格.条件.every((c) => 字段们[c.字段]?.列 === "name") && !规格.关联;
        const 要排 = !!规格.分组 || !!规格.只计数 || 规格.条件.length > 0 || !!规格.关联;
        const 挂项目表 = 关联们[`${规格.表}.项目` as keyof typeof 关联们]?.列 === "project" && 规格.表 !== "项目" && 规格.表 !== "跟进记录";
        if (要排 && !只用名字 && (规格.表 === "项目" || 规格.表 === "公海" || 客户挂表.includes(规格.表) || 挂项目表)) {
          const 可领 = await 池.公海可领ids({ id: ctx.userId }, await 读组织());
          if (可领) {
            /*
              r6：公海行不拼 IN 名单（正式库公海 6 万多条，每个销售都超）：不在公海的行走数据库原样查，
              在公海的行先按原条件取候选（只取判线要的键），在内存里用 20 秒线缓存筛掉看不到的，再在内存里计数 / 分组
            */
            const 筛 = 规格.表 === "项目"
              ? { 非公海: { pooledAt: null }, 公海: { pooledAt: { not: null } }, 选键: { id: true }, 可领有: (r: Record<string, unknown>) => 可领.项目.has(String(r.id)) }
              : 规格.表 === "公海"
                ? { 非公海: null, 公海: {}, 选键: { customerId: true }, 可领有: (r: Record<string, unknown>) => 可领.客户.has(String(r.customerId)) }
                : 挂项目表
                  ? { 非公海: { project: { is: { pooledAt: null } } }, 公海: { project: { is: { pooledAt: { not: null } } } }, 选键: { project: { select: { id: true } } }, 可领有: (r: Record<string, unknown>) => 可领.项目.has(String((r.project as { id: string } | null)?.id ?? "")) }
                  : 规格.表 === "跟进记录"
                  ? 跟进记录公海筛(可领)
                  : { 非公海: { customer: { is: { pool: { is: null } } } }, 公海: { customer: { is: { pool: { isNot: null } } } }, 选键: { customerId: true }, 可领有: (r: Record<string, unknown>) => 可领.客户.has(String(r.customerId)) };
            公海筛 = 筛;
            排了公海 = true;
          }
        }
      }
      // 白名单已经把表名收死了，这里的动态取用是安全的
      const 表 = (prisma as unknown as Record<string, {
        count: (a: unknown) => Promise<number>;
        findMany: (a: unknown) => Promise<Record<string, unknown>[]>;
        groupBy: (a: unknown) => Promise<Record<string, unknown>[]>;
      }>)[表定义.模型];

      // 沟通条数默认只算有效沟通（P-沟通-16）：问「跟进记录有多少 / 按谁分组数」时数有效的，不算有效沟通的另说一个数；列出来看的明细不筛
      const 数有效 = 规格.表 === "跟进记录" && (规格.只计数 || !!规格.分组);
      const 数的where = 数有效 ? { AND: [where, 只算有效] } : where;
      // 公海行候选：在公海的行按原条件取（只取判线的键 + 分组列），内存里筛掉这个人看不到的
      const 公海候选 = async (额外列: string[], 底where: unknown = 数的where) => {
        const f = 公海筛!;
        const rs = await 表.findMany({ where: { AND: [底where, f.公海] }, select: { ...f.选键, ...Object.fromEntries(额外列.map((c) => [c, true])) } });
        return rs.filter((r) => f.可领有(r));
      };
      const 数条数 = async (底where: unknown) => 公海筛
        ? (公海筛.非公海 ? await 表.count({ where: { AND: [底where, 公海筛.非公海] } }) : 0) + (await 公海候选([], 底where)).length
        : await 表.count({ where: 底where });
      const 总数 = await 数条数(数的where);
      const 无效沟通数 = 数有效 ? await 数条数({ AND: [where, 只算无效] }) : 0;
      /*
        联系人页还列着「未归属」的人（从客户上移出的，UnassignedContact，0.46.14），这张表里没有他们。
        不加条件数联系人时说一声，不然 AI 报 18、页面写 20，人以为丢了两个（2026-10-01 排查 C4）。
        带了条件就不说：未归属那张表没按同样的条件筛过，硬加进去反而是错的。
      */
      const 未归属 = 规格.表 === "联系人" && 规格.条件.length === 0 && !规格.关联 ? await prisma.unassignedContact.count() : 0;
      const 公海话 = "；公海里你看不到的（别的业务线、还没判出业务线、或你还没设业务线）没算进来";
      const 补一句 = (未归属 ? `；另有 ${未归属} 位未归属联系人（从客户上移出的）不在这张表里，联系人页里看得到` : "")
        + (无效沟通数 ? `；另有 ${无效沟通数} 条不算有效沟通，没数进来` : "")
        + (排了公海 ? 公海话 : "");
      const 额外可见 = { ...(未归属 ? { 未归属联系人: 未归属 } : {}), ...(无效沟通数 ? { 无效沟通条数: 无效沟通数 } : {}) };

      /*
        跟进状态、决策状态按设置里改过的显示名说（排查 C7）：存的还是「已试听」，
        设置里改成了「已演示」，别处都显示「已演示」，AI 分组出来却是「已试听」。
      */
      const 显示 = (列: string, v: unknown) =>
        (列 === "followStatus" || 列 === "decisionStatus") && typeof v === "string" ? statusLabel(ctx.b, v)
          : 规格.表 === "节点记录" && 列 === "kind" && typeof v === "string" ? 节点记录类型叫法[v] ?? v
          : v;

      if (规格.分组) {
        const 列 = (表定义.字段 as Record<string, { 列: string; 名: string; 型: string }>)[规格.分组];
        let g: Record<string, unknown>[];
        if (公海筛) {
          const 并 = new Map<string, { v: unknown; n: number }>();
          const 加 = (v: unknown, n: number) => { const k = v instanceof Date ? `d${v.getTime()}` : String(v); const e = 并.get(k); if (e) e.n += n; else 并.set(k, { v, n }); };
          if (公海筛.非公海) for (const r of await 表.groupBy({ by: [列.列], where: { AND: [数的where, 公海筛.非公海] }, _count: { _all: true } })) 加(r[列.列], (r._count as { _all: number })._all);
          for (const r of await 公海候选([列.列])) 加(r[列.列], 1);
          g = [...并.values()].map((e) => ({ [列.列]: e.v, _count: { _all: e.n } }));
        } else g = await 表.groupBy({ by: [列.列], where: 数的where, _count: { _all: true } });
        const 叫 = await 名字表(g, [列]);
        const 行 = g
          .map((r) => ({ [列.名]: 叫(列.列, r[列.列]) ?? 显示(列.列, r[列.列]) ?? "(空)", 条数: (r._count as { _all: number })._all }))
          .sort((a, b) => (b.条数 as number) - (a.条数 as number))
          .slice(0, 分组上限);
        return { summary: `${话} → ${行.length} 组，共 ${总数} 条${补一句}`, data: { 查询: 话, 总数, 分组: 行, ...额外可见 } };
      }

      if (规格.只计数) {
        return { summary: `${话} → ${总数} 条${补一句}`, data: { 查询: 话, 总数, ...额外可见 } };
      }

      const 选 = Object.fromEntries(
        Object.values(表定义.字段 as Record<string, { 列: string }>).filter((f) => !藏列.has(f.列)).map((f) => [f.列, true]),
      );
      const 日历列 = calendarColumns[规格.表] ?? {};
      const 内部日历列 = Object.values(日历列);
      // 挂在项目下的表顺带给项目名，项目表顺带给客户名（看不到的客户不给名字，同项目详情页 露客户）
      const 挂项目 = 关联们[`${规格.表}.项目` as keyof typeof 关联们]?.列 === "project";
      const 跟进挂项目 = 企业版() && 规格.表 === "跟进记录";
      const 带 = {
        ...(挂项目 ? { project: { select: { name: true, id: true, pooledAt: true } } } : {}),
        // E-494 r8：跟进记录挂项目走 projectNode（FollowUpProject），带出所属项目（名字、是否公海），和别的挂项目表同一口径
        ...(跟进挂项目 ? { projectNode: { select: { project: { select: { name: true, id: true, pooledAt: true } } } } } : {}),
        ...(规格.表 === "项目" ? { customerId: true, customer: { select: 显名列 } } : {}),
        // E-494 r3：挂在客户下的表带上客户 id，结果组好后按所属客户是不是只给名字的公海客户收一遍（下面 终结果）
        ...(客户挂表.includes(规格.表) ? { customerId: true } : {}),
      };
      const 主键 = 表定义.主键 ?? "id";
      const select = { [主键]: true, ...选, ...带, ...Object.fromEntries(内部日历列.map(k => [k, true])) };
      const 排序列 = orderBy ? Object.keys(orderBy)[0] : undefined;
      const 取行 = (n: number | undefined, sel: Record<string, unknown> = select) => 排序列 && 日历列[排序列]
        ? readCalendarSorted(args => 表.findMany(args), where, sel, n as number, 排序列, 日历列[排序列], orderBy![排序列])
        : 表.findMany({ where, orderBy, take: n, select: sel });
      let rows: Record<string, unknown>[];
      let 没列全: number | null = null;
      if (公海筛) {
        /*
          公海里看不到的行在内存里滤掉；滤完不够 take 条就放大一轮再取。
          放大取的是轻量列（主键 + 判线键 + 排序列），n 封顶 2 万；滤出前 take 条后按主键取一次整行（r7，E-494 审查 r6 必改 1）
        */
        const f = 公海筛;
        const 挂客户 = 规格.表 !== "项目" && 规格.表 !== "公海" && !挂项目;
        const 轻 = 公海放大轻量列({ 主键, 选键: f.选键, 表: 规格.表, 挂项目, 挂客户, 跟进挂项目, 排序列, 内部日历列 });
        const 留 = (rs: Record<string, unknown>[]) => rs.filter((r) => {
          const 跟进项目 = 跟进挂项目 ? (r.projectNode as { project?: { pooledAt?: Date | null } | null } | null) : null;
          const 在公海 = 跟进挂项目 && 跟进项目 ? !!跟进项目.project?.pooledAt : 规格.表 === "项目" ? !!r.pooledAt : 规格.表 === "公海" ? true : 挂项目 ? !!(r.project as { pooledAt?: Date | null } | null)?.pooledAt : !!(r.customer as { pool?: unknown } | null)?.pool;
          return !在公海 || f.可领有(r);
        });
        let n = take as number;
        for (;;) {
          const 多 = await 取行(n, 轻);
          const 好 = 留(多);
          if (好.length >= (take as number) || 多.length < n || n >= 公海放大上限) {
            if (好.length < (take as number) && 多.length >= n) { 没列全 = 好.length; }
            const ids = 好.slice(0, take as number).map((r) => r[主键]);
            const 全 = ids.length ? await 表.findMany({ where: { [主键]: { in: ids } }, select }) : [];
            const 序 = new Map(全.map((r) => [r[主键], r]));
            rows = ids.map((id) => 序.get(id)).filter((r): r is Record<string, unknown> => !!r);
            break;
          }
          n = Math.min(n * 8, 公海放大上限);
        }
      } else rows = await 取行(take);
      // 跟进记录的所属项目从 projectNode 里拿出来，当成和别的挂项目表一样的 project（名字、是否公海）
      if (跟进挂项目) rows = rows.map(({ projectNode, ...其余 }) => ({ ...其余, project: (projectNode as { project?: unknown } | null)?.project ?? null }));
      // 列名换成中文名再喂回模型：它看到的和过程条上写的是同一套说法
      const 中文 = Object.fromEntries(
        Object.values(表定义.字段 as Record<string, { 列: string; 名: string }>).map((f) => [f.列, f.名]),
      );
      /*
        **电话要打码**（共享工作区）。这个工具一口气开了四张带电话的表
        （客户 / 线索 / 联系人 / 渠道），是这个洞最宽的一处。
        按列名认，不按中文名认——中文名是显示用的，可能重复也可能改。
      */
      const 号 = 脱敏(ctx);
      const 是电话 = (列: string) => 列 === "phone";
      const 叫 = await 名字表(rows, Object.values(表定义.字段 as Record<string, { 列: string; 型: string }>));
      const 露 = 规格.表 === "项目"
        ? await (async () => {
            const 看得到 = await 看得到的客户(rows.map((r) => String(r.customerId)));
            return (r: Record<string, unknown>) => 露客户({ id: ctx.userId }, { customerId: String(r.customerId), ownerId: String(r.ownerId), pooledAt: r.pooledAt as Date | null }, 看得到);
          })()
        : () => true;
      const 结果 = rows.map((r) =>
        Object.fromEntries(
          Object.entries(r).filter(([k]) => !内部日历列.includes(k) && k !== "customerId").map(([k, v]) => [
            k === "project" ? "所属项目" : k === "customer" ? "所属客户" : 中文[k] ?? k,
            k === "project" ? (v as { name: string } | null)?.name ?? null
              : k === "customer" ? (露(r) ? (v ? 客户显名(v as Parameters<typeof 客户显名>[0]) : null) : "（客户对你不可见）")
              : 叫(k, v) ?? (是电话(k) && typeof v === "string" ? 号(v) : 日历列[k] && typeof r[日历列[k]] === "string" ? r[日历列[k]] : v instanceof Date ? dayjs(v).format("YYYY-MM-DD") : 显示(k, v)),
          ]),
        ),
      );
      // E-494 r2：「公海」表里别线 / 判不出 / 没设线的人看的公海客户只给名字（退回人、原因、时间也不给）
      const 终结果 = 规格.表 === "公海"
        ? await (async () => {
            const 只名字 = await 只给名字的公海客户(ctx, rows.map((r) => String(r.customerId)));
            if (!只名字.size) return 结果;
            const 名们 = new Map((await prisma.customer.findMany({ where: { id: { in: [...只名字] } }, select: 显名列 })).map((c) => [c.id, 客户显名(c)]));
            return rows.map((r, i) => 只名字.has(String(r.customerId)) ? { 客户: 名们.get(String(r.customerId)) ?? "（看不到名字）", 说明: 只给名字话 } : 结果[i]);
          })()
        : 企业版() && 规格.表 === "项目"
          ? await (async () => {
            // 公海项目：别线 / 判不出 / 没设线者看的只给名字，和「公海」表、列项目同一把尺（判不出也滤）；行留着、总数不变（只是不给内容）
            const 公海行 = rows.filter((r) => r.pooledAt);
            if (!公海行.length) return 结果;
            const [池, { 权限组织 }] = await Promise.all([import("../enterprise/pool-line"), import("../enterprise/org")]);
            const 留 = new Set((await 池.滤掉别线公海项目({ id: ctx.userId }, await 权限组织(), 公海行.map((r) => ({ id: String(r.id) })), { 判不出也滤: true })).map((r) => r.id));
            return rows.map((r, i) => !r.pooledAt || 留.has(String(r.id)) ? 结果[i] : { 项目: typeof r.name === "string" ? r.name : "（看不到名字）", 说明: 只给名字话 });
          })()
          : 企业版() && (挂项目 || 跟进挂项目) && 规格.表 !== "项目" && (rows.some((r) => (r.project as { pooledAt?: Date | null } | null)?.pooledAt) || 跟进挂项目)
            ? await (async () => {
              // 跟进记录等又挂项目又挂客户的表：挂了项目只看项目，没挂项目才看客户（和判在公海、判可不可领同一口径）
              // E-494 r5：挂在项目下的表（卡点、节点记录、回款、线索验证…）：所属项目是公海项目、又是别线 / 判不出 / 没设线者看的，只给所属项目名（同 列项目 的判法）
              const 公海们 = rows.map((r) => r.project as { id: string; name: string; pooledAt?: Date | null } | null).filter((x): x is { id: string; name: string; pooledAt: Date } => !!x?.pooledAt);
              const [池, { 权限组织 }] = await Promise.all([import("../enterprise/pool-line"), import("../enterprise/org")]);
              const 留 = new Set(公海们.length ? (await 池.滤掉别线公海项目({ id: ctx.userId }, await 权限组织(), 公海们.map((x) => ({ id: x.id })), { 判不出也滤: true })).map((x) => x.id) : []);
              const 只名字客户 = 跟进挂项目
                ? await 只给名字的公海客户(ctx, [...new Set(rows.filter((r) => !r.project).map((r) => String(r.customerId ?? "")).filter(Boolean))])
                : new Set<string>();
              const 名们 = new Map((只名字客户.size ? await prisma.customer.findMany({ where: { id: { in: [...只名字客户] } }, select: 显名列 }) : []).map((c) => [c.id, 客户显名(c)]));
              return rows.map((r, i) => {
                const pr = r.project as { id: string; name: string; pooledAt?: Date | null } | null;
                if (!pr) return 只名字客户.has(String(r.customerId)) ? { 所属客户: 名们.get(String(r.customerId)) ?? "（看不到名字）", 说明: 只给名字话 } : 结果[i];
                return !pr.pooledAt || 留.has(pr.id) ? 结果[i] : { 所属项目: pr.name, 说明: 只给名字话 };
              });
            })()
            : 企业版() && 客户挂表.includes(规格.表)
            ? await (async () => {
              const 只名字 = await 只给名字的公海客户(ctx, [...new Set(rows.map((r) => String(r.customerId ?? "")).filter(Boolean))]);
              if (!只名字.size) return 结果;
              const 名们 = new Map((await prisma.customer.findMany({ where: { id: { in: [...只名字] } }, select: 显名列 })).map((c) => [c.id, 客户显名(c)]));
              return rows.map((r, i) => 只名字.has(String(r.customerId)) ? { 所属客户: 名们.get(String(r.customerId)) ?? "（看不到名字）", 说明: 只给名字话 } : 结果[i]);
            })()
            : 结果;
      return {
        summary: `${话} → ${总数} 条${总数 > rows.length ? `（给出前 ${rows.length} 条）` : ""}${没列全 === null ? 补一句 : 补一句.replace(公海话, `${公海话}；按这个排序往后找到 ${公海放大上限} 条还只找到 ${没列全} 条你能看的，再往后的没有继续找（想看更多请加条件缩小范围）`)}`,
        data: { 查询: 话, 总数, 列出: rows.length, 结果: 终结果, ...额外可见 },
      };
    },
  },
  proposeTool(
    "propose_channel_update",
    "建议修改一个**渠道**（不是客户）的负责人 / 电话 / 备注，只影响之后由它新增的客户。" +
      "**直接提，不用先调 list_channels 核对渠道名**：名字差一点会自动对上，对不上卡片会说，人能在卡上改。" +
      "改某一位已有客户的渠道负责人用 propose_customer_update 的 channelOwnerName。",
    '{"channelName": "渠道名称", "ownerName": "新的渠道负责人姓名，可空", "phone": "可空", "remark": "可空", "reason": "一句话：为什么"}',
    "update_channel",
    { needsCustomer: false },
  ),
  // 项目类建议卡（全页面 AI 写入）：只在企业版只用项目时给模型，见 run.ts 这一家的工具
  ...项目写工具,
  /*
    只读的人（只读管理员、销售教练、只看某人、没设业务角色）要 AI 记 / 改 / 删时调的那一个（设计语言 HC-2b，P-全局-04）。
    原来全靠模型自己说一段「这条跟进我记不了：这个账号只读」，样子和普通回答一样，看不出是账号权限（HC-19）。
    现在它调这个工具，服务端在回答里带固定标记（拒了写），界面统一写一行带锁的说明；模型只管回答能查的部分。
    只给写不了的人（run.ts 这一家的工具），别人的工具表里没有它
  */
  {
    name: "say_read_only",
    description:
      "这个账号只读。人要记跟进、建线索、改资料、推进项目、排计划、删东西时**先调它**（不带参数），界面会统一写一行「只读账号能问，不能让 AI 记录或修改」；" +
      "调完只回答这句话里能查的部分（比如这位客户最近怎样），没有能查的就一句话收尾。不要再自己解释只读，也不要提卡片、确认。",
    args: "{}",
    async run(_args, ctx) {
      ctx.拒了写 = true;
      return { summary: "只读：这次不记录、不修改", data: { 结论: "界面已经统一说明这个账号只读，你不要再重复；接着只回答能查的部分" } };
    },
  },
];

/**
 * 「人」「部门」列存的是 id，喂回模型前换成名字：一批行里出现的 id 只查一次库。
 * 返回 (列, 值) → 名字；不是人 / 部门列、或值不是 id 时返回 undefined，调用方照原样处理。
 */
async function 名字表(rows: Record<string, unknown>[], 字段们: { 列: string; 型: string }[]): Promise<(列: string, v: unknown) => string | undefined> {
  const 人列 = new Set(字段们.filter((f) => f.型 === "人").map((f) => f.列));
  const 部门列 = new Set(字段们.filter((f) => f.型 === "部门").map((f) => f.列));
  const 收 = (列们: Set<string>) => [...new Set(rows.flatMap((r) => [...列们].map((l) => r[l]).filter((v): v is string => typeof v === "string")))];
  const [人, 部门] = await Promise.all([
    人列.size ? prisma.user.findMany({ where: { id: { in: 收(人列) } }, select: { id: true, name: true } }) : [],
    部门列.size ? prisma.entDept.findMany({ where: { id: { in: 收(部门列) } }, select: { id: true, name: true } }) : [],
  ]);
  const 人名 = new Map(人.map((u) => [u.id, u.name]));
  const 部门名 = new Map(部门.map((d) => [d.id, d.name]));
  return (列, v) => {
    if (typeof v !== "string") return undefined;
    // system 不是真账号：创建人列是补建的（系统补建），别的人名列是「系统」（超时回收等），共用 人名显示（25E）
    if (人列.has(列)) return 人名显示(v, 人名, { 创建人: 列 === "creatorId", 不在: "（已删除的账号）" });
    if (部门列.has(列)) return 部门名.get(v) ?? "（已删除的部门）";
    return undefined;
  };
}

/**
 * 三个提议工具长得一样：认客户 → 校验参数 → 攒一张卡片，全程不写库。
 * 校验失败时把合法取值一并告诉模型，它下一轮就能改对，不用白跑一步。
 */
function proposeTool(name: string, description: string, args: string, kind: ProposalKind, opts: { needsCustomer?: boolean } = {}): Tool {
  const needsCustomer = opts.needsCustomer !== false;
  return {
    name,
    description,
    args,
    async run(a, ctx) {
      let c = { id: "", name: str(a.name, 60) };
      /** 渠道名没对上时给模型的一句话，回答里照实说 */
      let 渠道提示 = "";
      /** 改之前是什么样。只有改档案 / 改状态这两类需要，其余是新建，没有「之前」 */
      let 现值: Record<string, string> | undefined;
      if (needsCustomer) {
        const id = str(a.id, 40);
        const found = id
          ? await prisma.customer.findUnique({ where: { id }, select: 现值选取 })
          : null;
        if (!found) return { summary: "没有这位", data: { error: "id 不对，先用 search_customers 拿到 id" } };
        // 卡上「给「X」记一条」叫显名（11-19 全称选填：空着兜简称 / 客户编号）
        c = { id: found.id, name: 客户显名(found) };
        if (kind === "update_customer" || kind === "set_status") {
          /*
            现值里的电话**也打码**（2026-10-02 排查 AI A3）。原来说「这是预填值、会原样写回」所以不打码——那句不成立：
            现值只给卡片显示和确认时的比对（apply.ts D4）用，写库用的是 changes；而它整份发到了浏览器，
            共享试用区里打开 devtools 就能看到别的团队客户的完整号码。比对那边按同样的打码比。
            卡上改电话时交回来的若正是打码的样子，saveCustomer 的 认回打码号 认回原号，不会写坏。
          */
          const 表 = 现值表(found);
          const 号 = 脱敏(ctx);
          现值 = { ...表, phone: 号(表.phone) };
        }
      }
      /*
        改渠道：也带上「现在是什么」。原来这张卡上的电话一格根本没画、备注没有「现在 → 改成」，
        人看不见要被换掉的是什么，一点确认就写进库——提示注入也能借这一格塞进一个没人看见的号码（2026-10-02 排查 AI A4）
      */
      if (kind === "update_channel") {
        const 名 = str(a.channelName, 60);
        let 渠道们 = 名 ? await prisma.channel.findMany({ where: { name: 名 }, select: { name: true, phone: true, remark: true }, take: 2 }) : [];
        /*
          精确名对不上再按「包含」找一次（2026-10-25）：人说「抖音」，库里叫「抖音直播」。
          只有唯一一个包含它的渠道才换成库里的全名——确认时 apply.ts 按全名精确找，不换就必然「没有这个渠道」。
          原来模型为了避开这一步，会先调 list_channels 核对名字，查完常常就答了张清单、卡没出（#159 对照）。
        */
        if (名 && 渠道们.length === 0) {
          const 近似 = await prisma.channel.findMany({ where: { name: { contains: 名 } }, select: { name: true, phone: true, remark: true }, take: 2 });
          if (近似.length === 1) {
            渠道们 = 近似;
            a = { ...a, channelName: 近似[0].name };
          } else {
            渠道提示 = 近似.length ? `不止一个渠道名里带「${名}」，卡片上写的是「${名}」，请人在卡上改成准确的渠道名` : `库里没有叫「${名}」的渠道，卡片照样给出，请人在卡上改成准确的渠道名`;
          }
        }
        if (渠道们.length === 1) {
          const 号 = 脱敏(ctx);
          现值 = { phone: 号(渠道们[0].phone ?? ""), remark: 渠道们[0].remark ?? "" };
        }
      }
      // 同一个对象同一类提议只留一张，模型重复调用不会刷出一摞卡
      if (ctx.proposals.some((p) => p.kind === kind && p.customerId === c.id && (needsCustomer || p.customerName === c.name))) {
        return { summary: "已经提过了", data: { note: "这张建议卡已经给出，不要重复提" } };
      }
      // 记沟通卡：AI 没给类型时按这个人的习惯方式默认（11-18，同记沟通框 lib/follow-habit.ts）；没有记录照旧电话
      if (kind === "add_followup" && !str(a.type, 20)) {
        const 习惯 = await 常用沟通方式of(ctx.userId).catch(() => null);
        if (习惯) a = { ...a, type: 习惯.type, ...(习惯.method ? { method: 习惯.method } : {}) };
      }
      const r0 = buildProposal(`${kind}-${ctx.proposals.length}-${c.id || c.name}`, kind, c, a, ctx.b);
      if (!r0.ok) return { summary: `建议不合法：${r0.error}`, data: { error: r0.error } };
      // 新线索卡：有国家 / 城市、模型没说填到哪 = 默认勾客户所在区域（外国城市同中国城市，11-18）
      const r = { ...r0, proposal: 默认填到客户(r0.proposal) };
      ctx.proposals.push(现值 ? { ...r.proposal, 现值 } : r.proposal);
      const miss = missingFields(r.proposal, ctx.b);
      return {
        summary: `建议：${describeProposal(r.proposal, ctx.b.customer, undefined, ctx.b)}${miss.length ? `（还差 ${miss.join("、")}）` : ""}`,
        data: { ok: true, missing: miss, note: miss.length ? "建议卡已给出，留空的字段人会在卡片上补。不要再调同一个工具，也不要在回答里让人照格式打字" : "建议卡已给出，等人确认。不要再调同一个工具", ...(渠道提示 ? { 渠道名: 渠道提示 } : {}) },
      };
    },
  };
}

/**
 * 提议工具的取值表，拼进系统提示词，省得模型猜。
 *
 * **状态那两行写成「显示名（值：存储值）」**：模型必须输出存储值（库里按值存、代码按值判），
 * 但它读到的上下文里全是显示名——通用版里人看到的是「已演示」，值却是「已试听」。
 * 只给值，模型会在回答里对着企业客户说「试听」；只给显示名，它写回来的值又落不了库。
 * 两个都给，各归各位。名词和档案字段也一律跟着业务配置走，别写死「学员」。
 */
export function proposalVocab(b: BusinessConfig): string {
  const 字段表 = 可改字段表(b);
  const 带值 = (v: string) => {
    const l = statusLabel(b, v);
    return l === v ? v : `${l}（值：${v}）`;
  };
  return `线索状态：${LEAD_STATUSES.join(" / ")}
跟进状态：${FOLLOW_STATUSES.map(带值).join(" / ")}
决策状态：${DECISION_STATUSES.map(带值).join(" / ")}
跟进类型：${FOLLOW_TYPES.map((t) => t.label).join(" / ")}
计划方式：${FOLLOW_METHODS.join(" / ")}
档案里能改的字段：${档案能改的字段().map((f) => `${f}（${字段表[f].label}）`).join("、")}
渠道负责人有两种改法，别混：
  改**某一位**${b.customer ?? "客户"}的渠道负责人（登记错误、单个订正）→ propose_customer_update 的 channelOwnerName，只动这一位
  改**渠道本身**的负责人（换人接手）→ propose_channel_update，只影响之后新增的${b.customer ?? "客户"}，已有的不动；直接提，不用先 list_channels 查名字
channelName 收的是渠道名、referrerName 收的是${b.customer ?? "客户"}名，绝不要把销售的名字塞进去。
${字段表.grade.label}：${(字段表.grade.values ?? []).join(" / ")}`;
}

/** 客户画像里外贸档案那一段（2026-10-05）：有什么说什么，一格都没填就不说 */
function 外贸说法(x: { country: string | null; whatsapp: string | null; wechat: string | null; email: string | null; source: string | null; level?: string | null; website?: string | null } | null): string {
  if (!x) return "";
  const 段 = [
    x.level && `客户等级 ${x.level}`,
    x.country && `国家 ${x.country}`,
    x.whatsapp && `WhatsApp ${x.whatsapp}`,
    x.wechat && `微信 ${x.wechat}`,
    x.email && `邮箱 ${x.email}`,
    x.source && `来源 ${x.source}`,
    x.website && `官网 ${x.website}`,
  ].filter(Boolean);
  return 段.length ? `${段.join("；")}；` : "";
}

export const TOOL_MAP = new Map(TOOLS.map((t) => [t.name, t]));
