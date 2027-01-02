/**
 * agent 能用的工具。全部只读——AI 只起草，不落库；写操作永远由人在界面上点。
 *
 * 每个工具：一段给模型看的说明、一个参数校验、一个执行器。执行器返回
 *   summary：一句话，写进过程条给人看（「找到 1 位：陈同学」）
 *   data：   喂回模型的结构化内容（截断过，控制上下文）
 *   records：这次读到的跟进记录（带编号），最终回答里的 [n] 引用它们
 */
import { 记沟通卡称呼, 签出卡负责, 签出卡项目 } from "@/lib/biz-core/own-project-follow"; import { 核日子, 原话那天 } from "./plan-week-check"; import { 并同事计划, 卡序 } from "./plan-batch-dup"; import { 核改期 } from "./plan-reschedule"; import { 标默认钟点 } from "./plan-keep-clock"; import { 注出处 } from "./plan-date-said"; import { 去掉没点名的项目 } from "./follow-pick-project";
import { 有效类别们, 待归纳类 } from "@/lib/biz-core/reason-class-read";
import { 合同金额说明, 已开票金额说明 } from "./query-contract-note"; import { 按合计查, 进库规格, 按合计的表 } from "./query-contract-sum";
import { 状态条件换值, 状态现名 } from "./status-dict-names";
import { 新客户卡尾 } from "@/lib/ai-feedback";
import { 滤同事项目计划 } from "@/lib/enterprise/plan-owner-view";
import { 换合同合计, 合同金额们of } from "@/lib/project/contracts-db";
import { 别币种们 } from "@/lib/project-core/contracts";
import { 多合同开着 } from "@/lib/project-core/contracts-switch";
import { 待核旁注, 待核角标说明 } from "@/lib/project-core/amount-pending-words"; import { 订单展示金额含来源, 合计金额, 待核算数, 是无合同单, 结算金额列, 合计金额列of } from "@/lib/project/order-amount";
import { 结算开着 } from "@/lib/project-core/settle-switch"; import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";
import { 后售条件, 后售项目们 } from "@/lib/project-core/after-sale";
import type { Dayjs } from "dayjs";
import { 负责人显示名 } from "@/lib/pool";
import { 进公海关待办尾, 转让关待办尾, 丢单关待办尾 } from "@/lib/project-core/pool-rules";
import { 隐藏历史客户条件, 数已排除历史导入 } from "@/lib/biz-core/history-hide";
import { 不含已隐藏句 } from "@/lib/enterprise/history-hide-text";
import type { Prisma } from "@/generated/prisma";
import { scheduleValue, scheduleOrder, earliestScheduled } from "@/lib/schedule-date";
import { calendarColumns, readCalendarSorted } from "./calendar-query";
import { 公海页名单, 公海页位数, 按本页范围, 按本页说法, 没按本页, 页面范围条件 } from "./pool-page-scope"; import { 查数口径, 查表口径, 记本人数 } from "./follow-mine"; import { 记复盘数 } from "./follow-board"; import { 客户数口径, 查客户表口径, 补零行, 本人零位话, 看得到零位话, 跟进状态写错 } from "./customer-scope"; import { 归属分组, 数客户的问法, 范围零位话, 范围说法, 查表零位话, type 客户范围 } from "./empty-answer";
import { beijingDay } from "@/lib/business-clock";
import { 分段查 } from "@/lib/sql-chunk";
import { 公海页回收默认我的, 回收匹配们, 回收前几位, 回收排好, 回收收尾, 认回收天内 } from "@/lib/enterprise/recycle-answer";
import { 客户关键词条件, 线索关键词条件, 号码藏着, 公海名字例外, 项目关键词条件, 客户名或整号 } from "@/lib/biz-core/search-keyword";
import { 联系人包含并入ids } from "@/lib/biz-core/search-keyword-contact";
import { 签约归属人 } from "../contract-owner";
import { 是逾期, 数逾期跟进 } from "../overdue";
import { 渠道汇总 } from "../attribution";
import { 企业版只用项目 } from "@/lib/biz-core/project-only";
import { 带币种, 签约币种, 签约金额, 签约合计 } from "../money-db";
import { 合计文字 } from "../currency";
import { 指标合计, 渠道合计行, 币额文字, 币额排序数 } from "./answer-totals";
import { 客户来源线索 } from "../customer-lead-origin";
import { 将回公海的客户们 } from "@/lib/enterprise/home-cards-db";
import { 即将逾期天数 } from "@/lib/project-core/home-cards";
import { 阶段们, 结局们, 是阶段, 是结局, 同名们, 本套位置, 字典of } from "@/lib/project-core/nodes";
import { 后售培育名, 显示节点名 } from "@/lib/project-core/stage-dict"; import { 步叫法 } from "@/lib/project-core/lead-verify-words"; import { 圈里有验证的 } from "@/lib/biz-core/lead-verify-guard";
import { 看得到的客户 } from "@/lib/biz-core/visible-customers"; import { 露客户 } from "@/lib/project-core/db";
import { 仅创建人ids, 仅创建人条件, 认人条件 } from "../project/list";
import { 露客户条件 } from "@/lib/project-core/list";
import { 展开金额遮 } from "../project/amount-mask"; import { 客户材料金额遮 } from "@/lib/project/customer-money-mask"; import { 抹金额 } from "../ai-card-money";

import { 已排除历史导入字, 不进统计, 历史分析的, 仅记录用的, 是历史分析, 是仅记录用, 来源字, 并条件, 人名显示 } from "../project-core/system-created";
import { 有规矩 } from "@/lib/house-rules"; import { 退放 } from "@/lib/biz-core/pool-word";
import { 成员表有效沟通, 只算无效 } from "../enterprise/meaningless-dup";
import { 客户跟进可见条件, 跨客户跟进可见条件 } from "../enterprise/customer-follow-feed";
import { 认渠道触点 } from "@/lib/biz-core/touchpoint";
import { 主联系人号码选, 主联系人电话, 客户电话 } from "@/lib/biz-core/primary-contact-phone";
import { 启用渠道条件 } from "../enterprise/channel-main";
import { 渠道启用, 渠道不进分组统计 } from "@/lib/biz-core/channel-main-core";
import { 无负责人占位邮箱, 非历史创建人账号 } from "../pool";
import { 现值选取, 现值打码 } from "./current-values"; import { 理备注 } from "./remark-append";
import { 客户显名, 显名列 } from "@/lib/biz-core/customer-title";
import { 取AI项目下一步, 项目下一步合起来 } from "../project/next-step-ai";
import { prisma, defaultClient } from "../prisma";
import { 放得下的回答, 按项目名查回款写法, 没按项目筛, 数没登记签订日期, 订单金额合计, 数被遮订单, 被遮前置, 合计说明按列出, 空则异常说明, 带待核话, 金额看不到标记, 金额看不到工具说明, 金额看不到合计说明, 签约金额看不到话 } from "./records-reply";
export { 工具结果字数上限 } from "./records-reply"; import { 记只给名 } from "./x3-cite";
import { dayjs } from "../utils";
import { FOLLOW_TYPE_MAP, LEAD_STATUSES, 是待办类型, 待办走计划话 } from "../constants";
import { formatTimeline } from "../ai-context"; import { X读进程, X读我的进程, 沟通让出 } from "./process-notes";
import { runQuery, type 签约组成 } from "@/lib/agent/report-run";
import { 读统计起算日, 统计起算客户条件, 统计起算条件, 统计起算沟通条件 } from "@/lib/biz-core/stats-start";
import { 起算说明话, 起算时刻 } from "@/lib/biz-core/stats-start-pure";
import { 签约组成回答, 待核数of, 指定负责人, 只列一部分, 看不到业绩的人 } from "./metric-parts";
import { recapRange } from "./recap-range";
import { 回顾按项目签约 } from "./recap-sign"; import { 回顾照数, 其中看不到, 看不到的原因, 已转沟通说明 } from "./recap-moved"; import { 看不到的签约话 } from "../project/sign-stats-db";
import { METRICS, VALID_GROUPS, sanitizeQuerySpec, 指标显示, 维度显示 } from "../report-query";
import { loadWatchlistPage } from "@/lib/biz-core/sentinel-data";
import { statusLabel, 外贸精简 } from "../business-config";
import { 公海脱敏, 公海文字打码, 公海名打码, 在公海的客户们, 微信脱敏器 } from "@/lib/biz-core/phone-mask";
import { 公海打码文字, 号码型名打码, 名字数字串 } from "../pool-phone-mask"; import { 名字号打码 } from "@/lib/name-phone";
import { 公海客户先领取说 } from "../enterprise/pool-customer-guard";
import { 别线客户不算说明, 别线没找到说明, 按名字对上, type 按名 } from "./pool-line-note"; import { 别线公海只给名, 别线内容不显示, 非别线公海客户条件 } from "@/lib/biz-core/pool-line-view"; import { 按线找客户, 别线保底 } from "../enterprise/pool-line-search"; import { 开AI口, 别线项目不算说明 } from "@/lib/biz-core/pool-line-gate"; import { 项目不在公海 } from "@/lib/pool-cond"; import { 别线沟通给看, 收起话, 沟通给看档 } from "@/lib/biz-core/pool-line-scope"; import { 冷却内容不显示, 要判回避 } from "@/lib/biz-core/cooldown-talk-hide"; import { AI可读沟通, 别线计划们, 别线项目说明, 排掉遮主题的计划, 排掉这些行 } from "@/lib/biz-core/pool-line-ai"; import { 列项目只按名字, 查项目只按名字, 项目名关键词条件, 项目客户挡 } from "./pool-line-filter";
import { 别处说法, 别处附件, 找人详, 没找到话 } from "./find-name"; import { 名字在别处含项目, 补项目 } from "./find-project";
import type { BusinessConfig } from "../business-config";
import { 给AI日期 } from "../ai-date"; import type { BriefRecord } from "../ai-draft";
import { 扩同义词, 词条件, 原词先列 } from "./synonyms";
import { 校验规格, 说人话, 编译, 能查的表, 查询表, 分组上限, 关联们, 用到的名字, 用到的人名分用, 用到后售培育, 用到的联系人整号, 联系人整号键, 用到的公海名字, 公海名字键, 认字段, 节点记录类型叫法, type 名映射, type 查询规格 } from "./query";
import { 离职交接不放行条件 } from "@/lib/biz-core/offboard-hidden";
import { 限定的我, 现在的限定 } from "../team-scope";
import { 字段权限of } from "@/lib/biz-core/field-perm";
import type { 没算出来说明, 本人提成说明 } from "@/lib/pack-slots";
import { 权限组织 } from "@/lib/biz-core/org"; import { 上级看的自动填 } from "./autofilled-note"; import { 分组人数上限, 按部门汇总, 部门汇总说明 } from "./group-dept";
import { 教练查询收窄, 教练用户where, 部门含下级们, 上级名遮, 业务角色名们, 名册范围话, 人员收窄where, list_users说明, 查无此同事, 成员状态字, 离职摘要话 } from "./coach-people";
import { 空过期的下一步, 默认已过话 } from "./default-clock";
import { buildProposal, 默认填到客户, describeProposal, missingFields, type Proposal, type ProposalKind } from "./proposals";
import { 项目写工具 } from "./project-tools";
import { explain_system_usage } from "./usage-tool"; import { 包口 } from "@/packs/agent-slots";
import { 常用沟通方式of } from "@/lib/biz-core/follow-habit-db";
import { 日期区间, 区间条件 } from "./tool-dates";

/** E-846 创建人只读视图里不给的列（项目表）：钱、合同状态、已开票（E-1122） */
const 创建人钱列 = new Set(["amount", "contractAmount", "depositAmount", "brokerFee", "otherFee", "contractStatus", "invoiced", "invoicedAt", "settleAmount", "settleCurrency", "settleStatus", "invoicedAmount", "合同合计其他币种", "已开票其他币种"]);
/** 带项目钱的表：回款、提成、提成分配（只因创建人看得到的项目不出行） */
const 创建人钱表 = new Set(["项目回款", "提成", "提成分配"]);

import { 去项目二字, 换着认, 问到的项目, 漏带名字 } from "./named-project"; import { 各关联 } from "./name-conditions"; import type { ToolContext } from "./tool-context"; import { 读数工具套打码, 名字打码器, 备注打码, 记客户, 记不打, 记写的人, 沟通打码 } from "@/lib/biz-core/name-mask"; import { 打码处搜不出, 查表打码处搜不出, 查表拒原文, 查表备注堵 } from "@/lib/biz-core/talk-search"; import { 补线索阶段项目, 分组计数, 比项目名 } from "./same-name-read";
export type { ToolContext } from "./tool-context";
import { 外贸说法 } from "./prompt-words";
import { 用到电话 } from "./query-uses-phone";
const 只用项目 = (b: BusinessConfig) => 有规矩("麦麦") && b.projectMode === true;
const 找话按企业 = () => 有规矩("麦麦"); // 找跟进用哪组换说法（T-1827）、公海的不搜
export { proposalVocab } from "./prompt-words";

const 丢单流失名们 = new Set([...同名们("线索流失"), ...同名们("丢单")]);
/** 结局值（含旧名）与 线索流失 / 丢单 有交集；包含 按子串认 */
function 值碰丢单流失(c: { 运算: string; 值?: string | number | boolean | string[] }): boolean {
  const 们 = (Array.isArray(c.值) ? c.值 : [c.值]).filter((x): x is string => typeof x === "string" && x !== "");
  return 们.some((v) => (c.运算 === "包含" ? [...丢单流失名们].some((n) => n.includes(v)) : 同名们(v).some((n) => 丢单流失名们.has(n))));
}
/** E-822：这次查询要不要带「已排除历史导入 N 个项目」。项目表看「结局」、节点记录表看「新结局」 */
export function 提丢单流失(规格: { 表: string; 条件: { 字段: string; 运算: string; 值?: string | number | boolean | string[] }[]; 分组?: string }): boolean {
  const 字段 = 规格.表 === "项目" ? "结局" : 规格.表 === "节点记录" ? "新结局" : null;
  if (!字段) return false;
  return 规格.分组 === 字段 || 规格.条件.some((c) => c.字段 === 字段 && 值碰丢单流失(c));
}

/** ctx 没带脱敏器时原样返回。自部署实例本来就该看见真号 */
export const 脱敏 = (ctx: ToolContext) => ctx.号 ?? (<T extends string | null>(p: T): T => p);
/** 号码脱敏器按客户全集 取的是当前请求身份：新入口必须包 以谁的身份，否则按客户版会拿错人。
 * 客户名下的号码出口：隔级才看得到的客户一律藏（T-0527），其余同 脱敏 */
export const 脱敏客户 = (ctx: ToolContext, customerId: string | null | undefined) => ctx.按客户?.(customerId) ?? 脱敏(ctx);
export type ToolResult = {
  /** 这次没办成、要模型看完再调一次（参数可能一样，run.ts 不按重复调用拦） */ 待重调?: boolean;
  summary: string;
  data: unknown;
  records?: BriefRecord[];
  /** get_customer：最近一次跟进的完整日期（YYYY-MM-DD）。不给模型，只给回答里客户名的小卡（records 的 date 是 MM-DD 不带年，#441 审查 3） */
  上次跟进?: string; /** 按名字找的结果，不给模型（T-1153） */ 按名?: 按名; /** list_projects 只按名字问：别线的名字已经列了，不算「没算进来」（T-0827）；有没有列出都给，不给模型 */ 按名字列?: boolean;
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
const 归属叫法 = { 我: "我负责的", 别人: "同事或下属负责的", 公海: "公海" } as const;
const 客户归属 = (me: string, c: { salesOwnerId: string | null; pool?: unknown }): string =>
  c.pool ? 归属叫法.公海 : c.salesOwnerId === me ? 归属叫法.我 : 归属叫法.别人;
/** 公海里的客户负责人一栏只写「公海」：原负责人不该从 AI 这边露出来（公海页签同样不列原负责人） */
const 客户负责人名 = (c: { pool?: unknown; salesOwner: { name: string } }) => (c.pool ? "公海" : 负责人显示名(c.salesOwner.name));
function 认客户范围(args: Record<string, unknown>, ctx: ToolContext, 有页面条件: boolean): 客户范围 {
  if (args.mine === true || args.scope === "mine") return "mine";
  if (args.scope === "team") return "team";
  if (args.scope === "pool") return "pool";
  if (有页面条件) return "page";
  // 不是企业版（团队版 / 个人版）没有这条规矩：照旧限定层看得到的全部
  if (!有规矩("麦麦")) return "all";
  if (ctx.页面 === "公海") return "pool";
  // 客户页上没筛什么：就是「客户」页签那一圈（不含公海）
  if (ctx.页面 === "客户") return "team";
  if (str(args.ownerName, 20)) return "team";
  return "mine";
}
const 客户范围条件 = (r: 客户范围, me: string): Prisma.CustomerWhereInput =>
  r === "mine" ? { salesOwnerId: me, pool: { is: null } } : r === "team" ? { pool: { is: null } } : r === "pool" ? { pool: { isNot: null } } : {};

/**
 * query_records 的说明和参数样子（批次 20b：c1 上三次调用一次写错）。只用项目的企业版不列线索、商机、签约三张老表。
 * 规则写死在说明里：表名、运算只能是列出的词；日期 / 固定取值 / 人各自能用哪几个运算；给一个完整例子照抄
 */
export function query_records说明(只用项目: boolean): string {
  const 表 = 能查的表(只用项目);
  return (
    "通用查询：按任意条件找记录、排序、计数、分组统计。**别的工具能直接答的别用它**；" +
    "它接的是：联系人（没有专门工具）、要排序（「哪个项目最久没动」）、要跨一张表、" +
    "以及项目、卡点、节点记录、回款、线索验证、提成、公海、组织架构、同事这些没有专门工具的表。" + (财务板块开着() ? "查「项目回款」的结果带「回款合计」（系统算好、已减掉已确认的退款）和「退款明细」，合计照抄。" : "") +
    "「客户」表不含公海里的客户，问公海查「公海」表（默认不含历史导入默认隐藏的客户，结果里会写「不含已隐藏的 N 位」，回答照写（搜具体客户名也一样，不含）；用户问历史导入或要全部公海时加 hist: true）。" +
    `「节点记录」里记录类型不是改节点（node）的行——换负责人（transfer）、${退放()}公海、公海领取——原节点 / 新节点只是照抄当时的节点，不是节点变化；` +
    "问项目节点怎么走的，加条件 记录类型 等于 node。" + `问「待负责人确认的线索验证」这类，查「线索验证」表，条件「待谁处理」等于 ${["销售终验", "市场复核", "总管理终判", "销售认领"].map((k) => 步叫法[k]).join(" / ")} 之一。` +
    (只用项目 ? "这一家只用项目：线索、商机、订单是项目的阶段，查「项目」表、按「阶段」筛，没有单独的线索 / 商机 / 签约表。业绩按项目的「签约日期」算，还没填的暂按点进订单那天，导入的老订单没填的没算进业绩（问业绩用 query_metric）；项目表有「签约日期」（订单阶段必填，老订单可能还没补，空着不等于没签）和「预计成交日期」，订单备注里「签订日期：」只有导入的老合同才写；回答时按各自真实含义说，别混成一个。结果「总数」大于「列出」时只看了一部分，写明看了几笔、不下全部结论。" : "") +
    "规则：「表」只能填 " + 表.join("、") + " 之一；「字段」填中文字段名；" +
    "「运算」只能填 包含 / 等于 / 不等于 / 属于 / 大于 / 小于 / 不早于 / 不晚于 / 最近天数 / 为空 / 非空 之一。" +
    "日期字段只能用 不早于 / 不晚于 / 最近天数 / 为空 / 非空（某一天写两条：不早于 + 不晚于；值写 YYYY-MM-DD）；" +
    "固定取值的字段（跟进状态这类）用 等于 / 属于，值必须是取值表里的词；人、部门字段直接写姓名 / 部门名，用 等于 / 属于；数字用 大于 / 小于。" +
    "例：" + '{"表":"项目","条件":[{"字段":"阶段","运算":"等于","值":"商机"},{"字段":"创建时间","运算":"最近天数","值":30}],"排序":{"字段":"更新时间","降序":true},"取":20}。' +
    "填错会返回哪一处错、能填什么，照着只改那一处再调一次。" +
    金额看不到工具说明
  );
}
export function query_records参数(只用项目: boolean): string {
  return (
    '{"表": "' + 能查的表(只用项目).join("/") + '", ' +
    '"条件": [{"字段": "字段名", "运算": "包含/等于/不等于/属于/大于/小于/不早于/不晚于/最近天数/为空/非空", "值": "值；属于给数组；最近天数给天数；为空和非空不填"}], ' +
    '"关联": {"路径": "如 ' + (只用项目 ? "项目.客户" : "客户.来源渠道") + '", "条件": [同上]}（可空，只能跨一张表）, ' +
    '"排序": {"字段": "字段名", "降序": true}（可空）, "取": 20, ' +
    '"只计数": false（问「有多少」时给 true），"分组": "字段名"（可空，按它分组数个数，不能按日期）, "hist": true（只对「公海」表：连历史导入默认隐藏的客户一起数，可空）, "含停用": true（只对「组织成员」/「同事」表：默认只数在职的人，问停用 / 离职的人才给 true，可空）, "按本页": true（可空；' + 按本页说法 + '；查「公海」表、按「进公海时间」查「项目」表时不给也按这一页）}'
  );
}

/**
 * 按渠道名找客户（search_customers、list_contracts 的 channelName）：企业版「公司资源」「客户介绍」不设主渠道、由渠道触点承载（P-渠道-08），
 * 写的是触点名时挂着这个触点的也算（F-049，11-25）；别的照旧按渠道名包含
 */
function 按渠道或触点(channel: string): Prisma.CustomerWhereInput {
  const 按名: Prisma.CustomerWhereInput = { channel: { name: { contains: channel } } };
  const 触点 = 有规矩("麦麦") ? 认渠道触点(channel) : null;
  return 触点 ? { OR: [按名, { touchpoint: 触点 }] } : 按名;
}

/** 跟进可见条件要的「我」（角色认本人售后能补记哪几个项目）：只在企业版查库 */
async function 读我(userId: string): Promise<{ id: string; role?: string }> {
  if (!有规矩("麦麦")) return { id: userId };
  return (await prisma.user.findUnique({ where: { id: userId }, select: { id: true, role: true } })) ?? { id: userId };
}

/**
 * 规格里结局条件是「等于 / 属于」，而且值全都是「异常状态」（含同名）。
 * 别的结局、没写结局、运算不是等于或属于，都不算「只限异常」——合计刚好为空时仍用原来的说明。
 */
function 条件只限异常(规格: 查询规格, b: BusinessConfig): boolean {
  if (规格.表 !== "项目") return false;
  const 异常名 = new Set(同名们("异常状态"));
  let 有结局 = false;
  for (const c of 规格.条件) {
    if (认字段("项目", c.字段, b).列 !== "result") continue;
    有结局 = true;
    if (c.运算 !== "等于" && c.运算 !== "属于") return false;
    const 值们 = (Array.isArray(c.值) ? c.值 : c.值 == null ? [] : [String(c.值)]).map(String);
    if (!值们.length || 值们.some((v) => !异常名.has(v))) return false;
  }
  return 有结局;
}

export const TOOLS: Tool[] = [
  {
    name: "search_customers",
    description:
      "按关键词或条件找一批客户，返回总数和名单。query 同时匹配姓名、学校、年级、专业、备注，外贸的 WhatsApp / 邮箱 / 微信 / 国家、联系人（「武汉大学的有几位」→ query=\"武汉大学\"）。" +
      "「小红这个渠道里有谁」用 channelName（先用 list_channels 看渠道叫什么），「李四手上有哪些客户」用 ownerName，「这周新增了哪些」用 createdFrom/To，" +
      "「这个月预计能签哪几个」用 expectedSignFrom/To（按预计签约日从近到远）。找到某一位后用 get_customer 读记录。" +
      "默认只看我负责的；问团队 / 下属 / 同事名下的用 scope=team，问公海里的用 scope=pool。每行带「归属」（我负责的 / 同事或下属负责的 / 公海），回答按归属分开说。" +
      "「几天内要回公海」「还有几天被收回」用 recycleWithinDays（N 天内进公海，0 = 已到天数、等提醒发够就进）或 recycleSort=true（所有即将回收的按剩余天数从近到远），照 total 数、照 customers 里的 回收.回收日 / 回收.剩余天数 答；开了客户回收时每行都带「回收」一栏，沉睡待定的客户也有回收日 / 剩余天数（最早进公海日，写「沉睡待定：再没有有效沟通，最早 X 月 X 日进公海」，recycleWithinDays 的 N 天内也算它们），名下有同事在推项目会被暂缓的沉睡客户没有；没有回收日的（正常跟进、暂缓待收、不计时、已在公海）照 回收.说明 答，不要自己编天数。",
    args: '{"query": "姓名 / 学校 / 年级 / 专业 / 备注 / WhatsApp / 邮箱里的关键词，可为空", "channelName": "渠道名称（也可写渠道触点：公司资源 / 客户介绍），可选", "ownerName": "销售负责人姓名，可选", "followStatus": "跟进状态，可选", "decisionStatus": "决策状态，可选", "createdFrom": "建档起始 YYYY-MM-DD，可选", "createdTo": "建档截止，可选", "expectedSignFrom": "预计签约起始，可选", "expectedSignTo": "预计签约截止，可选", "mine": true|false 可选, "scope": "mine|team|pool，可空：不给时首页默认 mine（只看我负责的），公海页默认 pool，客户页跟页面", "hist": true|false 可选：scope=pool 时默认不含历史导入默认隐藏的客户（回答里写明「不含已隐藏的 N 位」），问历史导入或要全部公海时填 true, "recycleWithinDays": "N 天内会进公海的客户（含快到日子的沉睡待定），0–3650 的整数，可选", "recycleSort": true|false 可选：只列即将回收的、按剩余天数从近到远}',
    async run(args, ctx) {
      const 本页 = await 公海页名单(args, ctx); if (本页) return 本页; const q = str(args.query, 50); /* 50：整个邮箱放得下（T-1153） */ // 公海页问「这些是哪些」：照页面的行回（T-0828）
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
      if (!建档 || !预签) return { summary: "日期不合法", data: { error: "日期要写成 YYYY-MM-DD" } }; const 错状态 = 跟进状态写错(status, statusKey, ctx.b) ?? 跟进状态写错(decision, decisionKey, ctx.b, "决策状态"); if (错状态) return 错状态;
      const 建档条件 = 区间条件(建档);
      const 预签条件 = 区间条件(预签);
      const 号 = 脱敏(ctx);
      const 页 = 公海页回收默认我的(args, ctx.页面) ? null : await 页面范围条件(ctx, args), 页面条件 = 页?.客户 ?? null;
      const 明说范围 = args.mine === true || args.scope === "mine" || args.scope === "team" || args.scope === "pool";
      if (!页面条件 && !q && !channel && !owner && !status && !decision && !明说范围 && !建档条件 && !预签条件 && 认回收天内(args.recycleWithinDays) === null && args.recycleSort !== true)
        return { summary: "没给条件", data: { error: "query / channelName / ownerName / followStatus / decisionStatus / scope / createdFrom-To / expectedSignFrom-To 至少给一个" } };
      const 范围 = 认客户范围(公海页回收默认我的(args, ctx.页面) ? { ...args, scope: "mine" } : 页 && ctx.页面 === "公海" ? { ...args, scope: undefined } : args, ctx, Boolean(页面条件));
      const me = ctx.userId;
      const 回收天内 = 认回收天内(args.recycleWithinDays);
      if (回收天内 === "无效") return { summary: "天数不合法", data: { error: "recycleWithinDays 要写成 0–3650 的整数" } };
      const 回收模式 = 回收天内 !== null || args.recycleSort === true;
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
      const 今天 = beijingDay(new Date());
      // 公海里默认不含「历史导入」默认隐藏的客户（E-679 阶段 4，同公海页）：只在 scope=pool、没传 hist=true 时（带不带关键词都一样，E-829）；N 单独报
      const 企 = 有规矩("麦麦"), 公页 = 企 && ctx.b.projectMode && 范围 === "pool" && !回收模式 && !页面条件 && !q && !channel && !owner && !status && !decision && !建档条件 && !预签条件 ? await 公海页位数(ctx, args.hist === true) : null, 公话 = 公页?.话 ?? ""; /* 没带条件：数用公海页那一份（T-0966） */ const 隐 = 范围 === "pool" && args.hist !== true && 企 ? await 隐藏历史客户条件() : null;
      // 别线公海客户只给名（P-公海-21）：取行、计数都排掉；只有只给关键词（或什么条件都没给）时按名字另取、排在后面（T-1153）。公海页上连名字也不出（T-0828）
      const 线 = await 按线找客户(me, q, me, { 联系人名: true }), 非别 = 线?.非别 ?? null, 公海页挡 = 非别 && ctx.页面 === "公海" && (范围 === "pool" || 范围 === "page") ? [非别] : [];
      const 有别的条件 = Boolean(channel || owner || statusKey || decisionKey || 建档条件 || 预签条件 || 回收模式 || 页面条件), 挡 = 非别 ? [非别] : [];
      const 隐藏数 = 公页 ? 公页.隐藏数 : 隐 ? await prisma.customer.count({ where: { AND: [条件, 客户范围条件(范围, me), 隐, ...挡] } }) : 0;
      const 隐话 = 隐藏数 ? `；另有 ${隐藏数} 位历史导入的公海客户默认已隐藏（没人领走、没人跟进过），回答里要写明「${不含已隐藏句(隐藏数)}」；用户问历史导入或要全部公海时带 hist=true 再查` : 页?.隐话 ?? "";
      const 不分线: Prisma.CustomerWhereInput[] = [条件, 客户范围条件(范围, me), ...(隐 ? [{ NOT: 隐 }] : [])], where: Prisma.CustomerWhereInput = { AND: [...不分线, ...挡] };
      // 我负责的排前面（库里排不出「等于我」，分两句取）
      const 我的条件 = { salesOwnerId: me, pool: { is: null } } satisfies Prisma.CustomerWhereInput;
      const 我的 = { AND: [where, 我的条件] };
      const 别的 = { AND: [where, { OR: [{ salesOwnerId: { not: me } }, { pool: { isNot: null } }] }] };
      const select = { id: true, name: true, shortName: true, poolInvalidAt: true, customerNo: true, phone: true, contacts: 主联系人号码选, school: true, grade: true, major: true, followStatus: true, decisionStatus: true, salesOwnerId: true, pool: { select: { customerId: true } }, salesOwner: { select: { name: true } }, channel: { select: { id: true, name: true } }, touchpoint: true, expectedSignAt: true, expectedSignOn: true, createdAt: true, lastFollowAt: true } as const;
      const read = (args: unknown) => prisma.customer.findMany({ ...(args as Prisma.CustomerFindManyArgs), select });
      type 行 = Awaited<ReturnType<typeof read>>;
      const 取 = (w: Prisma.CustomerWhereInput, n: number): Promise<行> =>
        n <= 0 ? Promise.resolve([]) : 预签条件
          ? readCalendarSorted(read, w, select, n, "expectedSignAt", "expectedSignOn", "asc") as Promise<行>
          : read({ where: w, take: n, orderBy: { lastFollowAt: "desc" } });
      // 开关开着：计数和分组不含别线公海客户（P-公海-21）；行里的别线公海客户仍只给名。关着 = null，与之前一样。数据核算起始时间（E-1372）：计数、分组、回收匹配按建档日截；列出来的行不截，另说明；不设 = 不加，逐字不变
      const 起算客户 = 公页 ? null : await 统计起算客户条件();
      const 数where: Prisma.CustomerWhereInput = 非别 || 起算客户 ? { AND: [where, ...(非别 ? [非别] : []), ...(起算客户 ? [起算客户] : [])] } : where;
      // 「N 天内回公海」：匹配和排序走列表那一格同一个函数（recycle-answer.ts），计数、列表都从匹配来
      const 同卡 = /* 团队 3 天无别的筛选 = 首页卡同一函数（264-1） */ 回收模式 && 范围 === "team" && 回收天内 === 即将逾期天数 && args.recycleSort !== true && !页面条件 && !q && !channel && !owner && !status && !decision && !建档条件 && !预签条件;
      const 回收 = 回收模式 ? (同卡 ? await 将回公海的客户们(await 读我(me).then((u) => ({ id: u.id, role: u.role ?? "" }))) : await 回收匹配们(数where, 回收天内, undefined, undefined, 10)) : null;
      const 回收行们: 行 = 回收 ? 回收排好(回收, await 分段查(回收前几位(回收), (段) => read({ where: { id: { in: 段 } } }))) as 行 : [];
      const [total, 我的数, 公海数, 我的行, 另有] = 回收 ? ([回收.匹配.length, 回收.匹配.filter((m) => m.salesOwnerId === me).length, 0, 回收行们, 0] as [number, number, number, 行, number]) : await Promise.all([
        公页 ? 公页.客户 : prisma.customer.count({ where: 数where }),
        prisma.customer.count({ where: 起算客户 ? { AND: [我的, 起算客户] } : 我的 }),
        公页 ? 公页.客户 : 范围 === "pool" || 范围 === "page" || 范围 === "all" ? prisma.customer.count({ where: { AND: [数where, { pool: { isNot: null } }] } }) : Promise.resolve(0),
        取(我的, 30),
        范围 === "mine" ? prisma.customer.count({ where: { AND: [条件, { pool: { is: null } }, { salesOwnerId: { not: me } }, ...(起算客户 ? [起算客户] : [])] } }) : Promise.resolve(0),
      ]);
      const rows = 回收 ? 我的行 : 范围 === "mine" ? 我的行 : [...我的行, ...(await 取(别的, 30 - 我的行.length))];
      // 别线没算进来（T-1153）：问到客户池范围、又不是只按名字问的就带，只看问法和本线看得到的行，不看别线有没有
      const 客户没算 = Boolean(非别) && 范围 !== "mine" && 范围 !== "team" && (有别的条件 || !q || !rows.every((r) => 按名字对上(r, q)));
      if (线 && !回收 && !有别的条件 && !公海页挡.length && 范围 !== "mine")
        rows.push(...(await prisma.customer.findMany({ where: { id: { in: await 线.别线({ AND: 不分线.slice(1) }, Math.max(30 - rows.length, 别线保底)) } }, orderBy: [{ name: "asc" }, { id: "asc" }], select })));
      // 开关「公海按业务线」开着：别线公海客户只回客户名（P-公海-21）；关着 = 空集，与没有这条一样
      const 别线 = await 别线公海只给名(me, rows.filter((r) => r.pool).map((r) => r.id)), 渠打 = await 名字打码器(ctx.userId); // 渠道名按渠道认（自己的给全，T-1099）
      const 范围名 = 页 && ctx.页面 === "公海" ? "当前公海页" : 范围说法[范围], data = {
        total,
        shown: rows.length,
        范围: 范围名,
        ...(客户没算 ? { 别线客户说明: 别线客户不算说明 } : {}),
        ...(公话 ? { 总数说明: `客户 ${total} 位${公话}` } : {}), ...(隐藏数 ? { 已隐藏历史导入: 隐藏数 } : {}), ...(隐话 ? { 已隐藏说明: 隐话.slice(1) } : {}),
        ...归属分组(范围, !回收, { 我: 我的数, 别人: total - 我的数 - 公海数, 公海: 公海数 }), // 没查的归属不给数（T-0939）
        ...(另有 ? { 另有, 另有说明: `另有 ${另有} 位你看得到、但不归你负责（同事或下属负责的、你在组里的项目挂的）；用户问团队 / 下属 / 同事的才用 scope=team 查，别混进「我的客户」` } : {}),
        customers: rows.map((r) => 别线.has(r.id) ? { id: r.id, name: 公海名打码(客户显名(r), true), 归属: 客户归属(me, r) } : ({ id: r.id, name: 公海名打码(客户显名(r), !!r.pool), 归属: 客户归属(me, r), phone: 公海脱敏(脱敏客户(ctx, r.id), !!r.pool)(客户电话(r)), school: r.school, grade: r.grade, major: r.major, followStatus: statusLabel(ctx.b, r.followStatus), decisionStatus: statusLabel(ctx.b, r.decisionStatus), owner: 客户负责人名(r), channel: r.channel ? 渠打.名(r.channel.name, r.channel.id) : null, touchpoint: r.touchpoint || null, expectedSignAt: r.expectedSignOn ?? (r.expectedSignAt ? dayjs(r.expectedSignAt).format("YYYY-MM-DD") : null), createdAt: dayjs(r.createdAt).format("YYYY-MM-DD"), lastFollowAt: r.lastFollowAt ? 给AI日期(r.lastFollowAt) : null }) ),
      };
      // 回收日、剩余天数：和客户列表「N 天后进公海」同一个函数；客户回收没开的只在问回收时才说一句，不往每行加字
      const 回收话 = await 回收收尾(data, rows, 回收模式, 回收, 回收天内, 今天);
      const 区间说法 = (r: { from?: Dayjs; to?: Dayjs }, 名: string) =>
        r.from || r.to ? `${名} ${r.from ? r.from.format("YYYY-MM-DD") : "最早"}~${r.to ? r.to.format("YYYY-MM-DD") : "今天"}` : "";
      const cond = [页 && 页.话.replace("；", ""), q && `「${q}」`, channel && `渠道 ${channel}`, owner && `负责人 ${owner}`, status && `状态 ${status}`, decision && `决策 ${decision}`, 区间说法(建档, "建档"), 区间说法(预签, "预计签约"), 回收天内 !== null && `${回收天内} 天内进公海`, 回收模式 && 回收天内 === null && "即将回收按剩余天数排"].filter(Boolean).join("、") || "全部";
      const 起算话 = 起算客户 ? 起算说明话(await 读统计起算日()) : "";
      if (起算话) (data as Record<string, unknown>).起算说明 = 回收模式 ? `total 和 customers 都只算建档在起算日及以后的${起算话}` : `上面的 total / 分组只算建档在起算日及以后的；下面 customers 列出来的行没按起算日截，可能含起算日以前建档的${起算话}`;
      if (!total && !rows.length && 企 && !q && !owner && !channel && (范围 === "mine" || 数客户的问法(ctx.问题) || 公话)) (data as Record<string, unknown>).本人零位 = 范围 === "mine" ? 看得到零位话(ctx.问题, ctx.b.customer, 另有, cond !== "全部", 起算话) ?? 本人零位话(cond !== "全部", 起算话) : 范围零位话(范围, cond !== "全部", `${隐藏数 ? `（${不含已隐藏句(隐藏数)}）` : ""}${公话}${起算话}`);
      if (total || ((非别 || 起算客户) && rows.length)) {
        // 开关开着：人数只认 total（不含别线公海客户）；列出的行里有别线只给名的，补一句不带数字的说明；total 为 0 时直说可算进来的没有
        const 别话 = 别线.size ? "；另有别业务线公海客户只给名、没算进计数" : "";
        const 人数话 = (非别 || 起算客户) && !total ? "可算进来的没有" : `${total} 位${total > rows.length ? `，列出前 ${rows.length}` : ""}`;
        return { summary: `${范围名} · ${cond}：${人数话}${回收话}${rows.length ? `——${(await 名字打码器(ctx.userId)).深(rows.slice(0, 6).map((r) => ({ id: r.id, 名: 公海名打码(客户显名(r), !!r.pool) }))).map((r) => r.名).join("、")}${rows.length > 6 ? "…" : ""}` : ""}${别话}${公话}${隐话}${起算话}${起算话 && rows.length && !回收模式 ? "（列出的行含起算日以前建档的）" : ""}`, data, ...(非别 && q && !有别的条件 ? { 按名: { 词: q, 找到: true } } : {}) };
      }
      // 我负责的里没有、但看得到的别人名下有：照实说「你负责的里没有」，不去别的表找（那一位就在客户表里）
      if (另有) return { summary: `${范围名}里没有匹配 ${cond} 的${ctx.b.customer}（另有 ${另有} 位不归你负责）${隐话}${回收话}`, data: { ...data, 没有匹配: cond }, ...(非别 && q && !有别的条件 ? { 按名: { 词: q, 找到: true } } : {}) };
      /*
        **搜空的时候，别只说「没有」。**

        「找一个人」原来只有这一条路，客户表空了模型就没线索了，只能反过来问用户
        「给个更完整的姓名」——而那个人可能好好地躺在渠道表里（2026-09-19 首页那一问：
        明杰哥是一个渠道）。这里顺手把另外四张有人名的表查一遍，**连电话一起给回去**：
        一次调用就够，不用第二次往返，也不指望模型愿意跟进一句「你去别处看看」的提示。

        只在 q 非空且真的一条都没有时才多查这四次。有结果的那条路一次都不多花。
      */
      const 别处 = q ? await 名字在别处含项目(q, 号, { 我: ctx.userId, 按客户: ctx.按客户, 不列别线: ctx.页面 === "公海" }, ctx) : [];
      const 附 = 别处附件(q, 别处);
      // 只按名字问、空手：这个范围没有不等于看不到（别人名下、本线公海），全范围再数一次
      const 按名 = 非别 && q && !有别的条件 ? { 词: q, 找到: Boolean(附) || (await prisma.customer.count({ where: { AND: [条件, 非别] } })) > 0 } : undefined;
      return {
        ...(按名 ? { 按名 } : {}),
        summary: `${范围名}里没有匹配 ${cond} 的${ctx.b.customer}${别处说法(q, 别处)}${公话}${隐话}${回收话}`,
        data: { ...data, ...(附 ?? { 没有匹配: cond }), ...(按名?.找到 === false ? { 别线没找到: 别线没找到说明 } : {}) },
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
      const r = await 补项目(await 补线索阶段项目(await 找人详(name, 脱敏(ctx), (v) => statusLabel(ctx.b, v), ctx.userId, ctx.按客户), name, ctx, TOOLS.find((t) => t.name === "list_projects")!), name, ctx);
      const 找的 = r.号码 ? `号码「${r.号码}」` : `「${name}」`;
      const 记名 = !r.号码 && (await 非别线公海客户条件(ctx.userId)) ? { 按名: { 词: name, 找到: r.命中.length > 0 } } : {}; // T-1153
      if (r.号码藏着)
        return {
          summary: "电话对你不可见，没按号码找",
          data: { error: `你的字段权限里电话是隐藏的，不能按号码找人或查重。请用户给名字或公司名再找；号码查重在新建线索 / 客户时系统会自动做。` },
        };
      if (!r.命中.length) {
        const 话 = 没找到话(找的, !!r.号码, 比项目名(ctx));
        return {
          summary: `当前可访问范围内没找到${找的}`, ...记名,
          data: {
            找到: 0,
            ...("按名" in 记名 ? { 别线没找到: 别线没找到说明 } : {}),
            结论: 话,
            该怎么办: `照「结论」那段话告诉用户（查过哪些、下一步怎么确认）。不要说库里没有，也不要只回一句「无法据此区分」。`,
          },
        };
      }
      const 条 = r.命中.reduce((n, h) => n + h.条数, 0);
      const 模糊话 = r.模糊
        ? `${r.命中.some((h) => h.表 === "项目") ? "除项目外，" : ""}没有正好叫「${name}」的；下面是按「${r.模糊.用的词}」${r.模糊.开头 ? "开头" : ""}模糊找到的，不一定是同一个人——列出来让用户认，别替他认定。`
        : "";
      return {
        ...记名,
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
        // 全称、简称、客户编号都认（11-19 客户名称选填：没全称的按简称 / 编号也找得到）
        // 公海里整串是号码的只认整号，片段包含能逐位试探原号
        const 名条件 = await 客户名或整号(name);
        const 取候选 = (where: Prisma.CustomerWhereInput, take: number, orderBy: Prisma.CustomerOrderByWithRelationInput = { lastFollowAt: "desc" }) => prisma.customer.findMany({
          where,
          take,
          orderBy,
          select: { ...显名列, school: true, phone: true, contacts: 主联系人号码选, pool: { select: { customerId: true } }, salesOwner: { select: { name: true } } },
        });
        // 限线的人：本线先取满，别线的名字另取，别线同名再多也挤不掉本线的（T-1153）
        const 线 = await 按线找客户(ctx.userId, name);
        let 候选 = await 取候选(线 ? { AND: [名条件, 线.非别] } : 名条件, 6);
        if (线) 候选 = [...候选, ...(await 取候选({ id: { in: await 线.别线({}, Math.max(6 - 候选.length, 别线保底)) } }, 6, { name: "asc" }))];
        if (!候选.length) {
          // 和 search_customers 同一条：查无此人时把别的表一起看了，别让模型只会说「没有」
          const 别处 = await 名字在别处含项目(name, 号, { 我: ctx.userId, 按客户: ctx.按客户 }, ctx);
          const 附 = 别处附件(name, 别处);
          const 限线 = Boolean(await 非别线公海客户条件(ctx.userId)); // T-1153
          return {
            ...(限线 ? { 按名: { 词: name, 找到: Boolean(附) } } : {}),
            summary: `当前可访问范围内未找到叫「${name}」的${ctx.b.customer}${别处说法(name, 别处)}`,
            data: 附 ?? { 找到: 0, error: "当前可访问范围内未找到该客户；无法据此判断记录不存在还是无权访问", ...(限线 ? { 别线没找到: 别线没找到说明 } : {}) },
          };
        }
        if (候选.length > 1) {
          const 别候选 = await 别线公海只给名(ctx.userId, 候选.filter((c) => c.pool).map((c) => c.id));
          return {
            summary: `叫「${name}」的有 ${候选.length} 位，要哪一位`,
            data: { 需要挑一位: 候选.map((c) => 别候选.has(c.id) ? { id: c.id, 姓名: 公海名打码(客户显名(c), true), 归属: "公海" } : ({ id: c.id, 姓名: 公海名打码(客户显名(c), !!c.pool), 学校: c.school, [有规矩("麦麦") ? "主联系人电话" : "电话"]: 公海脱敏(脱敏客户(ctx, c.id), !!c.pool)(客户电话(c)), 负责人: 客户负责人名(c) })) },
          };
        }
        id = 候选[0].id;
      }
      if (!id) return { summary: "没给客户", data: { error: "id / name 至少给一个" } };
      // 企业版：挂在我看不到的项目上的沟通不给模型（同客户页沟通记录，P-看-12）；条数、上次跟进都从这批算。非企业版 null 照旧
      const 我 = await 读我(ctx.userId), 口 = await 开AI口(我), 可见跟进 = await 客户跟进可见条件(我, id); // 口 = 别线公海项目的统一出口（T-0803）
      const c = await prisma.customer.findUnique({
        where: { id },
        include: {
          salesOwner: { select: { name: true } },
          pool: { select: { customerId: true } },
          referrerCustomer: { select: { id: true, name: true } },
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
          plans: { where: { done: false }, select: { id: true, subject: true, plannedAt: true, plannedOn: true, method: true, projectId: true, ownerId: true } },
          followUps: { where: 口.沟通({}, 可见跟进), orderBy: { occurredAt: "desc" }, take: 20, select: { id: true, ownerId: true, type: true, title: true, content: true, occurredAt: true, duration: true, owner: { select: { name: true } }, source: { select: { text: true } } } },
        },
      });
      if (!c) return { summary: "当前可访问范围内未找到这位", data: { 找到: 0, error: "当前可访问范围内未找到该客户；无法据此判断记录不存在还是无权访问" } };
      // 开关「公海按业务线」开着、别线公海客户（P-公海-21）：只回客户名，联系人、号码、跟进、项目都不回（客户页对这位本来就只读）
      if (c.pool && (await 别线公海只给名(ctx.userId, [c.id])).has(c.id))
        return { summary: `${公海名打码(客户显名(c), true)}：别业务线的公海客户，只能看到客户名`, data: { id: c.id, name: 公海名打码(客户显名(c), true), 归属: "公海", 说明: "别业务线的公海客户，只给客户名；领取后才能看档案" }, records: [] };
      // 公海里的客户（E-628 三）：电话、WhatsApp 按公海码，微信、邮箱只留前 2 位，领回才看全
      const 号C = 公海脱敏(脱敏客户(ctx, c.id), !!c.pool);
      const 字C = <T extends string | null | undefined>(v: T): T => (c.pool && v ? (公海打码文字(v) as T) : v); const 微 = (await 微信脱敏器(ctx.userId))(c.id), 微C = <T extends string | null | undefined>(v: T): T => 字C(微(v)); // T-1421
      // 自由文本（备注、沟通、转写、任务、计划、下一步）里写的号码也按公海码打；名字整串是号码的另走公海名打码
      let 金额遮 = false; const 文C = (v: string): string => 公海文字打码(金额遮 ? 抹金额(v) : v, !!c.pool), 打名 = await 名字打码器(ctx.userId); // 整句里的名字按各自的客户认（T-1099）
      const 不给条 = await 口.沟通遮了几条(c.id, 可见跟进), 别线计划 = await 别线计划们(我, c.plans), 取到条 = c.followUps.length; // 同事的计划不给；留下的别线沟通是自己写的，号码打码（T-0803）
      c.followUps = await AI可读沟通(我, c.followUps, c.id); c.plans = c.plans.filter((p) => !别线计划.has(p.id));
      const b = ctx.b;
      /*
        企业版只用项目（10-28）：商机是项目的一个阶段，问「他那个项目到哪了」要看得到这位名下的项目。
        和客户页同一份取法（customers/[id]/page.tsx 的 项目们）：带限定的 prisma 按客户取，看得到哪些由限定层
        （lib/team-scope.ts 的 看得到的项目）说了算；最近动过的 10 个，再多的用 list_projects 按客户名查
      */
      const 只用项目 = 有规矩("麦麦") && b.projectMode === true;
      const 交接挡 = 只用项目 ? await 离职交接不放行条件({ id: ctx.userId }) : null; // T-0718：按组织看客户关着时，交接走的项目对旧上级不列（同 list_projects）
      const 项目行 = 只用项目
        ? await prisma.project.findMany({
            where: 口.项目({ customerId: c.id, ...(交接挡 ? { AND: [交接挡] } : {}) }),
            orderBy: { updatedAt: "desc" },
            take: 项目最多 + 1,
            select: { id: true, name: true, phase: true, node: true, result: true, nextStepAt: true, nextStepText: true, ownerId: true, pooledAt: true, source: true },
          })
        : [];
      // 同事项目上的计划不给（P0-3，P-看-12；E-1005：客户负责人看自己客户的全部，不藏）：只留没挂项目的、挂在上面这几个看得到的项目上的、本人的（和客户页同一个滤法，lib/enterprise/plan-owner-view.ts）
      c.plans = earliestScheduled(只用项目 ? 滤同事项目计划(c.plans, new Set(项目行.map((p) => p.id)), ctx.userId, !c.pool && c.salesOwnerId === ctx.userId).留下 : c.plans, (p) => scheduleOrder(p.plannedAt, p.plannedOn), 1);
      金额遮 = await 客户材料金额遮(我, c.id, c.followUps.map((f) => f.id), 项目行.map((p) => p.id)); // 看不到金额的人（判断同战前速览）：原文摘录、时间线、备注、待办、计划、下一步、项目名、已签约里的钱数都抹掉
      const 抹已签 = (v: string) => (金额遮 ? "[金额]" : v), 抹 = <T extends string | null | undefined>(v: T): T => (金额遮 ? 抹金额(v) : v); c.followUps = c.followUps.map((g) => 沟通打码(打名, g, c.id)).map((f) => ({ ...f, title: 抹(f.title), content: 抹(f.content), source: f.source ? { ...f.source, text: 抹(f.source.text) } : f.source }));
      const offset = ctx.recordOffset;
      const records: BriefRecord[] = c.followUps.map((f, i) => ({ n: offset + i + 1, id: f.id, date: dayjs(f.occurredAt).format("MM-DD"), label: FOLLOW_TYPE_MAP[f.type]?.label ?? f.type, excerpt: 文C(f.source?.text ?? f.content).slice(0, 160) }));
      let timeline = 文C(formatTimeline(c.followUps, { numbered: true })).replace(/^\[(\d+)\]/gm, (_m, n) => `[${Number(n) + offset}]`); const sources = c.followUps.filter((f) => f.source?.text).length;
      const 只名的 = 只用项目 ? await 口.别线项目名({}, 项目最多, { customerId: c.id, ...(交接挡 ? { AND: [交接挡] } : {}) }) : [];
      const 项目负责人 = 项目行.length
        ? new Map((await prisma.user.findMany({ where: { id: { in: [...new Set(项目行.map((p) => p.ownerId))] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]))
        : new Map<string, string>();
      // 后售培育（P-界面-63）：这几个项目一次判，节点按显示名报
      const 后售们 = 项目行.length ? await 后售项目们(项目行.map((p) => ({ ...p, customerId: c.id }))) : new Set<string>();
      // 改名后（10-31）库里旧节点名按新名报（本套位置，旧名换新名）
      const 本套字典 = 字典of(有规矩("麦麦")); const 项目 = 项目行.slice(0, 项目最多).map((p) => 本套位置(p, 本套字典)).map((p) => ({
        id: p.id,
        名称: 抹(公海名打码(p.name, !!c.pool)),
        阶段: p.phase,
        节点: 显示节点名(p.node, 后售们.has(p.id), 本套字典),
        结局: p.result ?? "进行中",
        下一步: p.nextStepText ? 文C(p.nextStepText) : null, 下一步时间: p.nextStepAt ? dayjs(p.nextStepAt).format("YYYY-MM-DD") : null,
        负责人: p.pooledAt ? "在公海" : (项目负责人.get(p.ownerId) ?? "已不在的成员"),
        // 历史分析回填的照列、标来源，不计入个数（system-created.ts，25E）
        ...(是历史分析(p) ? { 数据来源: `${来源字(p.source)}（旧沟通还原的，不计入个数和统计）` } : {}),
        // 仅记录用的（X-147）：为记一条沟通建的，标来源、说不算在推
        ...(是仅记录用(p) ? { 数据来源: `${来源字(p.source)}（为记一条沟通建的，不算在推、不计入统计）` } : {}),
      }));
      for (const p of 项目) if (p.下一步) (ctx.见过下一步 ??= new Set()).add(p.id);
      const 回填个 = 项目行.slice(0, 项目最多).filter(是历史分析).length, 进 = await X读进程(ctx.userId, 项目, { 洗: 文C, 另数: 项目行.length > 项目最多 ? (await prisma.project.findMany({ where: 口.项目({ customerId: c.id, processNotes: { some: {} }, AND: 交接挡 ? [交接挡] : [] }), select: { id: true } })).map((p) => p.id).filter((id) => !项目.some((p) => p.id === id)) : [] }), 让 = 沟通让出(20, 进); if (进 && c.followUps.length > 让.条数) records.splice(让.条数); if (进) timeline = 文C(formatTimeline(c.followUps.slice(0, 让.条数), { numbered: true, budget: 让.原文字数 })).replace(/^\[(\d+)\]/gm, (_m, n) => `[${Number(n) + offset}]`); // 项目进程和沟通共用额度（T-0727）
      const data = {
        id: c.id,
        // 全称选填（11-19）：没全称给显名（简称 → 客户编号），全称另给一格，模型别把显名当全称写回
        name: 公海名打码(客户显名(c), !!c.pool),
        全称: c.name ? 公海名打码(c.name, !!c.pool) : "（没填）",
        归属: 客户归属(ctx.userId, c),
        sourceLead: await 客户来源线索(c.id),
        // 电话一定要给：不给的话模型会如实说「系统里没存电话」，
        // 然后建议人去补一条**本来就存在**的数据——比缺功能更伤，
        // 它是在向用户断言 CRM 丢了东西
        profile: `${[c.school, c.grade, c.major].filter(Boolean).join(" / ") || "档案未填"}；${有规矩("麦麦") ? `电话（主联系人的，客户本身没有电话）${号C(主联系人电话(c.contacts)) || "未填"}` : `电话 ${号C(c.phone) || "未填"}`}；${外贸说法(c.extra && { ...c.extra, whatsapp: c.extra.whatsapp && 号C(c.extra.whatsapp), wechat: 微C(c.extra.wechat), email: 字C(c.extra.email) })}跟进状态「${statusLabel(b, c.followStatus)}」，决策状态「${statusLabel(b, c.decisionStatus)}」；负责人 ${负责人显示名(c.salesOwner.name)}；${
          外贸精简(b)
            ? // 外贸模版（2026-10-05）：不说推荐来源、预计签约（界面上没有）；签约就叫订单（订单号那张表 2026-10-29 删了）
              `订单 ${c.contracts.length ? 抹已签(合计文字(签约合计(c.contracts))) : "无"}`
            : `推荐来源 ${打名.名(c.referrerCustomer?.name, c.referrerCustomer?.id) ?? c.channel?.name ?? "无"}；预计签约 ${c.expectedSignOn ?? (c.expectedSignAt ? dayjs(c.expectedSignAt).format("YYYY-MM-DD") : "未定")}；已签约 ${c.contracts.length ? 抹已签(合计文字(签约合计(c.contracts))) : "无"}`
        }；备注：${备注打码(打名, 文C(c.remark || ""), c.id) || "无"}`,
        contacts: c.contacts.map((p) => `${打名.名(p.name, c.id)}${p.position ? `（${p.position}）` : ""}${p.isPrimary ? " 主要联系人" : ""}：${[p.phone && `电话 ${号C(p.phone)}`, p.wechat && `微信 ${微C(p.wechat)}`, p.email && `邮箱 ${字C(p.email)}`].filter(Boolean).join("、") || "没留联系方式"}`),
        openTasks: c.tasks.map((t) => `${文C(t.title)}${t.dueAt ? `（${给AI日期(scheduleValue(t.dueAt, t.dueOn), { 钟点: !t.dueOn })}）` : ""}`),
        nextPlan: c.plans[0] ? `${给AI日期(scheduleValue(c.plans[0].plannedAt, c.plans[0].plannedOn), { 钟点: !c.plans[0].plannedOn })} ${c.plans[0].method}：${文C(c.plans[0].subject)}` : null,
        ...(await 上级看的自动填(ctx.userId, 项目行.map((p) => p.id)).then((x) => (x.length ? { 系统自动填: x } : {}))), ...进?.段, ...(进 && c.followUps.length > 让.条数 ? { 沟通条数说明: `timeline 只列最近 ${让.条数} 条沟通` } : {}), timeline: timeline || (不给条 || 取到条 ? "" : "（从未跟进过）"), ...(取到条 > c.followUps.length ? { 回避说明: `另有 ${取到条 - c.followUps.length} 条跟进：${冷却内容不显示}；不是没跟进过` } : {}), ...(不给条 ? { 沟通说明: `另有 ${不给条} 条跟进记在别业务线的公海项目上，内容不显示；不是没跟进过` } : {}),
        ...(只用项目 ? { 项目: [...项目, ...只名的.map((p) => ({ id: p.id, 名称: 公海名打码(p.name, true), 说明: 别线项目说明 }))], ...(项目行.length > 项目最多 ? { 项目说明: `只列最近动过的 ${项目最多} 个，更早的用 list_projects 按客户名查` } : {}) } : {}),
      };
      return {
        summary: `${打名.名(公海名打码(客户显名(c), !!c.pool), c.id)}：${c.followUps.length} 条跟进${sources ? `、${sources} 段原文` : ""}${项目.length ? `、${项目行.length > 项目最多 ? `${项目最多}+` : 项目.length - 回填个} 个项目${项目行.length <= 项目最多 && 回填个 ? `（另有 ${回填个} 个历史分析回填的，不计入）` : ""}` : ""}${c.plans[0] ? "、1 条计划" : ""}${进 ? `、项目进程 ${进.话}（不算跟进）` : ""}`,
        data,
        records,
        ...(c.followUps[0] ? { 上次跟进: dayjs(c.followUps[0].occurredAt).format("YYYY-MM-DD") } : {}),
      };
    },
  },
  {
    name: "query_metric",
    description: `查业务数字，只查已发生的事、不做预测。签约金额 / 单数（企业版）按项目的「签约日期」算，还没填的暂按点进订单那天；回答照结果里的「口径」「项目上没填签约日期的笔数」说，没填的要说清有几单、请负责人补填。问别组 / 别人的业绩，结果里没有这个人或带「负责人说明」时是「您看不到（权限）」：回答第一句就说「看不到」，不要先报「0 元 / 0 单」。各 metric 能用的 groupBy：${Object.entries(VALID_GROUPS).map(([m, g]) => `${m}: ${g.join("|") || "无"}`).join("; ")}。`,
    args: '{"metric": "...", "groupBy": "..." 或 null, "from": null, "to": null, "listParts": true（可空；签约金额 / 单数追问「怎么来的」「是哪几笔」时给 true，列出组成这个数的那几笔）, "负责人": "某位同事的全名（可空；问「我签了几单」就填用户本人的名字；只看他一个人的签约数：总数和组成都只算他名下的；查不到 / 重名会说清）", "按本页": true（可空；' + 按本页说法 + '）}',
    async run(args, ctx) {
      let spec;
      try {
        spec = sanitizeQuerySpec(args, ctx.b);
      } catch (e) {
        return { summary: "查询规格不合法", data: { error: e instanceof Error ? e.message : "规格不合法" } };
      }
      const 指定 = await 指定负责人(args, spec, ctx.userId);
      if (指定.回) return 指定.回;
      spec = 指定.spec;
      const 页 = await 按本页范围(ctx, args), 页面条件 = 页?.客户;
      if (页面条件 && (spec.metric === "leads_count" || spec.metric === "lead_conversion")) return { summary: "当前范围是客户", data: { error: "页面筛选不能用于线索统计。请移除页面上下文后查询线索。" } };
      // E-846：签约金额不把「只因创建人看得到」的项目算进去
      const 组成: 签约组成 = { 总笔数: 0, 不计金额笔数: 0, 没登记签订日期: 0, 没填签约日期: 0, 笔们: [] };
      const 交接挡 = await 离职交接不放行条件({ id: ctx.userId }); // T-0718：按组织看客户关着时，交接走的项目不算进旧上级看到的线索 / 签约数（同项目页；开着 = null，不变）
      const 口 = await 开AI口(ctx.userId); // 别线公海项目不进笔数、金额、分组，不然换着时间、负责人问就试出来（T-0803）
      const 跟口 = 查数口径(ctx, spec.metric, spec.groupBy, spec.groupBy ? 维度显示(spec.groupBy, ctx.b) : null); const 客口 = await 客户数口径(ctx, spec, 页面条件); const rows = 补零行(await runQuery(spec, ctx.b, 客口.条件 ?? 页面条件, 有规矩("麦麦") && spec.metric === "contract_amount" ? await 仅创建人ids({ id: ctx.userId }) : undefined, 组成, true, 口.项目(交接挡 ?? {}), 口.沟通(跟口.条件)), !!客口.只我);
      if (spec.metric === "followups_count") await 记复盘数(ctx, spec.from, spec.to);
      const { shown, truncation, 共几个, 列几个, 未分行, 已转行, 行数话 } = 只列一部分(rows, spec.groupBy === "month", (行, 键) => (spec.groupBy === "sales" ? 记不打(行) : spec.groupBy === "channel" || spec.groupBy === "source" ? 记客户(行, 键.split("|")[0]) : 行)); // 分组名：同事不打、渠道按渠道认（T-1099）
      // 数据核算起始时间（228）：设了就在答话里说清「从哪天起算」，不设 = 不加这一句、逐字不变
      const 起算说明 = (await 统计起算条件()) ? 起算说明话(await 读统计起算日()) : "";
      // 指标名跟这家的叫法：外贸「签约金额」说「订单金额」（G.3 实测模型照抄成「这个月签了 2 单」）
      const 指标名 = 指标显示(spec.metric, ctx.b);
      const 按项目 = 组成.按项目 === true && (spec.metric === "contract_amount" || spec.metric === "contract_count"), 组成列 = 按项目 ? await 签约组成回答(组成, spec.metric === "contract_amount", args.listParts === true || args.listParts === "true", { 我: ctx.userId, 负责人名: 指定.负责人名, 口 }) : {}; const 看不到 = await 看不到业绩的人(spec, 指定.负责人名);
      return {
        summary: `${"看不到业绩的人" in 看不到 ? "【另有同事的业绩您看不到，不是 0】" : ""}${"负责人说明" in 组成列 ? "【看不到（权限）：先说「看不到」，不是 0 元 / 0 单】" : ""}${页 ? 页.话.replace("；", " · ") : ""}${指标名}${跟口.话}${客口.话}${spec.groupBy ? ` · ${维度显示(spec.groupBy, ctx.b)}` : ""}：${行数话}${起算说明}${按项目 ? `；按签约日期算，还没填的暂按点进订单那天（其中 ${组成.没填签约日期 ?? 0} 单还没填，共 ${组成.总笔数} 笔）${待核数of(组成) ? `；${待核旁注(待核数of(组成))}` : ""}` : ""}${页?.隐话 ?? ""}`,
        data: { ...没按本页(ctx, 页), ...跟口.说明, ...客口.说明, ...已转沟通说明(组成), metric: 指标名, unit: METRICS[spec.metric].unit, groupBy: spec.groupBy ? 维度显示(spec.groupBy, ctx.b) : null, range: spec.from || spec.to ? `${spec.from ?? "最早"} ~ ${spec.to ?? "今天"}` : "不限时间", rows: shown, ...(rows.length === 共几个 ? { 总行数: rows.length } : {}), ...(truncation ? { 说明: truncation } : {}), ...指标合计(spec.metric, rows, 共几个, 列几个, spec.groupBy === "month", !!spec.groupBy, 未分行, 已转行), ...(起算说明 ? { 起算说明: 起算说明.replace(/^；/, "") } : {}), ...(口.收着 ? (spec.metric === "customers_count" ? { 别线客户说明: 别线客户不算说明 } : { 别线说明: 别线项目不算说明 }) : {}), ...组成列, ...看不到 },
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
      const 打 = await 名字打码器(ctx.userId); // 摘录里的号按看的人去掉（T-1099）
      const range = recapRange(args);
      if (!range) return { summary: "时间范围不合法", data: { error: "请选择自然月/周或最近N天" } };
      const n = range.days;
      const 时间范围 = { gte: range.from, lte: range.to };
      /*
        条数、金额一律数全量（count / aggregate / groupBy），列表只是给模型看几条样子。
        原来拿只取了 50 / 30 条的列表去数：这个月 80 笔记录，AI 说 50 笔（2026-10-01 排查 C4）。
        「我签的单」按签约那一刻是谁的单算（ContractOwner，排查 B2）；老签约没有那一行，按客户现在的负责人。
      */
      // 这里只数「我自己记的」：市场视角 / 部门市场只遮别人记的沟通（E-585，P-看-20），记录人 = 我的照常给，所以不再加遮挡条件
      // 沟通条数默认只算有效沟通（P-沟通-16）；不算有效沟通的单报一个数（无效跟进笔数）
      // 数据核算起始时间（E-1372）：个人回顾的笔数 / 单数 / 新建数按客户建档日截（设了才加，不设条件逐字不变）；答话里说清
      const 回顾起算 = await 统计起算客户条件();
      const 客户截 = 回顾起算 ? { customer: 回顾起算 } : {};
      const 沟通截 = await 统计起算沟通条件().then((c) => (c ? { AND: [c] } : {})); // 264-3：挂项目 / 没挂各按各的建档日
      const 口 = await 开AI口(ctx.userId), 我的跟进 = 口.沟通({ ownerId: ctx.userId, occurredAt: 时间范围, AND: [成员表有效沟通] }, 沟通截);
      const 我的无效跟进 = 口.沟通({ ownerId: ctx.userId, occurredAt: 时间范围 }, { ...只算无效, ...沟通截 });
      const 我的签约 = { signedAt: 时间范围, ...客户截, OR: [{ owner: { is: { salesOwnerId: ctx.userId } } }, { owner: { is: null }, customer: { salesOwnerId: ctx.userId } }] };
      const 项目签约 = await 回顾按项目签约(ctx.userId, ctx.b, range);
      记本人数(ctx); await 记复盘数(ctx, range.from, range.to);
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
      const 我新建的: Prisma.CustomerWhereInput = 回顾起算 ? { id: { in: ids }, AND: [{ createdAt: 时间范围 }, 回顾起算] } : { id: { in: ids }, createdAt: 时间范围 };
      // 客户转走后本人记的沟通、建的客户照数，看不到的只报几笔几位（T-1507）
      const { 跟进笔数, 跟了几位, 新建数, 无效笔数, 看不到 } = await 回顾照数(ctx.userId, { 跟进: 我的跟进, 无效: 我的无效跟进, 新建: 我新建的 });
      // 取行按币种合计（不换汇）：币种在 ContractMoney 上，aggregate 分不了
      const 全部签约 = 项目签约 ? [] : await prisma.contract.findMany({ where: 我的签约, select: { amount: true, ...带币种.签约 } });
      const [跟进, 签约, 新建, 完成的计划] = await Promise.all([
        prisma.followUp.findMany({ where: 我的跟进, orderBy: { occurredAt: "desc" }, take: 50, select: { id: true, ownerId: true, customerId: true, type: true, title: true, content: true, occurredAt: true, customer: { select: { ...显名列, followStatus: true, pool: { select: { customerId: true } } } } } }),
        项目签约 ? Promise.resolve([]) : prisma.contract.findMany({ where: 我的签约, orderBy: { signedAt: "desc" }, take: 30, select: { customerId: true, amount: true, signedAt: true, customer: { select: { ...显名列, pool: { select: { customerId: true } } } }, ...带币种.签约 } }),
        prisma.customer.findMany({ where: 我新建的, orderBy: { createdAt: "desc" }, take: 30, select: { ...显名列, phone: true, contacts: 主联系人号码选, followStatus: true, createdAt: true, pool: { select: { customerId: true } } } }),
        prisma.followPlan.count({ where: { ownerId: ctx.userId, done: true, doneAt: 时间范围, ...客户截, NOT: [{ subject: { endsWith: 进公海关待办尾 } }, { subject: { endsWith: 转让关待办尾 } }, { subject: { endsWith: 丢单关待办尾 } }] } }),
      ]);
      // 别线公海客户只给名：现在的跟进状态、电话不给，本人写的沟通照给（T-1153）
      const 别线 = await 别线公海只给名(ctx.userId, [...跟进.filter((f) => f.customer.pool).map((f) => f.customerId), ...新建.filter((c) => c.pool).map((c) => c.id)]);
      // 同一个人这一段里跟了几次，合成一行——一周跟同一位五次，列五行只是噪音
      const 给看 = await 沟通给看档(await 读我(ctx.userId), 跟进), 按人 = new Map<string, { 姓名: string; 次数: number; 最近: string; 最近聊了: string; 跟进状态?: string }>(); // 回避期内正文收起、次数照算（T-0771）
      for (const f of 跟进) {
        const k = f.customer.id, 有 = 按人.get(k);
        if (有) 有.次数++;
        else 按人.set(k, 记客户({ 姓名: 公海名打码(客户显名(f.customer), !!f.customer.pool), 次数: 1, 最近: 给AI日期(f.occurredAt), 最近聊了: 收起话(给看.get(f.id)) ?? 打.名(公海文字打码(f.title || f.content, !!f.customer.pool || !!给看.get(f.id)?.打码), f.customer.id).slice(0, 60), ...(别线.has(k) ? {} : { 跟进状态: statusLabel(ctx.b, f.customer.followStatus) }) }, k));
      }
      const 完成时间未知 = await prisma.followPlan.count({ where: { ownerId: ctx.userId, done: true, doneAt: null, NOT: [{ subject: { endsWith: 进公海关待办尾 } }, { subject: { endsWith: 转让关待办尾 } }, { subject: { endsWith: 丢单关待办尾 } }] } });
      const 金额 = 项目签约 ? 项目签约.金额文字 : 合计文字(签约合计(全部签约)), 签约数 = 项目签约 ? 项目签约.签约数 : 全部签约.length, 暂按 = 项目签约?.暂按数 ?? 0, 不计 = 项目签约?.不计金额数 ?? 0;
      const 签约明细 = 项目签约 ? 项目签约.签约行 : 签约.map((c) => 记客户({ 客户: 公海名打码(客户显名(c.customer), !!c.customer.pool), 金额: 签约金额(c), 币种: 签约币种(c), 签约日: dayjs(c.signedAt).format("YYYY-MM-DD") }, c.customerId));
      const 进 = await X读我的进程(ctx.userId, 时间范围); return {
        summary:
          `${range.label}：跟了 ${跟了几位} 位${ctx.b.customer}、${跟进笔数} 笔${无效笔数 ? "有效" : ""}记录${其中看不到(看不到.跟进笔数, "笔")}${无效笔数 ? `（另有 ${无效笔数} 笔不算有效沟通）` : ""}` +
          `${签约数 ? `，签了 ${签约数} 单共 ${金额}${暂按 ? `（其中 ${暂按} 单还没填签约日期，暂按进订单那天算）` : ""}${不计 ? `（其中 ${不计} 单金额没算进去：结局是异常状态）` : ""}` : "，没有签约"}` +
          `，可核实本人建档 ${新建数} 位${其中看不到(看不到.新建数, "位")}${回顾起算 ? 起算说明话(await 读统计起算日()) : ""}${进 ? `；另记项目进程 ${进.话}（不算跟进）` : ""}`,
        data: {
          天数: n,
          范围: `${dayjs(range.from).format("YYYY-MM-DD HH:mm")} ~ ${dayjs(range.to).format("YYYY-MM-DD HH:mm")}`,
          建档口径: "按创建/线索新建转化操作人或导入人统计；缺建档记录的旧客户不推断当前负责人为建档人",
          ...(完成时间未知 ? { 完成时间未知的旧计划: 完成时间未知, 计划说明: "旧已完成计划没有可靠完成时间，未计入本期完成数" } : {}),
          跟了几位,
          跟进笔数, ...进?.段,
          跟进口径: "这里的跟进笔数 / 跟了几位只数你本人记的有效沟通（同事记在你项目上的不算；不算有效沟通的另列在无效跟进笔数）。复盘「沟通」页签数的是你负责的项目上谁记的都算，所以两边数字可能不同，回答时说清数的是哪一种",
          ...(无效笔数 ? { 无效跟进笔数: 无效笔数 } : {}),
          ...(看不到.跟进笔数 || 看不到.新建数 ? { 看不到的说明: `跟进笔数里有 ${看不到.跟进笔数} 笔（${看不到.跟了几位} 位）、新建里有 ${看不到.新建数} 位现在看不到明细（${看不到的原因}）；数字已经算上，只报数，不要猜是谁` } : {}),
          ...(跟进笔数 - 看不到.跟进笔数 > 跟进.length || 签约数 > 签约明细.length || 新建数 - 看不到.新建数 > 新建.length ? { 说明: "下面的明细只列了最近的一部分，数字以上面为准" } : {}),
          ...(暂按 ? { 项目上没填签约日期的笔数: 暂按, 没填签约日期的说明: `其中 ${暂按} 单暂按进订单那天算（还没填签约日期）；要补上请在项目详情里填「签约日期」` } : {}),
          ...(不计 ? { 进了订单但金额不计的笔数: 不计, 不计原因: "结局是异常状态" } : {}), ...(项目签约 && 口.收着 ? { 别线说明: 别线项目不算说明 } : {}), ...(项目签约?.看不到数 ? { 已转给同事的单说明: 看不到的签约话(项目签约.看不到数) } : {}), ...(项目签约?.金额被遮数 ? { 金额看不到的说明: 签约金额看不到话(项目签约.金额被遮数) } : {}),
          完成的计划: 完成的计划,
          跟过的人: [...按人.values()],
          签约: 签约明细,
          签约合计: 金额,
          新建的客户: 新建.map((c) => 记客户({ 姓名: 公海名打码(客户显名(c), !!c.pool), ...(别线.has(c.id) ? {} : { [有规矩("麦麦") ? "主联系人电话" : "电话"]: 脱敏客户(ctx, c.id)(客户电话(c)), 跟进状态: statusLabel(ctx.b, c.followStatus) }), 建档日: dayjs(c.createdAt).format("YYYY-MM-DD") }, c.id)),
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
      const [page, 项目] = await Promise.all([loadWatchlistPage(dayjs(), team ? { 看的人: ctx.userId } : { ownerId: ctx.userId }, 0, 12), 取AI项目下一步({ 我: await 读我(ctx.userId), now: new Date(), ...(team ? {} : { ownerId: ctx.userId }), 只逾期: true })]);
      return { summary: `${team ? "当前可见团队" : "我名下"}共 ${page.total} 位，显示 ${page.items.length} 位${项目.逾期数 ? `；另有 ${项目.逾期数} 个项目的下一步已逾期` : ""}`, data: {
        范围: team ? "当前权限内团队" : "我名下", 总数: page.total, 显示: page.items.length, ...(项目.逾期数 ? { 项目下一步逾期: { 总数: 项目.逾期数, 最近逾期: 项目.逾期 } } : {}), ...(team && (await 非别线公海客户条件(ctx.userId)) ? { 说明: "同事在别业务线公海客户上的计划不在内；这些客户里的沉睡客户只给客户名" } : {}),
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
        prisma.followPlan.findMany({ where: { done: false, ownerId: ctx.userId }, orderBy: [{ plannedAt: "asc" }, { id: "asc" }], select: { id: true, subject: true, plannedAt: true, plannedOn: true, method: true, carriedFrom: true, customer: { select: { ...显名列, pool: { select: { customerId: true } } } } } }),
        prisma.task.findMany({ where: { done: false, ownerId: ctx.userId }, orderBy: [{ dueAt: "asc" }, { id: "asc" }], select: { id: true, title: true, dueAt: true, dueOn: true, carriedFrom: true, customer: { select: { ...显名列, pool: { select: { customerId: true } } } } } }),
      ]);
      const plans = earliestScheduled(pendingPlans, p => scheduleOrder(p.plannedAt, p.plannedOn), 10);
      const tasks = earliestScheduled(pendingTasks, t => scheduleOrder(t.dueAt, t.dueOn), 10);
      /*
        口径和首页、左栏角标、Dock 一个（lib/overdue.ts）：早于**今天零点**才算逾期，今天上午 9 点没做的还算今天的。
        条数用 count 数全量，不拿只取了 10 条的列表去数——手上 15 条，原来会说 10 条（2026-10-01 排查 C4）。
      */
      const [计划数, 待办数, 逾期数, 项目] = await Promise.all([
        prisma.followPlan.count({ where: { done: false, ownerId: ctx.userId } }),
        prisma.task.count({ where: { done: false, ownerId: ctx.userId } }),
        数逾期跟进(prisma, { ownerId: ctx.userId }),
        取AI项目下一步({ 我: await 读我(ctx.userId), now: new Date(), ownerId: ctx.userId }),
      ]);
      const data = {
        项目下一步: 项目下一步合起来(项目),
        跟进计划: plans.map((p) => ({ customerId: p.customer.id, name: 公海名打码(客户显名(p.customer), !!p.customer.pool), when: 给AI日期(scheduleValue(p.plannedAt, p.plannedOn), { 钟点: !p.plannedOn }), method: p.method, subject: p.subject, overdue: 是逾期(scheduleValue(p.plannedAt, p.plannedOn)), ...(p.carriedFrom ? { 接手自: p.carriedFrom } : {}) })),
        待办: tasks.map((t) => ({ customerId: t.customer.id, name: 公海名打码(客户显名(t.customer), !!t.customer.pool), when: t.dueAt ? 给AI日期(scheduleValue(t.dueAt, t.dueOn), { 钟点: !t.dueOn }) : null, title: t.title, overdue: 是逾期(scheduleValue(t.dueAt, t.dueOn)), ...(t.carriedFrom ? { 接手自: t.carriedFrom } : {}) })),
        ...(计划数 > plans.length || 待办数 > tasks.length || 项目.今起数 > 项目.今起.length || 项目.逾期数 > 项目.逾期.length ? { 说明: "下面只列了最早的各 10 条，条数以 summary 为准；项目下一步先列今天起（时间早的在前）再列逾期（最近逾期的在前）" } : {}),
      };
      const 段 = [计划数 && `${计划数} 条计划`, 待办数 && `${待办数} 条待办`, 项目.今起数 + 项目.逾期数 && `${项目.今起数 + 项目.逾期数} 个项目有下一步（其中 ${项目.逾期数} 个已逾期）`].filter(Boolean).join("、");
      return { summary: 段 ? `${段}${逾期数 ? `，其中计划和待办里 ${逾期数} 条已逾期` : ""}` : "手上没有没做完的", data };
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
    description: "列渠道（客户从哪儿来：合作方、中介、转介绍人），每个渠道的负责人、直接带来多少客户、连转介绍一共多少、签约额、停用与否。问「有哪些渠道」「哪个渠道带来的客户最多」用它。历史专用渠道（只承载历史客户）不给数、不参与排名。",
    args: '{"keyword": "名字里的关键词，可空", "includeInactive": true|false 可空，默认不列停用的, "sortBy": "签约额"|"客户数" 可空；问「哪个渠道签约最多 / 带来客户最多」必须传，在全部渠道里排好再取前 50，不传只给最近建档的 50 个"}',
    async run(args, ctx) {
      const 打 = await 名字打码器(ctx.userId);
      const 号 = 脱敏(ctx);
      const q = str(args.keyword, 20);
      const 排序 = args.sortBy === "签约额" || args.sortBy === "客户数" ? args.sortBy : null;
      const where = {
        ...(q ? { name: { contains: q } } : {}),
        // 停用按 渠道启用（P-渠道-13）：主渠道停了的子渠道也算停用，和渠道页一个口径
        ...(args.includeInactive === true ? {} : 启用渠道条件),
      };
      // 要按签约 / 客户数排：先取全部再在服务端算完排序、最后截 50（不能先按建档时间截 50 个再算，T-0642 实操漏了 8 个有签约的渠道）
      const rows = await prisma.channel.findMany({
        where,
        orderBy: { createdAt: "desc" },
        ...(排序 ? {} : { take: 50 }),
        select: {
          id: true, name: true, phone: true, active: true, remark: true, createdAt: true, endDate: true, main: { select: { active: true, category: true } },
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
      /*
        T-0642：企业版只用项目时合同表是空的（c2 实测各渠道都是 0），签约额和 query_metric 同一个取数函数（channel-signed.ts → runQuery 按项目签约口径、按渠道分组）；
        两位小数、按币种分开、遮金额 / 异常状态 / 起算日都跟 query_metric 一样。别的版本照旧按合同表。
      */
      const 只项目 = await 企业版只用项目(), 项目签约 = 只项目 ? await 包口.渠道签约(ctx.b, ctx.userId) : null;
      const 看不到签约 = 只项目 && !项目签约 ? "这家没装渠道，看不到各渠道签约额（不是 0）" : null; if (看不到签约 && 排序 === "签约额") return { summary: 看不到签约, data: { error: 看不到签约 } };
      const 渠道签约额 = (id: string) => (看不到签约 ?? (项目签约 ? 币额文字(项目签约.get(id)) : 汇总[id].chainMoney.length ? 合计文字(汇总[id].chainMoney) : 0));
      const 签约排序数 = (id: string) => (项目签约 ? 币额排序数(项目签约.get(id)) : 汇总[id].chainAmount);
      const 总数 = 排序 ? rows.length : await prisma.channel.count({ where });
      const 有签约数 = 看不到签约 ? null : 排序 ? (项目签约 ? rows.filter((c) => 项目签约.has(c.id)).length : rows.filter((c) => 汇总[c.id].chainMoney.length).length) : 项目签约 ? (await prisma.channel.findMany({ where, select: { id: true } })).filter((c) => 项目签约.has(c.id)).length : null;
      if (排序) {
        const 值 = (c: (typeof rows)[number]) => (渠道不进分组统计(c) ? -1 : 排序 === "签约额" ? 签约排序数(c.id) : 汇总[c.id].chainCustomers);
        rows.sort((a, b) => 值(b) - 值(a));
        rows.splice(50);
      }
      // 合计行：签约额同上面各行（项目模式吃项目签约表，和 query_metric contract_amount 同数）；说明里的 N 是实际合进去的个数
      const 参与们 = rows.filter((c) => !渠道不进分组统计(c));
      const 合计行们 = [渠道合计行(参与们.map((c) => ({ 直接带来: 汇总[c.id].directCustomers, 连转介绍一共: 汇总[c.id].chainCustomers, 币种合计: 项目签约 ? 项目签约.get(c.id) ?? [] : 汇总[c.id].chainMoney })), 总数 > rows.length ? { 前: rows.length, 共: 总数, 历史: rows.length - 参与们.length } : null)].filter((x) => x !== null);
      if (看不到签约) for (const 行 of 合计行们) if (行) 行.这条链的签约额 = 看不到签约;
      return {
        summary: `${rows.length} 个渠道${总数 > rows.length ? `（共 ${总数} 个，${排序 ? `按${排序}排的前 ${rows.length} 个` : "这里只列最近建档的 50 个；问「哪个渠道签约 / 客户最多」必须传 sortBy=签约额 或 客户数，不然会漏"}）` : ""}${有签约数 === null ? "" : `；有签约的渠道共 ${有签约数} 个`}${项目签约 && (await 开AI口(ctx.userId)).收着 ? `。${别线项目不算说明}` : ""}${看不到签约 ? `。${看不到签约}` : ""}`,
        data: [...rows.map((c) => 渠道不进分组统计(c)
          // 历史渠道（E-1186）：只承载历史客户，不给客户数 / 签约额、不参与排名
          ? 记客户({ 名称: c.name, 渠道负责人: c.channelOwner?.name ?? "未指定", 备注: "历史专用：不统计客户数和签约额，不参与渠道排名", 电话: 号(c.phone ?? null), 状态: 渠道启用(c) ? "在用" : "已停用", 历史专用: true }, c.id)
          : 记客户({
          名称: c.name,
          渠道负责人: c.channelOwner?.name ?? "未指定",
          直接带来: 汇总[c.id].directCustomers,
          连转介绍一共: 汇总[c.id].chainCustomers,
          // 按币种写（不换汇）：「US$ 3,200 · ¥ 19,800」
          这条链的签约额: 渠道签约额(c.id),
          电话: 号(c.phone ?? null),
          状态: 渠道启用(c) ? "在用" : "已停用",
          备注: 打.名(c.remark ?? null), // 备注里的号不因渠道是自己的就放开
        }, c.id)), ...合计行们],
      };
    },
  },
  {
    name: "list_leads",
    description: "列线索（还没建档的潜在客户）。问「有哪些线索」「哪些线索还没跟」用它；线索和客户是两张表，别用 search_customers 找线索。",
    args: `{"keyword": "名称/联系人/电话里的关键词，可空", "status": "${LEAD_STATUSES.join("/")}，可空", "source": "线索来源，可空"}`,
    async run(args, ctx) {
      const q = str(args.keyword, 20);
      const status = str(args.status, 10);
      const source = str(args.source, 20);
      // 开关「公海按业务线」开着：已转成别线公海客户的线索不列、不计数（customerId 空 = 还没建档，照旧）；关着 = null，与之前一样
      const 非别 = await 非别线公海客户条件(ctx.userId);
      const where = {
        // 电话藏着的人不按号码搜（Y27，线索关键词条件里按藏号跳过电话列）；带横线存的电话按号键比，纯数字也搜得到
        ...(q ? await 线索关键词条件(q, ctx.userId) : {}),
        ...(status ? { status } : {}),
        ...(source ? { source } : {}),
        ...(非别 ? { AND: [{ OR: [{ customerId: null }, { customer: { is: 非别 } }] }] } : {}),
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
            id: l.id, 名称: l.name, 联系人: l.contact, 电话: 脱敏客户(ctx, l.customerId)(l.phone),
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
「多久没动的」用 idleDays，「公海里的」用 pooled（不给就不含公海里的；分业务线看公海时，再带别的条件就不列别业务线的，只按名字找才列名字）。按最近改过排，给总数和各阶段个数；每个项目带「归属」，回答按归属分开说。${金额看不到工具说明}`,
    args: `{"phase": "${阶段们.join("/")}，可空", "node": "当前进程名，可空（客户名下已有订单阶段在途（不含异常状态）或交付结清的项目、停在潜客培育的叫「后售培育」，问复购 / 老客户再起的线索用 node=后售培育；node=潜客培育 不含后售培育）", "result": "${结局们.join("/")}/全部，可空，默认只看进行中", "ownerName": "负责人姓名，可空", "keyword": "项目名或客户名里的关键词，可空", "idleDays": 至少几天没动，可空, "pooled": 只看公海里的，可空}`,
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
        ...(天 ? { updatedAt: { lt: dayjs().subtract(天, "day").toDate() } } : {}),
        // 公海里的项目只在问公海时列（P-看-03；企业版项目列表默认也不列公海项目，lib/project/list.ts 列表条件）。团队版照旧混着、行上写「在公海」
        ...(args.pooled === true ? { pooledAt: { not: null } } : 有规矩("麦麦") ? { pooledAt: null } : {}),
      };
      const 词条件 = 词 ? await 项目关键词条件(词) : null;
      if (词条件) {
        const 已有 = Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : [];
        where.AND = [...已有, 词条件];
      }
      // T-0718：「按组织看客户」关着时，离职交接走的项目对旧上级同项目页剔掉（lib/enterprise/offboard-hidden.ts，同 能看项目 判定）；开着 = null
      const 口 = await 开AI口(ctx.userId), 交接挡 = await 离职交接不放行条件({ id: ctx.userId }), 页 = args.pooled === true && ctx.页面 === "公海" ? await 页面范围条件(ctx) : null; // 公海页上的筛选（T-0828）
      const 可取 = 口.项目({ AND: [where, ...(交接挡 ? [交接挡] : []), ...(页 ? [页.项目] : [])] }); // 别线公海项目不取、不数、不进合计；只按名字找时另要名字，按名字排，不看有没有结束（T-0803）
      const 只名的 = !页 && 列项目只按名字(args) ? await 口.别线项目名(词 ? await 项目名关键词条件(词) : {}, 30, 交接挡) : [];
      /*
        历史沟通分析回填的项目（system-created.ts「所有统计都不算」，25E）：总数、各阶段个数不算它；
        明细照旧列出（同项目列表 / 公海页），行上标「数据来源」、写明不计入，另报有几个
      */
      // 仅记录用的（X-147，还停在潜客培育）同样照列、不计入（不进统计 = 历史分析 + 仅记录用）
      // 数据核算起始时间（E-1372）：「有几个」按起算日截（建档日在这天之前的项目不数）；「列出来」的明细不截，答话里说清列表含起算日以前的。不设 = 不加
      // 统计起算条件 里已判企业版：不是企业版 = undefined（不截）
      const 起算where = await 统计起算条件();
      const 起算日 = 起算where ? await 读统计起算日() : null;
      const 计数where = 并条件(并条件(可取, 不进统计), 起算where);
      const [total, 各阶段, 回填数, rows0] = await Promise.all([
        prisma.project.count({ where: 计数where }),
        prisma.project.groupBy({ by: ["phase"], where: 计数where, _count: { _all: true } }),
        prisma.project.count({ where: 并条件(可取, { OR: [历史分析的, 仅记录用的] }) }),
        prisma.project.findMany({
          where: 可取, orderBy: { updatedAt: "desc" }, take: 30,
          select: {
            id: true, name: true, customerId: true, ownerId: true, phase: true, node: true, result: true, amount: true, currency: true, contractAmount: true, contractCurrency: true, amountPending: true, source: true, ...(结算开着() ? 结算金额列 : {}),
            nextStepAt: true, nextStepText: true, updatedAt: true, createdAt: true, pooledAt: true, customer: { select: { ...显名列, pool: { select: { customerId: true } } } }, exceptionCategory: { select: { name: true } },
          },
        }),
      ]);
      // 多合同开着：合同金额取合同合计（一句；关着原样、不查库），别的币种在 别币（金额第二刀 G）
      const rows = await 换合同合计(rows0);
      const [人, 可见, 后售们] = await Promise.all([
        prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((p) => p.ownerId))] } }, select: { id: true, name: true } }),
        看得到的客户(rows.map((p) => p.customerId)),
        // 输出的进程按显示名写：这一批一次判
        有规矩("麦麦") ? 后售项目们(rows) : Promise.resolve(new Set<string>()),
      ]);
      const 名字 = new Map(人.map((u) => [u.id, u.name]));
      const me = { id: ctx.userId };
      // 公海里同事客户的项目不露客户名（和项目页一个规矩，见 lib/project/db.ts 的 露客户）；按客户名搜到的也剔掉，免得拿名字试出来
      const 字典 = 字典of(有规矩("麦麦"));
      // 项目名带分隔时 includes 对不上整号；数字串相等仍算对上。按客户名搜到、又看不到客户的，照旧剔掉。
      const 词号 = 词 ? 名字数字串(词) : "";
      const 项目名对上 = (名: string) => !!词 && (名.includes(词) || (!!词号 && 名字数字串(名) === 词号));
      // E-846：只因「自己建的」才看得到的项目，金额、合同金额不给，订单金额合计也不算
      const 仅创 = await 展开金额遮(await 仅创建人ids(me, 可取), rows.map((p) => p.id)); // E-1266：公海里的（市场管理 / 渠道运营）、下级建别人负责的也在内
      const 开 = 结算开着(); // 金额第一刀：关着一切照旧（字段名、数字都不变）
      const 钱of = (p: Parameters<typeof 订单展示金额含来源>[0]) => 订单展示金额含来源(p, 开);
      const 列 = rows.filter((p) => !词 || 项目名对上(p.name) || 露客户(me, p, 可见)).map((p) => 本套位置(仅创.has(p.id) ? { ...p, amount: 0, contractAmount: null, ...(开 ? { settleAmount: null, settleCurrency: null, settleStatus: null } : {}) } : p, 字典));
      // 带关键词时总数也按剔过的算（最多 30 个），不然「1 个项目、列出 0 个」一样露了底；历史回填的照样不算
      const 起算时 = 起算日 ? 起算时刻(起算日) : null;
      const 计入 = 列.filter((p) => !是历史分析(p) && !是仅记录用(p) && (!起算时 || p.createdAt >= 起算时));
      // 带关键词时按剔过的（最多 30 个）在内存里合；不带关键词 = 全量条件下服务端合
      const 合计们 = 词
        ? (() => {
            const 合: Record<string, number> = {};
            for (const p of 计入) if (p.phase === "订单" && p.result !== "异常状态") { const m = 合计金额(p, 开); if (m.数) 合[m.币种] = Math.round(((合[m.币种] ?? 0) + m.数) * 100) / 100; if (!仅创.has(p.id) && 钱of(p).来源 === "合同") for (const 别 of p.别币 ?? []) if (别.数) 合[别.币种] = Math.round(((合[别.币种] ?? 0) + 别.数) * 100) / 100; }
            return { 订单金额合计: 合, 订单金额合计说明: 带待核话(空则异常说明(合, r === "异常状态", 合计说明按列出), 计入.filter((p) => p.phase === "订单" && p.result !== "异常状态" && !仅创.has(p.id) && 待核算数(p, 开)).length) };
          })()
        : await 订单金额合计(仅创.size ? 并条件(计数where, { NOT: 仅创建人条件(me, 仅创) }) : 计数where, r === "异常状态", 开);
      const 看不到数 = !仅创.size ? 0 : 词 ? 计入.filter((p) => 仅创.has(p.id) && p.phase === "订单" && p.result !== "异常状态").length : await 数被遮订单(计数where, 仅创建人条件(me, 仅创), 开); // 和合计同口径：不带关键词按全量数、带关键词按计入的订单（非异常）数
      if (看不到数) 合计们.订单金额合计说明 = `${合计们.订单金额合计说明}；${金额看不到合计说明(看不到数)}`;
      const 数 = 词 ? 计入.length : total;
      const 个数 = (ph: string) => (词 ? 计入.filter((p) => p.phase === ph).length : (各阶段.find((g) => g.phase === ph)?._count._all ?? 0));
      const 回填 = 词 ? 列.length - 计入.length : 回填数;
      // 丢单 / 流失（E-822）：按这两个结局看时带「已排除历史导入 N 个项目」（总数已排掉；只看这两个结局才带，别的结局 / 全部不带）
      const 排除话 = 有规矩("麦麦") && r && r !== "全部" && 是结局(r) && 值碰丢单流失({ 运算: "等于", 值: r }) ? 已排除历史导入字(await 数已排除历史导入()) : null;
      // 按名字问（T-1153）：这一路没列出来，再按全范围（含本线公海）数一次，还是没有才算查无
      const 按名 = 口.收着 && 词 && Object.entries(args).every(([k, v]) => k === "keyword" || k === "pooled" || !v)
        ? { 词, 找到: 列.length + 只名的.length > 0 || (await prisma.project.count({ where: 口.项目({ AND: [{ OR: [await 项目名关键词条件(词), { customer: { is: await 客户名或整号(词) } }] }, ...(交接挡 ? [交接挡] : []), ...(await 非别线公海客户条件(ctx.userId).then((c) => (c ? [项目客户挡(c, ctx.userId)] : [])))] }) })) > 0 }
        : undefined;
      const 自动填 = await 上级看的自动填(ctx.userId, 列.map((p) => p.id)); for (const p of 列) if (p.nextStepText) (ctx.见过下一步 ??= new Set()).add(p.id);
      const 进 = await X读进程(ctx.userId, 列.map((p) => ({ id: p.id, 名称: 公海名打码(p.name, !!p.customer.pool) }))); return {
        summary: `${数} 个项目（${阶段们.map((ph) => `${ph} ${个数(ph)}`).join("、")}）${数 + 回填 > 列.length ? `，列出最近改过的 ${列.length} 个` : ""}${回填 ? `；另有 ${回填} 个历史分析回填 / 仅记录用的项目（照列、不计入个数）` : ""}${排除话 ? `；${排除话}（回答丢单 / 流失时在答案末尾原样带上这一句）` : ""}${起算日 && 起算时 ? `${起算说明话(起算日)}；下面列出的项目不按起算日截，含建档在这天以前的` : ""}${进 ? `；列出的项目里有项目进程 ${进.话}（不算跟进）` : ""}`,
        ...(!页 && 口.收着 && 列项目只按名字(args) ? { 按名字列: true } : {}), ...(按名 ? { 按名 } : {}), data: {
          ...(按名?.找到 === false ? { 别线没找到: 别线没找到说明 } : {}),
          ...(排除话 ? { 已排除历史导入: 排除话 } : {}),
          总数: 数,
          各阶段: Object.fromEntries(阶段们.map((ph) => [ph, 个数(ph)])),
          ...合计们, ...进?.段, ...(自动填.length ? { 系统自动填: 自动填 } : {}),
          ...(只名的.length ? { 别线说明: `末尾 ${只名的.length} 个是别业务线的公海项目，只给名字，不计入总数和合计；有没有结束也看不到，不要说成进行中` } : 口.收着 && args.pooled === true ? { 别线说明: 别线项目不算说明 } : {}),
          项目: [...列.map((p) => ({
            id: p.id,
            名称: 公海名打码(p.name, !!p.customer.pool),
            ...(露客户(me, p, 可见) ? { customerId: p.customerId, 客户: 公海名打码(客户显名(p.customer), !!p.customer.pool) } : { 客户: "（公海里同事的客户，看不到名字）" }),
            阶段: p.phase,
            节点: 显示节点名(p.node, 后售们.has(p.id), 字典),
            结局: p.result ?? "进行中",
            ...(p.result === "异常状态" && p.exceptionCategory ? { 异常类别: p.exceptionCategory.name } : {}),
            // 异常状态（作废、纠纷取消、项目停滞，E-789）：不算业绩、不算提成；金额照列，汇总订单金额用服务端的「订单金额合计」
            ...(p.result === "异常状态" ? { 金额说明: "异常状态：不计业绩、不计提成；汇总订单金额请用「订单金额合计」（已扣掉），不要自己加；改回进程后才算" } : {}),
            // 订单阶段以合同金额（合同币种）为准，合同金额空才用金额（lib/project/order-amount.ts）；商机、线索照旧
            // 开着「财务管理」：字段改叫「订单金额」并标来源（结算 / 合同 / 预计）；关着一字不变
            ...(仅创.has(p.id) ? { [开 ? "订单金额" : "订单金额（合同优先）"]: 金额看不到标记 } : 开 ? { 订单金额: 钱of(p).数, 币种: 钱of(p).币种, 金额来源: 钱of(p).来源 } : { "订单金额（合同优先）": 钱of(p).数, 币种: 钱of(p).币种 }), ...(!仅创.has(p.id) && 待核算数(p, 开) ? { 金额待核: 待核角标说明 } : {}),
            负责人: p.pooledAt ? "在公海" : (名字.get(p.ownerId) ?? "已不在的成员"),
            归属: p.pooledAt ? 归属叫法.公海 : p.ownerId === ctx.userId ? 归属叫法.我 : 归属叫法.别人,
            下一步: 公海文字打码(p.nextStepText ?? null, !!p.customer.pool), 下一步时间: p.nextStepAt ? dayjs(p.nextStepAt).format("YYYY-MM-DD") : null,
            多久没动: `${dayjs().diff(p.updatedAt, "day")} 天`,
            ...(是历史分析(p) ? { 数据来源: `${来源字(p.source)}（旧沟通还原的，不计入个数和统计）` } : {}),
            ...(是仅记录用(p) ? { 数据来源: `${来源字(p.source)}（为记一条沟通建的，不算在推、不计入个数和统计）` } : {}),
            // 历史成交・无合同（E-672 第四节）：个数照算，金额不进合计；AI 汇总订单金额时要扣掉，别把它说成「金额 0 的订单」
            ...(是无合同单(p, 开) ? { 数据来源: `${来源字(p.source)}（已成交但没有合同的老单：算订单个数，金额不计入合计）` } : {}),
          })), ...只名的.map((p) => ({ id: p.id, 名称: 公海名打码(p.name, true), 说明: 别线项目说明 }))],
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
    async run(args, ctx) {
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
      // 别线公海客户的合同不列：金额、签约日、负责人都能反推（T-1153）
      const 非别 = await 非别线公海客户条件(ctx.userId);
      if (非别) Object.assign(where, { AND: [{ customer: { is: 非别 } }] });
      const [total, 合计, rows] = await Promise.all([
        prisma.contract.count({ where }),
        prisma.contract.findMany({ where, select: { amount: true, ...带币种.签约 } }),
        prisma.contract.findMany({
          where,
          orderBy: { signedAt: "desc" },
          take: 30,
          select: {
            id: true, amount: true, signedAt: true, remark: true, ...带币种.签约,
            customer: { select: { ...显名列, pool: { select: { customerId: true } }, salesOwner: { select: { id: true, name: true, email: true } }, channelOwner: { select: { id: true, name: true, email: true } }, channel: { select: { name: true } }, touchpoint: true } },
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
            客户: 公海名打码(客户显名(c.customer), !!c.customer.pool),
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
    get description() { return list_users说明(有规矩("麦麦")); },
    args: '{"keyword": "姓名里的关键词，可空（给了就连离职的人一起查）", "includeInactive": true|false 可空，默认不列停用的}',
    async run(args, ctx) {
      const kw = str(args.keyword, 20);
      const rows = await prisma.user.findMany({
        where: { email: { not: 无负责人占位邮箱 }, ...非历史创建人账号, ...(await 教练用户where(ctx.userId)), ...(kw ? { name: { contains: kw } } : {}), ...(args.includeInactive === true || kw ? {} : { active: true }) },
        orderBy: { createdAt: "asc" },
        take: 50,
        select: {
          id: true, name: true, title: true, role: true, active: true,
          _count: { select: { salesCustomers: true, channels: true } },
        },
      });
      // 看得全（不受限定）的人，0 就是真 0；受限的人 0 只代表「你看不到」，不给 0，模型就说不出「名下没有客户」
      const 看得全 = (await 限定的我(defaultClient)) === null;
      const 权限org = await 权限组织(); // 不是企业版 = null
      return 记不打({ // 同事名单，姓名不打（T-1099）
        summary: (rows.length ? `${rows.length} 人：${rows.slice(0, 6).map((u) => u.name).join("、")}${rows.length > 6 ? "…" : ""}${离职摘要话(rows)}` : "没有匹配的成员") + (名册范围话(权限org, ctx.userId) ? `（${名册范围话(权限org, ctx.userId)}）` : ""),
        data: rows.map((u) => ({
          id: u.id,
          姓名: u.name,
          岗位: u.title,
          // 企业版不给账号权限档（管理员 / 主管 / 销售不是业务角色，T-0617）：给业务角色中文名；别的版本照旧
          ...(权限org ? { 业务角色: 业务角色名们(权限org, u.id) } : { 角色: u.role === "ADMIN" ? "管理员" : u.role === "MANAGER" ? "主管" : "销售" }),
          ...(看得全 || u._count.salesCustomers > 0
            ? { 你看得到的负责客户数: u._count.salesCustomers }
            : { 你看得到的负责客户数: null, 客户数说明: "这位同事的客户不在你能看的范围，不代表没有" }),
          负责渠道: u._count.channels,
          状态: 成员状态字(u.active),
        })),
      });
    },
  },
  {
    name: "search_followups",
    get description() { return `在**所有**跟进记录里按关键词跨人搜（「谁提过预算」「哪几个人说过要对比方案」），自动连同义词一起搜（${找话按企业() ? "账期＝付款方式＝定金＝信用证" : "预算＝费用＝学费＝价格"}），不用换词重试。读某一位客户的完整跟进用 get_customer。公海客户身上的不搜；每条带客户「归属」（我负责的 / 同事或下属负责的），回答按归属分开说。`; },
    args: '{"keyword": "内容里的关键词", "days": 最近多少天，可空, "mine": true|false 可空}',
    async run(args, ctx) {
      const q = str(args.keyword, 30);
      if (!q) return { summary: "没给关键词", data: { error: "keyword 必填" } };
      const days = typeof args.days === "number" && args.days > 0 ? Math.min(args.days, 365) : null;
      // 同义词一起搜：库里写「费用」而人问「预算」时，不搜就回 0 条，还要人换个词再问（见 synonyms.ts）
      const 企 = 找话按企业(), 词们 = 扩同义词(q, 企);
      const 底: Prisma.FollowUpWhereInput = {
        // 公海客户身上的沟通不跨人搜出来（P-看-03：公海只在公海页签；要看去公海页点那一位）
        ...(企 ? { customer: { pool: { is: null } } } : {}),
        // 「最近 N 天」从 N 天前的零点起算，和 my_recap、query_records 一个口径（排查 C7）
        ...(days ? { occurredAt: { gte: dayjs().subtract(days, "day").startOf("day").toDate() } } : {}),
        ...(args.mine === true ? { ownerId: ctx.userId } : {}),
      };
      // 企业版：挂在我看不到的项目上的沟通不搜出来、也不进总数（P-看-12，同 get_customer）。非企业版 null 照旧
      const 可见跟进 = await 跨客户跟进可见条件(await 读我(ctx.userId)), 口 = await 开AI口(ctx.userId);
      const 提到 = await 词条件(词们, 企, (或, take, skip) => prisma.followUp.findMany({ where: 口.沟通({ AND: [底, 或.length ? { OR: 或 } : { id: { in: [] } }] }, 可见跟进), orderBy: [{ occurredAt: "desc" }, { id: "desc" }], take, skip, select: { id: true, title: true, content: true } }));
      const 任一 = 提到.任一, where: Prisma.FollowUpWhereInput = { ...底, ...(任一.length ? { OR: 任一 } : { id: { in: [] } }) };
      const 搜 = 口.沟通(where, 可见跟进), 打码外 = await 打码处搜不出(ctx.userId, 词们, 搜), 可搜 = { AND: [搜, 打码外.总] }; // 挂在别线公海项目上的只搜自己写的（T-0803）
      // 数据核算起始时间（E-1372）：总数按客户建档日截；列出来的行不截，另说明；不设 = 逐字不变
      const [搜起算, 沟通起算搜] = [await 统计起算客户条件(), await 统计起算沟通条件()];
      const [total, rows] = await Promise.all([
        prisma.followUp.count({ where: 搜起算 ? { AND: [可搜, ...(沟通起算搜 ? [沟通起算搜] : [])] } : 可搜 }),
        原词先列(词们, 提到.原词, 15, (另加, n) => prisma.followUp.findMany({
          where: { AND: [可搜, ...另加, ...(另加.length ? [打码外.原词] : [])] }, orderBy: { occurredAt: "desc" }, take: n,
          select: { id: true, ownerId: true, customerId: true, content: true, type: true, occurredAt: true, customer: { select: { ...显名列, salesOwnerId: true } }, owner: { select: { name: true } } },
        })),
      ]);
      // 说清到底搜了哪些词：答案里出现「费用」而用户问的是「预算」时，人要能看懂为什么
      const 给看 = await 别线沟通给看(await 读我(ctx.userId), rows);
      const 搜了 = 词们.length > 1 ? `「${词们.slice(0, 4).join("」「")}」` : `「${q}」`;
      return {
        summary: `${total} 条提到${搜了}${total > rows.length ? `（列出 ${rows.length} 条，带「${q}」的排在前面）` : ""}${搜起算 ? `${起算说明话(await 读统计起算日())}（列出的行含起算日以前建档的）` : ""}${提到.说明 ? `；${提到.说明}` : ""}`,
        data: {
          ...(提到.说明 ? { 缩写说明: 提到.说明 } : {}),
          ...(搜起算 ? { 起算说明: "总数只算建档在起算日及以后的客户的沟通；列出的记录没按起算日截，含起算日以前建档的" } : {}),
          搜的词: 词们, ...(口.收着 ? { 别线说明: "同事记在别业务线公海项目上的跟进没搜，内容不显示；搜不到不等于没跟进过" } : {}),
          总数: total,
          记录: rows.map((f) => 记写的人(f.ownerId, {
            customerId: f.customer.id,
            客户: 客户显名(f.customer),
            归属: 客户归属(ctx.userId, f.customer),
            时间: dayjs(f.occurredAt).format("YYYY-MM-DD"),
            类型: FOLLOW_TYPE_MAP[f.type]?.label ?? f.type,
            跟进人: f.owner?.name ?? null,
            // 截断：搜索给的是线索，要读全文再去 get_customer
            内容: 收起话(给看.get(f.id)) ?? 公海文字打码(f.content, !!给看.get(f.id)?.打码).slice(0, 200),
          })),
        },
      };
    },
  },
  proposeTool("propose_status_change", "建议改一位客户的状态。", '{"id": "客户 id", "to": "新状态", "reason": "一句话：为什么"}', "set_status"),
  proposeTool("propose_followup", "建议记一条跟进记录（比如人刚跟你口述了一次沟通）。只记已经发生的；还没做的事（待办、提醒）用 propose_plan。", '{"id": "客户 id", "type": "电话沟通/线上会议/上门拜访/邮件沟通/短信沟通/WhatsApp/微信沟通/其他记录", "title": "可选，一句话标题", "content": "这次聊了什么：写成完整一句，照原话带上怎么联系的、对方说了什么", "occurredAt": "可选，这次沟通已经发生的时间，YYYY-MM-DD HH:mm，不给就算刚刚；不是下次约的时间", "reason": "一句话：为什么"}', "add_followup"),
  proposeTool("propose_plan", "建议排一次下次跟进计划；人让你记待办、提醒也用它，没说日子 plannedAt 就留空，人在卡上选。", '{"id": "客户 id", "subject": "下次谈什么", "plannedAt": "YYYY-MM-DD HH:mm", "method": "电话沟通/线上会议/上门拜访/邮件沟通/微信沟通", "改下一步": "可选 true/false，见参数说明", "reason": "一句话：为什么", "日期依据": "员工原话里说这次计划时间的那几个字，照抄；没说就不填"}', "add_plan"),
  proposeTool(
    "propose_lead",
    "建议新建一条线索。只知道名字也要提，留空的字段人会在卡片上补。卡上有「分配方式」一格（指定分配 / 自动分配 / 暂不分配等，市场成员默认自动分配），还有负责人、分配方向、指定分配时间、指定回复时间：人说要自动分配、分给谁、定时分，告诉他在卡上选好再确认，不要说卡上没有对应的填写位置。",
    '{"name": "线索名称/姓名，不知道就空着；不要填号码", "contact": "联系人，可空；不要填号码", "numbers": [{"type": "手机/座机/微信/邮箱/WhatsApp/阿里国际站ID/传真/Telegram", "value": "号码"}], "source": "来源 / 渠道，人说了就原样给，可空", "status": "状态，可空", "remark": "备注，可空；需求、预算写这里；国家城市地址、职位、下一步、分给谁别写进来", "assignTo": "分给谁：人说了交给哪位同事就原样给姓名，可空", "country": "国家/地区，可空；给了城市就给上（国内给「中国」）", "province": "省/州，可空", "city": "城市，可空", "district": "区/县，可空", "address": "详细地址，可空", "position": "联系人职位，可空", "指定回复开始": "客户要求联系的开始时间 YYYY-MM-DD HH:mm，可空", "指定回复结束": "截止时间 YYYY-MM-DD HH:mm，可空", "nextAt": "下一步时间 YYYY-MM-DD 或 YYYY-MM-DD HH:mm，可空；人没说钟点就只给日期，不要编钟点", "nextStep": "下一步计划，可空", "bizLine": "内贸/外贸/暂不分配，有把握才给", "regionTo": ["客户/联系人/项目：国家城市是谁的，说不清就不给（卡上默认勾客户所在区域，人可改）"], "日期依据": "员工原话里说下一步时间的那几个字，照抄；没说就不填", "reason": "一句话：为什么"}',
    "add_lead",
    { needsCustomer: false },
  ),
  proposeTool(
    "propose_customer_update",
    "建议修改一位客户档案里的字段。负责人 / 渠道 / 推荐人给**名字**（salesOwnerName / channelName / referrerName），不要给 id，重名时会拒绝。",
    '{"id": "客户 id", "changes": {"要改的字段名": "改成什么；备注 remark 只给要加的那句，服务端接在旧备注后面，人明说改成 / 清空才给整段"}, "reason": "一句话：为什么"}',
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
    get description() { return query_records说明(false); }, // 用到时才读开关：加载时读，会赶在开关就绪前（循环引用）
    args: query_records参数(false),
    async run(args, ctx) {
      /*
        校验失败**不抛异常**，而是当成一次正常的工具结果返回错误说明：抛出去的话 run.ts 只会记一句「工具出错」，
        模型看不到哪儿错了；而这些错误信息全是「没有『意向高』这个取值，只能是：…」这种照着改一次就对的话。
      */
      await 包口.刷新费用镜像(); // 其他费用迁成自定义字段后，项目表不再给这一列（与页面同数；同步的字段表读镜像，T-0499）
      let 规格;
      try {
        规格 = 校验规格(args, ctx.b, { 只用项目: 只用项目(ctx.b) });
      } catch (e) {
        // 错误原话就是改法（哪个字段 / 取值不对、能填什么）；再给一句怎么用它，模型照着改一次就对（批次 20b）
        return {
          summary: "查询写得不对",
          data: { error: e instanceof Error ? e.message : "查询规格不合法", 怎么改: "照 error 里列的可用项只改错的那一处，再调一次 query_records；别换个写法重新猜，也别据此回答「查不到」" + (String((args as { 表?: unknown }).表).includes("回款") ? 按项目名查回款写法 : "") },
        };
      }
      const 教练 = await 教练查询收窄(ctx.userId, 规格, args.含停用 === true); let 原规格 = 规格; 规格 = await 去项目二字(教练.规格, ctx.userId); const 是企业版 = 有规矩("麦麦"), 认 = ctx.收回款 || !是企业版 ? undefined : await 换着认(规格, ctx.userId, ctx.b); if (认) [规格, 原规格] = [认.换(规格), 认.换(原规格)]; // 程序直答自己两样都试，不换； 部门含下级、业务角色整词匹配对所有角色；设了名单的销售教练另外限名单（T-0528 / T-0530，coach-people.ts）
      // 电话藏着的人不能按号码筛、排、分组（Y27）：号码打了码，按「电话包含 1234」一筛还是能试出是谁
      if (用到电话(规格, ctx.b) && (await 号码藏着(ctx.userId)))
        return { summary: "电话对你不可见", data: { error: "你的字段权限里电话、微信是隐藏的，不能按电话、微信筛选、排序或分组。换别的字段查。" } };

      // 痛点标注、合同状态按字段权限可能是「藏」：结果里不给，也不能拿来筛、排、分组（同电话）
      const 藏列 = new Set<string>(); if (规格.表 === "跟进记录" && 规格.分组 && ["title", "content"].includes(认字段("跟进记录", 规格.分组, ctx.b).列) && (await 要判回避(await 读我(ctx.userId)))) return { summary: "沟通的标题、内容不能用来分组", data: { error: "沟通的标题、内容不能用来分组。换类型、状态、沟通方式、记录人分组，或直接列出明细。" } }; // 分组的键就是原文，会带出回避期内收起的（T-0804）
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

      // 条件里写的是人名 / 部门名，库里存的是 id：先查一次库对上。重名的都算；先精确后模糊（「小王」对不上全名时按包含找），都对不上就照实说，不瞎猜
      const 名字 = 用到的名字(规格, ctx.b);
      const 映射: 名映射 = { ...(各关联(规格).length ? await 认人条件({ id: ctx.userId }) : {}), 人: new Map(), 部门: new Map(), 创建人: new Map(), 开票清零: JSON.stringify(规格).includes("已开票金额") ? await 包口.红冲清零号们(defaultClient) : [] };
      const 人名 = 用到的人名分用(规格, ctx.b); // 是企业版 上面读过：版本本次查询只读一次，下面回款合计也用它
      // 「节点」比后售培育 / 潜客培育时先取好后售条件（query.ts 名映射.后售）
      if (是企业版 && 用到后售培育(规格, ctx.b)) 映射.后售 = await 后售条件();
      if (有规矩("麦麦")) {
        // 联系人电话 / 微信 / 邮箱「包含」：公海客户名下的只认整号 / 整串，先 raw SQL 取好 id（query.ts 名映射.联系人整号）
        const 整号 = 用到的联系人整号(规格, ctx.b);
        if (整号.length) {
          映射.联系人整号 = new Map();
          映射.市管仅 = [...((await 现在的限定(defaultClient)).市管建仅 ?? [])]; // 市管建仅 客户算「公海」，「包含」不中、只认整号（T-0527 R5）
          for (const x of 整号) {
            // 电话「包含」再比联系人号码子表（手机 / WhatsApp / 座机，P2-L1f）、微信「包含」再比子表微信（F-058 余项）：名下片段、公海整号，同全局搜索；电话藏着的人上面已拦下，到不了这里
            映射.联系人整号.set(联系人整号键(x.列, x.值), await 联系人包含并入ids(x.列, x.值));
          }
        }
        const 公海名 = 用到的公海名字(规格, ctx.b);
        if (公海名.length) {
          映射.公海名字 = new Map();
          for (const x of 公海名) 映射.公海名字.set(公海名字键(x.表, x.列, x.值), await 公海名字例外(x.表, x.列, x.值));
        }
      }
      // 人名换 id：先全名相同、再按包含。负责人等字段排掉历史创建人账号（同名在职同事不被它抢走）；创建人字段不排（要能对上历史创建人，E-1194）
      for (const [名们, 目标, 排历史] of [[人名.普通, 映射.人, true], [人名.创建人, 映射.创建人!, false]] as const) {
        const 排 = 排历史 ? 非历史创建人账号 : {};
        for (const n of 名们) {
          const 人员表 = 规格.表 === "同事" || 规格.表 === "组织成员"; const 限 = 教练.可见 && 人员表 ? { AND: [人员收窄where("同事", 教练.可见)!] } : {}; // 范围只管成员名册（同事 / 组织成员表）；业务表人名换 id 不分范围。收窄中的人只在能看的同事里找（范围外的人不能靠「找得到 / 找不到」试出来）
          let 们 = await prisma.user.findMany({ where: { name: n, ...排, ...限 }, select: { id: true } });
          if (!们.length) 们 = await prisma.user.findMany({ where: { name: { contains: n }, ...排, ...限 }, select: { id: true } });
          if (!们.length) return 查无此同事(n, !!教练.可见 && 人员表);
          目标.set(n, 们.map((u) => u.id));
        }
      }
      for (const n of 名字.部门) {
        let 们 = await prisma.entDept.findMany({ where: { name: n }, select: { id: true } });
        if (!们.length) 们 = await prisma.entDept.findMany({ where: { name: { contains: n } }, select: { id: true } });
        if (!们.length) return { summary: `没有叫${n}的部门`, data: { error: `没有叫「${n}」的部门。先查「部门」表看全名。` } };
        映射.部门.set(n, await 部门含下级们(规格.表 === "组织成员", 们.map((d) => d.id)));
      }

      const 口 = await 开AI口(ctx.userId), 页 = await 按本页范围(ctx, args, { 规格, b: ctx.b }), 页面条件 = 页?.客户, 跟口 = 查表口径(ctx, 规格, (f) => 认字段("跟进记录", f, ctx.b)), 客收 = 页 ? undefined : 查客户表口径(ctx, 规格.表, 规格.表 === "客户" && 规格.条件.some((c) => 认字段("客户", c.字段, ctx.b).列 === "salesOwnerId" && !(["等于", "属于"].includes(c.运算) && [c.值].flat().every((v) => v === ctx.userName)))); // 别线公海项目的统一出口（T-0803）；页面上的筛选
      const 话 = `${页?.话 ?? ""}${说人话(原规格, ctx.b)}${跟口.话}${客收 ? "（只算我负责的，不含公海）" : 规格.表 === "客户" && 有规矩("麦麦") && !页 && (规格.只计数 || 规格.分组) ? "（不含公海）" : ""}${合同金额说明(规格, ctx.b)}${已开票金额说明(规格, ctx.b)}`;
      const 入库 = 进库规格(规格, ctx.b); const compiled = 编译(await 状态条件换值(入库), ctx.b, 映射), 账 = 包口.平台单账(入库, ctx.b), 底where = 账 ? 编译(await 状态条件换值(账.底), ctx.b, 映射).where : compiled.where; // 平台单开票、到账记在批次上（T-1056）；按合同合计查时金额条件不进库
      const { orderBy, take } = compiled;
      let where = 教练.叠.length || 客收 ? { AND: [底where, ...教练.叠, ...(客收 ? [客收] : [])] } : 底where;
      if (页) {
        if (规格.表 === "客户") where = { AND: [where, 页.客户] };
        else if (规格.表 === "项目") where = { AND: [where, 页.项目] };
        else if (["商机", "签约", "联系人", "跟进记录", "跟进计划", "任务", ...(ctx.页面 === "公海" ? ["公海"] : [])].includes(规格.表)) where = { AND: [where, { customer: { is: 页面条件 } }] };
        else return { summary: "当前范围是客户", data: { error: `当前页面的筛选不能用于${规格.表}，${ctx.页面 === "公海" ? "不带「按本页」再查" : "请移除页面上下文后查询"}。` } };
      }
      // 企业版「客户」表不带页面筛选时不含公海里的（P-看-03，同 search_customers）；公海里的客户查「公海」表
      else if (规格.表 === "客户" && 有规矩("麦麦")) where = { AND: [where, { pool: { is: null } }] };
      // 跟进记录按跟进可见条件收（P-看-12，同 search_followups）：同一客户下同事负责、我看不到的项目上的沟通不给，计数、分组、取行共用这个 where；不是企业版 = null 不变
      if (规格.表 === "跟进记录") {
        const 是原文 = (f?: string) => !!f && ["title", "content"].includes(认字段("跟进记录", f, ctx.b).列), 拒 = await 查表拒原文(ctx.userId, 规格.条件.some((c) => c.运算 === "不等于" && 是原文(c.字段)) || 是原文(规格.排序?.字段) || 是原文(规格.分组)); if (拒) return { summary: "换个条件", data: { error: 拒 } };
        const 可见跟进 = await 跨客户跟进可见条件(await 读我(ctx.userId));
        where = 口.沟通({ AND: [where, 跟口.条件] }, 可见跟进); where = { AND: [where, ...(await 查表打码处搜不出(ctx.userId, 规格.条件.map((c) => ({ 列: 认字段("跟进记录", c.字段, ctx.b).列, 值: c.值 })), where))] }; // 挂在别线公海项目上的只留自己写的；拿项目的阶段、金额来筛时自己写的也不列（T-0803）
      } const 备条 = (表: typeof 规格.表, c: { 字段: string; 运算: string; 值?: unknown }) => ({ 表, 列: 认字段(表, c.字段, ctx.b).列, 运算: c.运算, 值: c.值 }); const 备堵 = await 查表备注堵(ctx.userId, 规格.表, 规格.条件.map((c) => 备条(规格.表, c)), [规格.关联, ...(规格.另关联 ?? [])].flatMap((关) => (关 ? 关.条件.map((c) => 备条(关联们[关.路径].到, c)) : [])), (规格.表 === "客户" || 规格.表 === "联系人") && [规格.排序?.字段, 规格.分组].some((f) => !!f && 认字段(规格.表, f, ctx.b).列 === "remark")); if (备堵.拒) return { summary: "换个条件", data: { error: 备堵.拒 } }; if (备堵.挡.length) where = { AND: [where, ...备堵.挡] }; // 客户、联系人备注里手写的号（T-1368）：纯教练不能靠筛、排、分组试出来
      // 别线公海项目的卡点、节点记录、线索验证、回款、提成、提成分配、成员不给（T-0803：项目只给名）
      if (关联们[`${规格.表}.项目`]?.列 === "project") where = 口.项目下的(where); else if (规格.表 === "项目") where = 口.项目(where); // 只按名字问时最后另补名字
      // 开关「公海按业务线」开着：别线公海客户名下的联系人 / 跟进 / 计划 / 任务 / 商机 / 签约一并排除，分组、计数、总数、取行共用这个 where（P-公海-21）；关着 = null
      // 公海表（CustomerPool 一行一位公海客户）同样按客户收：别线的不进分组 / 计数 / 取行；线索表只收已转成客户的那些（customerId 空 = 还没建档，照旧）
      const 非别线 = ["联系人", "跟进记录", "跟进计划", "任务", "商机", "签约", "公海", "线索"].includes(规格.表) ? await 非别线公海客户条件(ctx.userId) : null;
      const 回款线 = 规格.表 === "项目回款" ? await 非别线公海客户条件(ctx.userId) : null; if (回款线) where = { AND: [where, { project: { is: 项目客户挡(回款线, ctx.userId) } }] }; let 遮太多: string[] = []; if (非别线) where = { AND: [where, 规格.表 === "线索" ? { OR: [{ customerId: null }, { customer: { is: 非别线 } }] } : { customer: { is: 非别线 } }] }; if (规格.表 === "跟进计划" && [...规格.条件.map((c) => c.字段), 规格.排序?.字段, 规格.分组].some((f) => f && 认字段("跟进计划", f, ctx.b).列 === "subject")) ({ where, 太多: 遮太多 } = await 排掉遮主题的计划(await 读我(ctx.userId), where)); // 按主题分组、筛、排会带出或试出同事的主题（T-0803）；项目不在公海、客户在别线公海的回款，条数、明细都不给（T-1388）
      // 客户表带页面筛选（公海页签会带进公海客户）、项目表：只并进计数 / 分组 / 合计用的 where，取行照旧（别线的只给名 / 项目名 + 客户名）
      const 仅数别线 = (规格.表 === "客户" && !!页面条件) || 规格.表 === "项目" ? await 非别线公海客户条件(ctx.userId) : null;
      // T-0718：项目表同项目页，「按组织看客户」关着时交接走的项目对旧上级不列、不数（总数 / 分组 / 取行 / 没登记另数共用这个 where）；开着 / 没有停用直属下属 = null
      const 交接挡 = 规格.表 === "项目" ? await 离职交接不放行条件({ id: ctx.userId }) : null;
      const 只按名字 = 查项目只按名字(规格, ctx.b, !!页面条件); // 客户在别线公海、项目没进公海的：按条件查时只列自己负责的（行里本来也只给名字）
      const 客户挡 = 规格.表 === "项目" && 仅数别线 && !只按名字 ? 项目客户挡(仅数别线, ctx.userId) : null;
      for (const 挡 of [交接挡, 客户挡]) if (挡) where = { AND: [where, 挡] };
      // 客户、公海两张表的结果里没有别线的：固定带（T-1153）
      const 客户没算 = (规格.表 === "公海" && !!非别线) || (规格.表 === "客户" && !!仅数别线);
      const 名列 = 规格.表 === "客户" ? ["name", "shortName", "customerNo"] : 规格.表 === "项目" ? ["name", "customer"] : [];
      const 表定义 = 查询表(规格.表, ctx.b);
      /*
        E-846 创建人只读视图：只因「自己建的」才看得到的项目（仅创建人ids），钱和合同状态不给——
        项目表这几列置空、不许拿它们筛 / 排 / 分组（用到就把这批项目排除在外）、订单金额合计不算、回款 / 提成表不出这批项目的行。
        口径同 search_projects、项目列表（lib/project/list.ts）。
      */
      const 仅创 = 有规矩("麦麦") && (规格.表 === "项目" || 创建人钱表.has(规格.表) || (规格.关联 && 关联们[规格.关联.路径].到 === "项目"))
        ? await 仅创建人ids({ id: ctx.userId })
        : new Set<string>();
      // 用到钱列就把这批项目排除；主查询和「没登记签订日期」另数共用这一份
      let 钱排除: Record<string, unknown> | null = null;
      if (仅创.size && 规格.表 === "项目") {
        const 用到钱列 = [...规格.条件.map((c) => c.字段), ...(规格.排序 ? [规格.排序.字段] : []), ...(规格.分组 ? [规格.分组] : [])]
          .some((f) => 创建人钱列.has(认字段("项目", f, ctx.b).列));
        if (用到钱列) { 钱排除 = { NOT: 仅创建人条件({ id: ctx.userId }, 仅创) }; where = { AND: [where, 钱排除] }; }
      }
      if (仅创.size && 规格.关联 && 关联们[规格.关联.路径].到 === "项目" && 规格.关联.条件.some((c) => 创建人钱列.has(认字段("项目", c.字段, ctx.b).列)))
        return { summary: "字段对你不可见", data: { error: "只因你是创建人才看得到的项目，钱和合同状态不给，不能按它们筛选。换别的字段查。" } };
      // 回款、线索验证、提成这几张表手动收到「看得到的项目」上，提成再按 能看提成 过；还没固定的另附一段说清卡在哪（T-0756，commission-unfixed.ts）
      let 没算出来: 没算出来说明 | null = null, 本人提成: 本人提成说明 | null = null, 看提成: string[] | null = null; const 漏 = await 漏带名字(规格, ctx, 口, !!页); if (漏) return 漏;
      if (["项目回款", "线索验证", "提成", "提成分配"].includes(规格.表)) {
        const 圈 = await 包口.钱表收到项目(ctx.userId, 规格.表 === "提成" || 规格.表 === "提成分配", 规格.表 === "项目回款", 规格.表 === "提成分配"); if (圈.拒) return { summary: 圈.拒, data: { error: 圈.拒 } };
        没算出来 = await 包口.没算出来的提成(ctx.userId, 圈.看得到提成, compiled.where, !!规格.关联, { AND: [...(仅创.size ? [{ NOT: 仅创建人条件({ id: ctx.userId }, 仅创) }] : []), 口.项目()] });
        if (规格.表 === "提成" || 规格.表 === "提成分配") 看提成 = 圈.看得到提成; if (规格.表 === "提成分配" && 圈.不出的分行) where = { AND: [where, { NOT: { OR: 圈.不出的分行 } }] };
        const 圈到 = 规格.表 === "线索验证" ? await 圈里有验证的(圈.ids, 规格.条件.some((c) => c.运算 !== "为空" && 认字段("线索验证", c.字段, ctx.b).列 === "pending")) : 圈.ids && { projectId: { in: 圈.ids } }; if (圈到) where = { AND: [where, 圈到] }; // 问待谁处理的和页面同一把判断（T-0897）
      }
      // 回款、提成、提成分配：只因创建人看得到的项目不出（不论上面那层有没有收范围）
      if (仅创.size && 创建人钱表.has(规格.表)) where = { AND: [where, { project: { is: { NOT: 仅创建人条件({ id: ctx.userId }, 仅创) } } }] };
      // 白名单已经把表名收死了，这里的动态取用是安全的
      const 原表 = (prisma as unknown as Record<string, {
        count: (a: unknown) => Promise<number>;
        findMany: (a: unknown) => Promise<Record<string, unknown>[]>;
        groupBy: (a: unknown) => Promise<Record<string, unknown>[]>;
      }>)[表定义.模型], 合 = 按合计查(规格, ctx.b) ? 按合计的表(原表, 规格, ctx.b) : null, 表 = 合 ? 合.表 : 遮太多.length ? 排掉这些行(原表, 遮太多) : 原表;

      // 公海表默认不含历史导入默认隐藏的客户（E-679 阶段 4，同公海页）；传 hist=true 才全列。已隐藏几位另说
      let 隐话 = 页?.隐话 ?? "", 公页: Awaited<ReturnType<typeof 公海页位数>> | null = null; const 公海企 = 规格.表 === "公海" && 有规矩("麦麦");
      if (公海企 && ctx.b.projectMode && !页 && !规格.条件.length && !规格.关联 && !规格.分组) 公页 = await 公海页位数(ctx, args.hist === true); if (公海企 && args.hist !== true) { // 没带条件：数用公海页那一份（T-0966）
        const 隐 = await 隐藏历史客户条件();
        if (隐) {
          const 隐藏数 = 公页 ? 公页.隐藏数 : await 表.count({ where: { AND: [where, { customer: { is: 隐 } }] } });
          where = { AND: [where, { customer: { is: { NOT: 隐 } } }] };
          if (隐藏数) 隐话 = `；${不含已隐藏句(隐藏数)}（默认不含，回答里要写明；用户问历史导入或要全部公海时带 hist=true 再查）`;
        }
      }
      // 沟通条数默认只算有效沟通（P-沟通-16）：问「跟进记录有多少 / 按谁分组数」时数有效的，不算有效沟通的另说一个数；列出来看的明细不筛
      const 数有效 = 规格.表 === "跟进记录" && (规格.只计数 || !!规格.分组);
      // 数据核算起始时间（E-1372）：总数 / 分组 / 只计数按建档日截（客户、项目按自己的建档日，客户名下的各表按客户建档日）；列出来的行不截，另说明；不设 = 不加，逐字不变
      const 数起算 = 规格.表 === "项目" ? await 统计起算条件()
        : 规格.表 === "客户" ? await 统计起算客户条件()
        : 规格.表 === "跟进记录" ? await 统计起算沟通条件()
        : ["联系人", "跟进计划", "任务", "商机", "签约"].includes(规格.表) ? await 统计起算客户条件().then((c) => (c ? { customer: { is: c } } : undefined))
        : undefined;
      const 数的where00 = 数有效 ? { AND: [where, 成员表有效沟通] } : where;
      const 数的where0 = 数起算 ? { AND: [数的where00, 数起算] } : 数的where00;
      const 数的where1 = 仅数别线 ? { AND: [数的where0, 规格.表 === "项目" ? { customer: { is: 仅数别线 } } : 仅数别线] } : 数的where0;
      const 平前where = where; // 「按名」找没找到按并平台单条件之前算：只对上平台单的不算没查到
      const 平 = 账 ? await 账.收(数的where1, compiled.where, (w) => 表.count({ where: w }), await 读我(ctx.userId)) : null; if (平) where = { AND: [where, 平.条件] }; const 数的where = 平 ? { AND: [数的where1, 平.条件] } : 数的where1; const 总数 = 公页 ? 公页.客户 : await 表.count({ where: 数的where });
      const 只数 = 规格.只计数 || !!规格.分组; if (看提成) 本人提成 = await 包口.打不开的本人提成(ctx.userId, 看提成, { where: compiled.where, 有关联: 各关联(规格).length > 0 });
      const 只名的 = !只数 && 只按名字 && !教练.叠.length ? await 口.别线项目名({ AND: (compiled.where.AND as Prisma.ProjectWhereInput[]).slice(0, 入库.条件.length) }, 规格.取, 交接挡) : []; // 编译时用户给的条件排在最前（T-0803）
      /*
        只按名字查客户 / 项目没查到（T-1153）：「找到」只按这次回答真正给得出来的算，不然拿别线的名字去计数、排序就试得出有没有。
        项目：就用取行 / 计数那份 where（交接挡、客户挡、以后新加的挡都在里面）；只计数、分组同总数那样去掉别线客户的，也不给名字；
        列明细时另算别线只给名的。起算日不并：起算日以前的项目不是「没有」。客户：全范围（含本线公海），去掉别线公海
      */
      let 按名: 按名 | undefined;
      if (口.收着 && 规格.条件.length && !规格.关联 && !页 && 规格.条件.every((c) => 名列.includes(认字段(规格.表, c.字段, ctx.b).列))) {
        const 有数 = 规格.表 === "客户" ? await prisma.customer.count({ where: { AND: [compiled.where as Prisma.CustomerWhereInput, ...(教练.叠 as Prisma.CustomerWhereInput[]), (await 非别线公海客户条件(ctx.userId))!] } })
          : await prisma.project.count({ where: (只数 && 仅数别线 ? { AND: [平前where, { customer: { is: 仅数别线 } }] } : 平前where) as Prisma.ProjectWhereInput });
        按名 = { 词: 规格.条件.map((c) => [c.值].flat().join(" ")).join(" "), 找到: 有数 + 只名的.length > 0 };
      }
      // 按备注签订日期筛项目：另数按其余条件没登记签订日期的订单（同主查询的页面范围、别线公海）
      const 编其余 = async (r: typeof 规格) => ({ AND: [编译(await 状态条件换值(r), ctx.b, 映射).where, ...(页 ? [页.项目] : []), ...(仅数别线 ? [{ customer: { is: 仅数别线 } }] : []), 口.项目(), ...(钱排除 ? [钱排除] : []), ...(交接挡 ? [交接挡] : []), ...(平 ? [平.条件] : [])] }); const 没登记 = 合 ? await 合.没登记(入库, 编其余, 口.项目() as Record<string, unknown>) : await 数没登记签订日期(规格, 编其余);
      const 无效沟通数 = 数有效 ? await 表.count({ where: { AND: [where, 只算无效, ...(数起算 ? [数起算] : [])] } }) : 0;
      /*
        联系人页还列着「未归属」的人（从客户上移出的，UnassignedContact，0.46.14），这张表里没有他们。
        不加条件数联系人时说一声，不然 AI 报 18、页面写 20，人以为丢了两个（2026-10-01 排查 C4）。
        带了条件就不说：未归属那张表没按同样的条件筛过，硬加进去反而是错的。
      */
      const 未归属 = 规格.表 === "联系人" && 规格.条件.length === 0 && !规格.关联 ? await prisma.unassignedContact.count() : 0;
      // 丢单 / 流失（E-822）：项目表按「结局」、节点记录表按「新结局」分组照旧带；筛结局时只有筛值与 线索流失 / 丢单（含旧名）有交集才带；
      // 只筛结束时间、不带结局条件的不带。答案末尾带「已排除历史导入 N 个项目」（同数据页那一句，N 是写入时固定的一批）
      const 排除话 = 有规矩("麦麦") && 提丢单流失(规格) ? 已排除历史导入字(await 数已排除历史导入()) : null;
      const 补一句 = (教练.范围 ? `；（${教练.范围}）` : "") + (未归属 ? `；另有 ${未归属} 位未归属联系人（从客户上移出的）不在这张表里，联系人页里看得到` : "")
        + (公页?.话 ?? "") + 隐话
        + (排除话 ? `；${排除话}（回答丢单 / 流失时在答案末尾原样带上这一句）` : "")
        + (没算出来 ? `；另有 ${Object.values(没算出来.按原因).reduce((a, n) => a + n, 0)} 个项目的提成还没算出来（不是没有记录）` : "")
        + (本人提成?.项目.length ? `；另有 ${本人提成.项目.length + (本人提成.没列出 ?? 0)} 个现在打不开的项目记着本人已固定的提成（见「本人已固定提成」）` : "")
        + (无效沟通数 ? `；另有 ${无效沟通数} 条不算有效沟通，没数进来` : "")
        + (平?.话 ?? "") + (数起算 ? `${起算说明话(await 读统计起算日())}${规格.分组 || 规格.只计数 ? "" : "（总数按起算日截；下面列出的行含起算日以前建档的）"}` : "");
      const 不计 = new Map<string, string>(); const 额外可见 = {
        ...(是企业版 && 规格.表 === "项目回款" ? await 包口.回款合计(where, ctx.b.currency, 口, 不计, ctx.userId, 规格.条件.some((c) => 认字段("项目回款", c.字段, ctx.b).列 === "paidAt"), !!规格.关联 || !!页 || 规格.条件.some((c) => 认字段("项目回款", c.字段, ctx.b).列 !== "paidAt"), await 问到的项目(规格, ctx.userId, ctx.b, 口, 仅创, 映射), !页, ctx.收回款) : {}), ...认?.说明, ...(规格.表 === "项目回款" && !页 && !各关联(规格).length ? 没按项目筛 : {}), ...没按本页(ctx, 页), ...(公页?.话 ? { 总数说明: `客户 ${总数} 位${公页.话}` } : {}), ...跟口.说明, ...(客收 && !总数 ? { 本人零位: 本人零位话(规格.条件.length > 0 || !!规格.关联, 数起算 ? 起算说明话(await 读统计起算日()) : "") } : !总数 && !页 && 有规矩("麦麦") && !本人提成 && !没算出来 ? 查表零位话(ctx.问题, 规格, 数起算 ? 起算说明话(await 读统计起算日()) : "") : {}), ...(教练.范围 ? { 范围: 教练.范围 } : {}),
        ...(排除话 ? { 已排除历史导入: 排除话 } : {}), ...(合 ? await 合.币种话(数的where) : {}),
        ...(没登记 ?? {}), ...平?.data,
        ...(没算出来 ? { 提成没算出来的项目: 没算出来 } : {}),
        ...(本人提成 ? { 本人已固定提成: 本人提成 } : {}),
        ...(未归属 ? { 未归属联系人: 未归属 } : {}),
        ...(隐话 ? { 已隐藏说明: 隐话.slice(1) } : {}),
        ...(无效沟通数 ? { 无效沟通条数: 无效沟通数 } : {}),
        ...(数起算 ? { 起算说明: "总数 / 分组只算建档在起算日及以后的；列出来的行没按起算日截，含起算日以前建档的" } : {}),
        ...(非别线 || 仅数别线 ? { 另有不回的: "别业务线公海客户名下的记录不在结果里" } : {}),
        ...(客户没算 ? { 别线客户说明: 别线客户不算说明 } : {}), ...(按名?.找到 === false ? { 别线没找到: 别线没找到说明 } : {}), ...(口.收着 && (规格.表 === "项目" || 规格.表 === "跟进记录" || 关联们[`${规格.表}.项目`]) ? { 别线说明: 别线项目不算说明 } : {}),
      };

      /*
        跟进状态、决策状态按设置里改过的显示名说（排查 C7）：存的还是「已试听」，
        设置里改成了「已演示」，别处都显示「已演示」，AI 分组出来却是「已试听」。
      */
      const 状态名 = await 状态现名(规格.表 === "项目");
      const 显示 = (列: string, v: unknown) => 状态名(列, v) ?? (
        (列 === "followStatus" || 列 === "decisionStatus") && typeof v === "string" ? statusLabel(ctx.b, v)
          : 规格.表 === "线索验证" && 列 === "pending" && typeof v === "string" ? 步叫法[v] ?? v // 库里是旧步名（T-0897）
          : 规格.表 === "节点记录" && 列 === "kind" && typeof v === "string" ? 节点记录类型叫法[v] ?? v
          : 规格.表 === "项目成员" && 列 === "inviteStatus" && v === "APPLYING" ? "申请中" // 教练申请入组还没批：不露内部值
          : v);

      if (规格.分组) {
        const 列 = (表定义.字段 as Record<string, { 列: string; 名: string; 型: string }>)[规格.分组];
        const { g, 记 } = await 分组计数(表, 规格.表 === "客户" && 列.列 === "name", 列.列, 表定义.主键 ?? "id", 数的where);
        const 叫 = await 名字表(g, [列], 教练.可见);
        // 范围含公海时，按名字分组的键一律过号码型打码（正常名字原样）。客户表没带页面筛选时已经排除公海，名下的不打；项目表默认含公海项目，号码型键都打。
        const 分组打码 = 有规矩("麦麦") && (列.列 === "name" || 列.列 === "shortName") && (规格.表 === "项目" || (规格.表 === "客户" && !!页面条件));
        const 组打 = (列.列 === "name" || 列.列 === "shortName") && (await 名字打码器(ctx.userId)).要打; // 分组行认不出是哪位客户：名字里的号一律打（T-1099）
        // 1217n：按「人」分组不截前 N（原来只回前 20 位，模型再自己按部门加总就少算）；别的分组仍取前 N，被截断时明说
        const 按人分 = 列.型 === "人";
        const 全行 = g
          .map((r) => {
            const 原 = 叫(列.列, r[列.列]) ?? 显示(列.列, r[列.列]) ?? "(空)";
            const 名值 = 分组打码 && typeof 原 === "string" ? 号码型名打码(原) : 原, 值 = 组打 && typeof 名值 === "string" ? 名字号打码(名值) : 名值;
            return 记({ [列.名]: 值, 条数: (r._count as { _all: number })._all }, r);
          })
          .sort((a, b) => (b.条数 as number) - (a.条数 as number));
        const 行 = 按人分 ? 全行.slice(0, 分组人数上限) : 全行.slice(0, 分组上限);
        const 截掉 = 全行.slice(行.length);
        // 按人分组时顺带按部门汇总（战队 = 部门）；问各部门多少直接用它，不要自己把前几位加起来
        const 部门汇总 = 按人分 ? await 按部门汇总(列.列, g.map((r) => ({ 人: r[列.列] as string | null, 条数: (r._count as { _all: number })._all })), ctx.userId, 教练.可见) : null;
        // 工具结果超 12000 字会被 run.ts 从后面切：截断说明和部门汇总排在分组前面
        return {
          ...(按名 ? { 按名 } : {}),
          summary: `${话} → ${截掉.length ? `前 ${行.length} 组（共 ${全行.length} 组）` : `${行.length} 组`}，共 ${总数} 条${补一句}`,
          data: {
            查询: 话, 总数,
            ...(截掉.length ? { 分组被截断: `只列了条数最多的前 ${行.length} 组，另有 ${截掉.length} 组共 ${截掉.reduce((a, r) => a + (r.条数 as number), 0)} 条没列出；不要把列出的几组当全部去加总` } : {}),
            ...(部门汇总 ? { 按部门汇总: 部门汇总, 部门汇总说明 } : {}),
            ...额外可见,
            分组: 行,
          },
        };
      }

      if (规格.只计数) {
        return { summary: `${话} → ${总数} 条${补一句}`, data: { 查询: 话, 总数, ...额外可见 }, ...(按名 ? { 按名 } : {}) };
      }

      const 选 = Object.fromEntries(
        Object.values(表定义.字段 as Record<string, { 列: string }>).filter((f) => !藏列.has(f.列)).map((f) => [f.列, true]),
      );
      const 日历列 = calendarColumns[规格.表] ?? {};
      const 内部日历列 = Object.values(日历列);
      // 挂在项目下的表顺带给项目名，项目表顺带给客户名（看不到的客户不给名字，同项目详情页 露客户）
      const 挂项目 = 关联们[`${规格.表}.项目` as keyof typeof 关联们]?.列 === "project";
      const 客户子表们 = new Set(["联系人", "跟进记录", "跟进计划", "任务", "商机", "签约"]);
      const 带 = {
        ...(挂项目 ? { project: { select: { name: true, customerId: true } } } : {}),
        ...(规格.表 === "项目" ? { customerId: true, customer: { select: 显名列 } } : {}),
        // 联系人要认所属客户在不在公海（下面电话、微信、邮箱按公海打码）；输出时 customerId 这一列本来就滤掉
        ...(客户子表们.has(规格.表) ? { customerId: true } : {}), ...(规格.表 === "跟进记录" ? { ownerId: true } : {}),
      };
      const 主键 = 表定义.主键 ?? "id";
      // 财务管理开着、查项目表：每行另算订单金额 / 订单币种 / 金额来源（和上面的合计、list_projects 同一取法），要多取订单展示金额用的几列；算完把不在字段表里的几列去掉。关着一字不变
      const 行加订单金额 = 规格.表 === "项目" && 结算开着();
      // 行加订单金额 多取：订单展示金额用的几列 + 结局、历史导入隐藏标记（判「正常单」要用，和合计的 where 同一口径）
      const 行多取列 = 行加订单金额 ? { ...合计金额列of(true), result: true, historyHideAt: true } : {};
      const select = { [主键]: true, ...选, ...带, ...Object.fromEntries(内部日历列.map(k => [k, true])), ...行多取列 };
      const 排序列 = orderBy ? Object.keys(orderBy)[0] : undefined;
      const rows = 排序列 && 日历列[排序列]
        ? await readCalendarSorted(args => 表.findMany(args), where, select, take, 排序列, 日历列[排序列], orderBy![排序列])
        : await 表.findMany({ where, orderBy, take, select });
      if (规格.表 === "提成") await 包口.提成行补齐(rows);
      // T-1086：手写的无效原因另给归好的类别；没归好的写「待归纳」，没有类别行的老数据不加
      if (规格.表 === "线索验证") {
        const 类 = await 有效类别们(prisma, "判无效", rows.map((r) => ({ sourceId: String(r.projectId), 原文: r.invalidReason as string | null })));
        for (const r of rows) { const k = 类.get(String(r.projectId)); if (k !== undefined) r["原因类别"] = k?.名 ?? 待归纳类; }
      }
      // 多合同开着、查项目表：有合同行的项目，行里「合同金额 / 合同币种」换成合同合计的主币种那份，别的币种另写一列（金额第二刀 G；关着不进来、不多一句查询）
      if (规格.表 === "项目" && 多合同开着() && rows.length) {
        const 合同们 = await 合同金额们of(rows.map((r) => ({ id: String(r.id), contractAmount: null, contractCurrency: null, currency: null })));
        for (const r of rows) {
          const c = 合同们.get(String(r.id));
          if (!c || c.来源 !== "合同表") continue;
          if ("contractAmount" in r) r.contractAmount = c.数;
          if ("contractCurrency" in r) r.contractCurrency = c.币种;
          if (别币种们(c).length) r["合同合计其他币种"] = 别币种们(c);
        }
      }
      // 查项目表：「已开票金额」在发票合计生效时换成发票合计（金额第二刀 M）；平台单的开票记在结算批次上，别让 AI 答成「没开票」（T-1056）。关着不查库
      if (规格.表 === "项目") await 包口.换开票字(rows);
      // E-1266：记号名单（公海 / 下级建别人负责）按这批行展开成具体 id，下面订单金额与清钱列共用同一份
      const 遮们 = 仅创.size && 规格.表 === "项目" ? await 展开金额遮(仅创, rows.map((r) => String(r.id))) : 仅创;
      if (行加订单金额) {
        const 多取 = Object.keys(行多取列).filter((k) => !(k in 选));
        for (const r of rows) {
          // 订单金额只给「订单阶段的正常单」：线索 / 商机不写（它们没有订单金额）；异常状态、无合同的老单、历史回填照 list_projects 的说明标注、不写金额、不计入——
          // 这样逐行相加 = 末尾的 订单金额合计（合计那句的 where：订单阶段、不含异常、不含无合同、不含历史分析 / 历史导入隐藏）
          // 只读创建人（仅创）的行也不给订单金额、币种、来源（和金额列一起置空，不是 0）
          const 项 = r as Parameters<typeof 订单展示金额含来源>[0] & { result?: string | null; source?: string | null; historyHideAt?: Date | null };
          if (遮们.has(String(r.id))) { if (项.phase === "订单") r["订单金额"] = 金额看不到标记; } else if (项.phase === "订单") {
            if (项.result === "异常状态") {
              r["金额说明"] = "异常状态：不计业绩、不计提成；汇总订单金额请用「订单金额合计」（已扣掉），不要自己加；改回进程后才算";
            } else if (是历史分析(项) || 项.historyHideAt) {
              r["数据来源"] = `${来源字(项.source)}（历史导入的老数据：不计入个数和统计，金额不计入合计）`;
            } else if (是无合同单(项, true)) {
              r["数据来源"] = `${来源字(项.source)}（已成交但没有合同的老单：算订单个数，金额不计入合计）`;
            } else {
              const 钱 = 订单展示金额含来源(项, true);
              r["订单金额"] = 钱.数; r["订单币种"] = 钱.币种; r["金额来源"] = 钱.来源;
            }
          }
          for (const k of 多取) delete r[k];
        }
      }
      // E-846：只因创建人看得到的项目，钱和合同状态置空
      if (仅创.size && 规格.表 === "项目") { for (const r of rows) if (遮们.has(String(r.id))) for (const 列 of 创建人钱列) if (列 in r) r[列] = 金额看不到标记; }
      // 列名换成中文名再喂回模型：它看到的和过程条上写的是同一套说法
      const 中文 = Object.fromEntries(
        Object.values(表定义.字段 as Record<string, { 列: string; 名: string }>).map((f) => [f.列, f.名]),
      );
      /*
        **电话要打码**（共享工作区）。这个工具一口气开了四张带电话的表
        （客户 / 线索 / 联系人 / 渠道），是这个洞最宽的一处。
        按列名认，不按中文名认——中文名是显示用的，可能重复也可能改。
      */
      const 是电话 = (列: string) => 列 === "phone";
      const 叫 = await 名字表(rows, Object.values(表定义.字段 as Record<string, { 列: string; 型: string }>), 教练.可见);
      const 露 = 规格.表 === "项目"
        ? await (async () => {
            const 看得到 = await 看得到的客户(rows.map((r) => String(r.customerId)));
            return (r: Record<string, unknown>) => 露客户({ id: ctx.userId }, { customerId: String(r.customerId), ownerId: String(r.ownerId), pooledAt: r.pooledAt as Date | null }, 看得到);
          })()
        : () => true;
      // 公海里的客户（E-628 三）：客户表、联系人表里的电话、微信、邮箱在服务端打公海码，领回才看全；用全号筛仍搜得到，只是显示打码
      const 在公海们 = 规格.表 === "客户" || 规格.表 === "项目" || 客户子表们.has(规格.表)
        ? await 在公海的客户们(rows.map((r) => String(规格.表 === "客户" ? r[主键] : r.customerId)))
        : new Set<string>();
      const 行在公海 = (r: Record<string, unknown>) => 在公海们.has(String(规格.表 === "客户" ? r[主键] : r.customerId));
      // 公海客户名下的文本列里写的号码也打公海码；名字整串是号码的走公海名打码，职务不动。按名字分组在上面单独打（范围含公海时）。
      const 字段型 = new Map(Object.values(表定义.字段 as Record<string, { 列: string; 型: string }>).map((f) => [f.列, f.型]));
      const 名字列 = new Set(["name", "shortName", "position"]);
      const 打 = await 名字打码器(ctx.userId), 微 = await 微信脱敏器(ctx.userId);
      const 打文字 = (r: Record<string, unknown>, k: string, x: unknown) =>
        typeof x === "string" && 字段型.get(k) === "文本" && !名字列.has(k) ? ((字: string, cid?: string) => (k === "remark" && (规格.表 === "客户" || 规格.表 === "联系人") ? 备注打码(打, 字, cid!) : 字))(打.名((行在公海(r) || 打码沟通?.get(String(r.id))?.打码) ? 公海文字打码(x, true) : x, 规格.表 === "渠道" ? undefined : String(规格.表 === "客户" ? r[主键] : r.customerId ?? (r.project as { customerId?: string } | undefined)?.customerId ?? r[主键])), String(规格.表 === "客户" ? r[主键] : r.customerId ?? r[主键])) : x; // 自由文字里的号按看的人去掉（T-1099）；渠道备注不带编号，自己的渠道也不放开
      // 开关「公海按业务线」开着：别线公海客户名下的联系人 / 跟进等行整行不回，客户表的行只留名字（P-公海-21）；关着 = 空集
      const 别线们 = 在公海们.size ? await 别线公海只给名(ctx.userId, [...在公海们]) : new Set<string>();
      const 打码沟通 = 规格.表 === "跟进记录" ? await 别线沟通给看(await 读我(ctx.userId), rows.map((r) => ({ id: String(r.id), ownerId: String(r.ownerId), customerId: String(r.customerId) }))) : null; // 别线的打码、回避期内自己写的收起（T-0804）
      const 遮计划 = 规格.表 === "跟进计划" ? await 别线计划们(await 读我(ctx.userId), rows.map((r) => ({ id: String(r.id) }))) : new Set<string>(); // 同事挂在别线公海项目上的计划，主题不给
      const 行别线 = (r: Record<string, unknown>) => 别线们.has(String(规格.表 === "客户" ? r[主键] : r.customerId));
      const 只给名列 = new Set([主键, "name", "shortName", "customerNo"]);
      const 可给行 = 规格.表 === "客户" || 规格.表 === "项目" ? rows : rows.filter((r) => !行别线(r));
      // 项目表里别线公海客户名下的项目：只留项目名和所属客户名（同全局搜索项目组）
      const 项目只给名列 = new Set([主键, "name", "customer"]); const 记行 = <T extends object>(行: T, r: Record<string, unknown>): T => (规格.表 === "跟进记录" ? 记写的人(String(r.ownerId ?? ""), 行) : 行); // 标题按写的人打（T-1209 丙）
      const 结果 = 可给行.map((r) => 记只给名(记客户(记行({ ...(不计.has(String(r.id)) ? { 计入合计: 不计.get(String(r.id)) } : {}), ...(别线们.size && 规格.表 === "客户" && 行别线(r) ? Object.fromEntries(Object.entries(r).filter(([k]) => 只给名列.has(k)).map(([k, v]) => [中文[k] ?? k, (k === "name" || k === "shortName") && typeof v === "string" ? 公海名打码(v, true) : v])) : 
        Object.fromEntries(
          Object.entries(r).filter(([k]) => !内部日历列.includes(k) && k !== "customerId" && !(规格.表 === "项目" && 行别线(r) && !项目只给名列.has(k))).map(([k, v]) => [
            k === "project" ? "所属项目" : k === "customer" ? "所属客户" : 中文[k] ?? k,
            k === "subject" && 遮计划.has(String(r.id)) ? 别线内容不显示 : (k === "title" || k === "content") && 收起话(打码沟通?.get(String(r.id))) ? (k === "title" ? "" : 收起话(打码沟通?.get(String(r.id)))) : k === "project" ? 公海名打码((v as { name: string } | null)?.name ?? null, 行在公海(r))
              : k === "customer" ? (露(r) ? (v ? 公海名打码(客户显名(v as Parameters<typeof 客户显名>[0]), 行在公海(r)) : null) : "（客户对你不可见）")
              : (k === "name" || k === "shortName") && typeof v === "string" ? 公海名打码(v, 行在公海(r))
              : 叫(k, v) ?? (是电话(k) && typeof v === "string" ? 公海脱敏(脱敏客户(ctx, String(规格.表 === "客户" ? r[主键] : r.customerId ?? "")), 行在公海(r))(v) : k === "wechat" && typeof v === "string" && (规格.表 === "客户" || 规格.表 === "联系人") ? ((x: string) => (行在公海(r) ? 公海打码文字(x) : x))(微(String(规格.表 === "客户" ? r[主键] : r.customerId ?? ""))(v)) : (k === "wechat" || k === "email") && typeof v === "string" && 行在公海(r) ? 公海打码文字(v) : 打文字(r, k, 日历列[k] && typeof r[日历列[k]] === "string" ? r[日历列[k]] : v instanceof Date ? dayjs(v).format("YYYY-MM-DD") : 显示(k, v))),
          ]),
        )) }, r), 规格.表 === "客户" ? r[主键] : r.customerId ?? (r.project as { customerId?: string } | undefined)?.customerId), 别线们.size > 0 && 行别线(r)),
      );
      // 项目表（E-789）：订单金额合计由服务端按全量条件算好交给模型（不含异常状态、无合同老单，按币种分开）。
      // 再并一次不进统计，只用于合计（list_projects 的计数 where 同一句）；编译里项目表已经排过，这里再并一次，免得以后有人从编译拿掉、合计又把历史回填算进去。
      const 项目合计 = 规格.表 === "项目"
        ? await (合 ? 合.订单合计 : 订单金额合计)(并条件(仅创.size ? { AND: [数的where as Prisma.ProjectWhereInput, { NOT: 仅创建人条件({ id: ctx.userId }, 仅创) }] } : (数的where as Prisma.ProjectWhereInput), 不进统计), 条件只限异常(规格, ctx.b), 结算开着())
        : null;
      const 回 = 放得下的回答({ 截断另注: 页 || 各关联(规格).length || !关联们[`${规格.表}.项目`] ? {} : 没按项目筛, 话, 总数, 取到: rows.length + 只名的.length, 结果: [...结果, ...只名的.map((p) => ({ id: p.id, [中文.name]: 公海名打码(p.name, true), 说明: 别线项目说明 }))], 补一句, 前置: { ...额外可见, ...(别线们.size ? { 另有不回的: "别业务线公海客户名下的记录不在结果里" } : {}), ...(项目合计 ?? {}), ...(规格.表 === "项目" && 仅创.size ? await 被遮前置(并条件(数的where as Prisma.ProjectWhereInput, 不进统计), 仅创建人条件({ id: ctx.userId }, 仅创), 结算开着()) : {}) } }); // 被遮订单数按全量数、和订单金额合计同口径
      const 自动填 = 规格.表 === "项目" ? await 上级看的自动填(ctx.userId, rows.map((r) => String(r.id))) : []; if (自动填.length) 回.data = { ...(回.data as object), 系统自动填: 自动填 };
      return 按名 ? { ...回, 按名 } : 回;
    },
  },
  proposeTool(
    "propose_channel_update",
    "建议修改一个**渠道**（不是客户）的负责人 / 电话 / 备注，只影响之后由它新增的客户。" +
      "**直接提，不用先调 list_channels 核对渠道名**：名字差一点会自动对上，对不上卡片会说，人能在卡上改。" +
      "改某一位已有客户的渠道负责人用 propose_customer_update 的 channelOwnerName。",
    '{"channelName": "渠道名称", "ownerName": "新的渠道负责人姓名，可空", "phone": "可空", "remark": "可空，只给要加的那句", "reason": "一句话：为什么"}',
    "update_channel",
    { needsCustomer: false },
  ),
  // 项目类建议卡（全页面 AI 写入）：只在企业版只用项目时给模型，见 run.ts 这一家的工具
  ...项目写工具,
  explain_system_usage, ...包口.工具们(),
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
async function 名字表(rows: Record<string, unknown>[], 字段们: { 列: string; 型: string }[], 可见?: readonly string[]): Promise<(列: string, v: unknown) => string | undefined> {
  const 人列 = new Set(字段们.filter((f) => f.型 === "人").map((f) => f.列));
  const 部门列 = new Set(字段们.filter((f) => f.型 === "部门").map((f) => f.列));
  const 收 = (列们: Set<string>) => [...new Set(rows.flatMap((r) => [...列们].map((l) => r[l]).filter((v): v is string => typeof v === "string")))];
  const [人, 部门] = await Promise.all([
    人列.size ? 分段查(收(人列), (段) => prisma.user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } })) : [],
    部门列.size ? 分段查(收(部门列), (段) => prisma.entDept.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } })) : [],
  ]);
  const 人名 = new Map(人.map((u) => [u.id, u.name]));
  const 部门名 = new Map(部门.map((d) => [d.id, d.name]));
  return (列, v) => {
    if (typeof v !== "string") return undefined;
    // system 不是真账号：创建人列是补建的（系统补建），别的人名列是「系统」（超时回收等），共用 人名显示（25E）
    if (人列.has(列)) return 上级名遮(列, 人名显示(v, 人名, { 创建人: 列 === "creatorId", 不在: "（已删除的账号）" }), v, 可见);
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
          ? await prisma.customer.findUnique({ where: { id }, select: { ...现值选取, pool: { select: { customerId: true } } } })
          : null;
        // 只负责项目、看不到客户的人（T-0808）：记沟通卡照出，卡上写自己的项目名，不带客户名
        const 自己的 = !found && id && kind === "add_followup" && ctx.b.projectMode === true ? await 记沟通卡称呼(ctx.userId, id) : null;
        if (!found && !自己的) return { summary: "没有这位", data: { error: "id 不对，先用 search_customers 拿到 id" } };
        // 公海客户改档案 / 改状态先不出卡：现值整份发到浏览器，名字原值会把号码型名字漏出去。确认时 只读客户 也会拦。
        if (found?.pool && (kind === "update_customer" || kind === "set_status")) {
          const 话 = 公海客户先领取说(公海名打码(客户显名(found), true), "改");
          return { summary: 话, data: { error: 话 } };
        }
        // 卡上「给「X」记一条」叫显名（11-19 全称选填：空着兜简称 / 客户编号）。公海里整串是号码的只改这一格展示。
        // 卡和回给模型的话里的名字按看的人打码（T-1099）；提交按客户编号从库里取名
        c = found ? { id: found.id, name: (await 名字打码器(ctx.userId)).名(公海名打码(客户显名(found), !!found.pool), found.id) } : { id, name: (await 名字打码器(ctx.userId)).名(自己的!, id) };
        if (found && (kind === "update_customer" || kind === "set_status")) {
          /*
            现值里的电话**也打码**（2026-10-02 排查 AI A3）。原来说「这是预填值、会原样写回」所以不打码——那句不成立：
            现值只给卡片显示和确认时的比对（apply.ts D4）用，写库用的是 changes；而它整份发到了浏览器，
            共享试用区里打开 devtools 就能看到别的团队客户的完整号码。比对那边按同样的打码比。
            卡上改电话时交回来的若正是打码的样子，saveCustomer 的 认回打码号 认回原号，不会写坏。
          */
          const 表 = await 现值打码(found, ctx.userId);
          现值 = { ...表, phone: 脱敏客户(ctx, found.id)(表.phone) };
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
      if (kind === "add_followup" && 是待办类型(a.type)) return { summary: "待办要排进计划", 待重调: true, data: { error: 待办走计划话 } }; // 记成跟进会写成「已完成」（T-1553）；要在去重前面
      // 同一个对象同一类提议只留一张，模型重复调用不会刷出一摞卡；下次计划另按哪一天分（两件不同日期的事各一张，T-1364），建出卡后再比
      if (kind !== "add_plan" && ctx.proposals.some((p) => p.kind === kind && p.customerId === c.id && (needsCustomer || p.customerName === c.name))) {
        return { summary: "已经提过了", data: { note: "这张建议卡已经给出，不要重复提" } };
      }
      // 记沟通卡：AI 没给类型时按这个人的习惯方式默认（11-18，同记沟通框 lib/follow-habit.ts）；没有记录照旧电话
      if ((kind === "add_followup" && !str(a.type, 20)) || (kind === "add_plan" && ctx.网页 && !str(a.method, 20))) {
        const 习惯 = await 常用沟通方式of(ctx.userId).catch(() => null);
        if (习惯) a = kind === "add_plan" ? { ...a, method: 习惯.method || FOLLOW_TYPE_MAP[习惯.type]?.label } : { ...a, type: 习惯.type, ...(习惯.method ? { method: 习惯.method } : {}) };
      }
      if (kind === "add_followup") a = await 去掉没点名的项目(a, ctx, c.id); const 要改 = a.改下一步 === true || a.改下一步 === "true"; // 改期标记只由服务端拼（T-1373）：模型只说是不是，给对象形式的一律丢掉
      if (kind === "add_plan") a = { ...a, 改下一步: undefined }; const 备 = 理备注(kind, a, 现值, ctx.问题); if ("回" in 备) return 备.回; a = 备.a; // 备注接在旧的后面（T-1497）
      // 市场判定（终止的去向 / 原因）只认人在卡上点的提交（apply.ts），模型这一路不收：不让大模型替人把线索终止
      const r0 = buildProposal(`${kind}-${卡序(ctx.proposals)}-${c.id || 新客户卡尾(c.name)}`, kind, c, { ...a, 市场判定: undefined }, ctx.b);
      if (!r0.ok) return { summary: `建议不合法：${r0.error}`, data: { error: r0.error } };
      // 新线索卡：有国家 / 城市、模型没说填到哪 = 默认勾客户所在区域（外国城市同中国城市，11-18）
      const 过 = 核日子(默认填到客户(r0.proposal), ctx.问题, undefined, a.日期依据), 补钟 = kind === "add_lead" && 只用项目(ctx.b) ? 空过期的下一步(过.卡, a.nextAt) : 过.卡, r = { ...r0, proposal: 注出处(补钟, ctx, a.日期依据) };
      const 改 = kind === "add_plan" ? await 核改期(ctx, 要改, 过.卡, c.id, a.日期依据) : null;
      if (改 && "回" in 改) return 改.回;
      const 过点话 = 补钟 !== 过.卡 ? 默认已过话 : ""; const 卡上 = 改?.plannedAt === undefined ? r.proposal : { ...r.proposal, plannedAt: 改.plannedAt }, 时间注 = 改?.时间注 ?? 过.注; /* 改期沿用原钟点（T-1445） */ ctx.proposals.push({ ...卡上, ...(改?.标 ? { 改下一步: 改.标 } : 标默认钟点(卡上, ctx, a.日期依据)), ...(现值 ? { 现值 } : {}), ...(卡上.kind === "update_customer" && 有规矩("麦麦") && 卡上.changes.some((x) => x.field === "salesOwnerName" && x.value !== 现值?.salesOwnerName) ? { 换人须转让: true } : {}), ...(kind === "add_followup" && ctx.b.projectMode === true ? await 签出卡项目(ctx.userId, c.id) : {}), ...(await 签出卡负责(ctx.userId, [], [c.id])) });
      if (kind === "add_plan" && 并同事计划(ctx.proposals, 原话那天(ctx.问题), ctx.说改期)) return { summary: "已经提过了", data: { note: "这件事的建议卡已经给出，不要重复提" } };
      const miss = [...missingFields(卡上, ctx.b), ...(过点话 ? ["下一步时间"] : [])];
      return {
        summary: `建议：${describeProposal(卡上, ctx.b.customer, undefined, ctx.b)}${miss.length ? `（还差 ${miss.join("、")}）` : ""}`,
        data: { ok: true, missing: miss, note: miss.length || 时间注 ? "建议卡已给出，留空的字段人会在卡片上补。不要再调同一个工具，也不要在回答里让人照格式打字" : "建议卡已给出，等人确认。不要再调同一个工具", ...(过点话 ? { 下一步时间: 过点话 } : {}), ...(渠道提示 ? { 渠道名: 渠道提示 } : {}), ...(时间注 ? { [改?.时间注 ? "卡上时间" : "过期日子"]: 时间注 } : {}) },
      };
    },
  };
}

export const TOOL_MAP = (读数工具套打码(TOOLS), new Map(TOOLS.map((t) => [t.name, t]))); // 读数里的名字打码（T-1099）
