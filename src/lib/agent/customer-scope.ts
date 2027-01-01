/**
 * X³ 数客户时算的是谁的（T-0924）：限定层「看得到的客户」含公海和同事负责的，不分开说，模型会把全部说成「您负责的」。
 * 企业版：
 *   - 人问的是自己的（「我现在有多少位客户」）：只数本人负责、不在公海的，和「我的客户」列表、search_customers 默认范围同一个条件；
 *   - 别的问法照旧数看得到的全部。两种都把 我负责的 / 同事负责的 / 公海 各几位交给模型。
 * 按人的原话认，不靠模型；认不准就不收（数全部，但分开列）。
 */
import type { Prisma } from "@/generated/prisma";
import { prisma } from "../prisma";
import { 有规矩 } from "@/lib/house-rules";
import type { QuerySpec, ResultRow } from "../report-query";
import { dateWhere } from "@/lib/agent/report-run";
import { 非别线公海客户条件 } from "@/lib/biz-core/pool-line-view";
import { 隐藏历史客户条件 } from "@/lib/biz-core/history-hide";
import { 不含已隐藏句 } from "../enterprise/history-hide-text";
import { 时间 } from "./follow-mine";
import { 统计起算客户条件 } from "@/lib/biz-core/stats-start";
import type { ToolContext } from "./tool-context";
import { 公海页位数 } from "./pool-page-scope";
import { statusLabel } from "../business-config";
import { 数客户的问法 } from "./empty-answer";
import { DECISION_STATUSES, FOLLOW_STATUSES } from "../constants";

const 不只本人 = /我们|咱们|团队|下属|手下|同事|部门|小组|我这?组|大家|别人|他人|其他人|所有人|全公司|公司|公海|每个|各|谁|看得?[到见]|能看|可见|权限|排名|对比|相比|建的|建档|创建|录的|录入|导入/;
const 我负责 = { 条件: (我: string) => ({ salesOwnerId: 我, pool: { is: null } }) satisfies Prisma.CustomerWhereInput };

const 时段 = `(?:${时间}|\\d{4}年(?:\\d{1,2}月)?|现在|目前|当前|如今|截至|截止)`;
const 归我 = "(?:自己|名下|手上|手里|手头|这边|这里|负责)";
/** 「家」只认「几家 / 多少家」：单收一个「家」，「我家有多少客户」（问的是公司）会当成问自己 */
const 问数 = "(?:新增|一共|总共|合计|全部|所有|几家|多少家|多少|[有共总几位个名的了是])";
/** 「我（名下 / 手上 / 负责的 / 时间词）（有多少位）客户」：中间只收这些字。「帮我」「告诉我」「和我」「你我」里的我不算 */
const 我的客户式 = (叫法: string) => new RegExp(`(?<![帮给替让跟和对向同为教与发回你]|告诉)(?:我(?:自己|本人|个人)?|本人)(?:${时段}|${归我}|${问数}){0,12}(?:${叫法})`);
/** 去掉「我的客户」后整句只能剩这些问法用的字；剩别的字（人名、线、区域、「不是」「除」）一律不收 */
const 问法 = new RegExp(`${时段}|我(?:想要?|要)?(?:查|看|问|知道|了解)|(?:请问?|麻烦|帮忙|[帮给替]我|告诉我|想?知道|[你您])|(?:按照?|根据)(?:跟进状态|决策状态|状态|渠道|月份?)(?:分组|分)?|${问数}|统计|汇总|数量|总数|列出来?|列|看看|[查看数算多少]|一下|下|都|在|里面?|到|吗|呢|吧|啊|呀|[\\s，,。.；;：:！!？?“”"「」]`, "g");

/** 「我（名下 / 负责的 / 现在一共）有多少位客户」；宁可不收、不可误收（同 follow-mine.ts 问的是我的跟进） */
export function 问的是我的客户(问题: string | undefined, 客户叫法 = "客户"): boolean {
  const s = (问题 ?? "").replace(/\s+/g, "").replace(/俺/g, "我").replace(/我滴/g, "我的");
  if (!s || s.length > 80 || 不只本人.test(s)) return false;
  const 式 = 我的客户式([客户叫法, "客户"].filter(Boolean).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"));
  return 式.test(s) && s.replace(式, "，").replace(问法, "") === "";
}

type 本次 = { /** 并进客户的 where；不收 = undefined */ 条件?: Prisma.CustomerWhereInput; 只我?: boolean; 说明: Record<string, unknown>; 话: string };

/** query_metric 数客户（别的指标、非企业版不管）。页面条件 = 人说了按本页：照页面那份数，只分开列 */
export async function 客户数口径(ctx: Pick<ToolContext, "userId" | "问题" | "b">, spec: QuerySpec, 页面条件?: Prisma.CustomerWhereInput): Promise<本次> {
  if (spec.metric !== "customers_count" || !有规矩("麦麦")) return { 说明: {}, 话: "" };
  // 公海那格和公海页、search_customers 同数：别线公海客户不数；历史导入默认隐藏的不数、另说几位（按本页时照页面条件，它自己管隐藏）
  const [起算, 非别线, 隐] = await Promise.all([统计起算客户条件(), 非别线公海客户条件(ctx.userId), 页面条件 ? null : 隐藏历史客户条件()]);
  const 数 = (...x: Prisma.CustomerWhereInput[]) => prisma.customer.count({ where: { AND: [dateWhere("createdAt", spec), ...(页面条件 ? [页面条件] : []), ...(起算 ? [起算] : []), ...x] } });
  const 在公海 = [{ pool: { isNot: null } }, ...(非别线 ? [非别线] : [])];
  const 公页 = /公海/.test(ctx.问题 ?? "") && !页面条件 && !spec.from && !spec.to && ctx.b.projectMode ? await 公海页位数(ctx) : null; // 问的是公海、没带条件：公海那格直接用公海页的数（T-0966）；没问公海的不多读一次公海页
  const [我的, 同事, 公海, 隐藏数] = await Promise.all([
    数(我负责.条件(ctx.userId)),
    数({ pool: { is: null }, salesOwnerId: { not: ctx.userId } }),
    公页 ? 公页.客户 : 数(...在公海, ...(隐 ? [{ NOT: 隐 }] : [])),
    公页 ? 公页.隐藏数 : 隐 ? 数(...在公海, 隐) : 0,
  ]);
  const 只我 = !页面条件 && 问的是我的客户(ctx.问题, ctx.b.customer);
  const 公海注 = [非别线 ? "不含别的业务线在公海的客户" : "", 不含已隐藏句(隐藏数)].filter(Boolean).join("、");
  // 总数和分组也不含默认隐藏的历史导入（M-清理-11「不允许一处含、一处不含」）；问自己的、照页面的不动
  const 总条件 = [...(非别线 ? [非别线] : []), ...(隐 ? [{ NOT: { AND: [{ pool: { isNot: null } }, 隐] } }] : [])]; // 只排还在公海的：已归了人的历史客户照算
  const 总藏 = 只我 ? 0 : 公页 && 起算 && 隐 ? await 数(...在公海, 隐) : 隐藏数; // 总数截起算日，这个数也得截
  const 藏句 = 不含已隐藏句(总藏);
  return {
    // rows 也不数别线公海客户（T-1153）：按状态、负责人分组一数就反推出来了
    ...(只我 ? { 条件: 我负责.条件(ctx.userId), 只我 } : 总条件.length ? { 条件: { AND: [...(页面条件 ? [页面条件] : []), ...总条件] } } : {}),
    说明: {
      按归属: { 我负责的: 我的, "同事或下属负责的（我看得到）": 同事, 公海: 公海 },
      客户口径: (只我
        ? "rows 只算我负责的客户，不含公海和同事负责的，和客户列表里「我的客户」同一个范围。别的归属的数在「按归属」里，提到时要分开说"
        : "rows 是我看得到的全部客户，含同事负责的和公海里的，不能说成「我负责的」或「我的客户」。问自己有多少位时答「按归属」里 我负责的 那个数")
        + (公海注 ? `。「按归属」的公海同公海页（${公海注}）${藏句 ? `；总数只按 rows 说；照写「${藏句}」，这 ${总藏} 位不是别的业务线的，也不要加进总数；提到公海时用「按归属」里的数` : "，几格相加可以和 rows 不等；提到公海时用这个数，并照写不含哪些"}` : "")
        + (公页?.话 ? `。问公海有多少客户时答：客户 ${公页.客户} 位${公页.话}` : "")
        + (公页 && 起算 ? "。公海那格同公海页，不按数据核算起始日截" : ""),
    },
    话: 只我 ? "（只算我负责的，不含公海）" : `（看得到的全部，含同事负责的和公海${藏句 ? `；${藏句}` : ""}${公页 && 起算 ? `；公海按公海页是 ${公页.客户} 位，不按核算起始日截` : ""}）`,
  };
}

/** 问自己、一位都没有：查出来是空的，补一行 0。不补的话模型看到空表会说成「没找到」 */
export const 补零行 = (rows: ResultRow[], 只我: boolean): ResultRow[] => (只我 && !rows.length ? [{ key: "__all__", label: "全部", value: 0 }] : rows);

/** query_records 查「客户」表：问的是自己的，收到本人负责的。点了别人 = 条件里写了别的负责人，照条件查 */
export const 查客户表口径 = (ctx: Pick<ToolContext, "userId" | "问题" | "b">, 表: string, 点了别人: boolean): Prisma.CustomerWhereInput | undefined =>
  有规矩("麦麦") && 表 === "客户" && !点了别人 && 问的是我的客户(ctx.问题, ctx.b.customer) ? 我负责.条件(ctx.userId) : undefined;
/** 问自己查出 0 位时给人看的话（run.ts 空查询照这句答，不说「未找到」）；起算话 = 起算说明话，设了数据核算起始时间时要说明从哪天起算，不然人以为名下真没有 */
export const 本人零位话 = (带条件: boolean, 起算话 = ""): string => `${带条件 ? "您负责的客户里，符合这次条件的有" : "您负责的客户有"} 0 位（不含公海）${起算话}。`;

/** 这几种里的「我」不是在问自己名下：我们、我看得到的、我的团队 / 下属、帮我查、我想知道 */
const 不算说自己 = /我们|我(?:能够?|可以)?看(?:得)?[到见]|我(?:的)?(?:团队|下属)|(?:帮|请|告诉|麻烦)我(?!的)|给我(?=查|看|数|算|统计|汇总|列|说)|我(?:想要?|要)(?:知道|问|看|查|了解)/g;
/** 数客户的问法() 不认、这里也要答总数的两种说法 */
const 另几种数法 = /(?:多少|几)(?:位|个|家|名)?客户在跟进|(?:统计|汇总)(?:一下|下)?客户(?=$|[了呢啊呀吧吗，,。；;！!？?])/;

/** 问总数、句子里没说到自己，名下 0 位但看得到别人名下的（T-1764）：固定话给看得到的数。说到自己的 = null，照 本人零位话 */
export function 看得到零位话(问: string | undefined, 客户叫法: string, 看得到: number, 带条件: boolean, 起算话 = ""): string | null {
  const s = (问 ?? "").replace(/\s+/g, "").replace(/俺/g, "我");
  if (!看得到 || !(数客户的问法(s) || 另几种数法.test(s)) || 问的是我的客户(s, 客户叫法) || /我|名下/.test(s.replace(不算说自己, ""))) return null;
  return `${带条件 ? "符合这次条件的客户里，您看得到的有" : "您看得到的客户有"} ${看得到} 位，其中您负责的 0 位（不含公海）${起算话}。`;
}

/** 跟进状态（决策状态同样）写了个没有的值：说写错了，不照着查出「0 位」（T-1236）。query_records 那边由 query.ts 的取值表挡 */
export function 跟进状态写错(写的: string, 值: string, b: Parameters<typeof statusLabel>[0], 类: "跟进状态" | "决策状态" = "跟进状态") {
  const 可选: readonly string[] = 类 === "跟进状态" ? FOLLOW_STATUSES : DECISION_STATUSES;
  if (!值 || 可选.includes(值)) return null;
  return { summary: `${类}写错了`, data: { error: `${类}没有「${写的}」这个取值，这次没有查。只能是：${可选.map((v) => statusLabel(b, v)).join(" / ")}。用正确的值再查；认不准就告诉用户这个状态写错了，不要说查到 0 位` } };
}

const 开头 = String.raw`^(?:(?:请问|请|麻烦|帮我|给我|列一下|列出|列下|看一下|看看|看下|查一下|查下|查查)[，,\s]*)*`;
const 状态段 = String.raw`跟进状态(?:是|为)\s*[「“"']?([^「」“”"'，,。；;？?！!、\s]{2,8}?)[」”"']?`;
const 问名单 = "(?:(?:都)?(?:有哪些|有哪几位|有几位|有几个|有多少(?:位|个)?|是哪些|是谁|有谁)(?:呢|啊|呀)?)";
const 句末 = String.raw`[？?。！!\s]*$`;
const 客 = "(?:我(?:的|名下的?)?)?(?:客户|学员)";
/** 整句只是按跟进状态问名单这一类才认（几种语序）；带别的条件、两件事的不接 */
const 状态问们 = [
  `(?:我(?:的|名下的?)?)?${状态段}的(?:客户|学员)${问名单}?`,
  `(?:有哪些|有哪几位|哪些|哪几位)${客}的?${状态段}的?(?:呢|啊|呀)?`,
  `${客}(?:里|中|当中)[，,]?${状态段}的${问名单}`,
].map((句) => new RegExp(`${开头}${句}${句末}`));
/** 不是在报一个状态字：问空值、否定、几个状态一起问 */
const 不是状态字 = /空|什么|哪|啥|不|非|否|没|或|和|跟(?!进)|与|及|还/;
/** 只差一个字：错一个、漏一个、多一个 */
function 差一个字(a: string, b: string) {
  if (a === b || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i += 1;
  return a.slice(i + (a.length >= b.length ? 1 : 0)) === b.slice(i + (b.length >= a.length ? 1 : 0));
}

/** 报的这个状态字现有叫法里没有：给出叫法和差一个字的几个；不像状态字、里面带着现有状态名（多半后面还粘着条件）= null */
function 写错的状态字(字: string | undefined, b: Parameters<typeof statusLabel>[0]) {
  const 写的 = 字?.replace(/状态$/, "");
  if (!写的 || 不是状态字.test(写的) || /^(?:正)?在/.test(写的)) return null; // 「正在跟进」是口语，不是写错字
  const 叫法: string[] = FOLLOW_STATUSES.map((v) => statusLabel(b, v));
  if ([...FOLLOW_STATUSES, ...叫法].some((v) => 写的.includes(v) || v === `${写的}状态`)) return null;
  return { 写的, 叫法, 近: 叫法.filter((v) => 差一个字(写的, v)) };
}

/** 话里任意位置的「跟进状态是Y」 */
const 原话状态 = new RegExp(`${状态段}(?=的|客户|学员|[，,。；;？?！!、\\s]|$)`);
/** 原话状态写错一个字、模型改成对的值去查（T-1416）：查照查，回给模型的结果里写明，要它答的时候说出来 */
export function 原话状态注(问: string | undefined, 参数: unknown, b: Parameters<typeof statusLabel>[0]): string | null {
  const 认 = 写错的状态字(原话状态.exec(问 ?? "")?.[1], b);
  if (!认) return null;
  const 传 = JSON.stringify(参数 ?? {});
  const 改成 = 认.近.find((v) => 传.includes(v) || 传.includes(FOLLOW_STATUSES[认.叫法.indexOf(v)]));
  return 改成 ? `原话写的是「${认.写的}」，没有这个状态，这里按「${改成}」查的。回答里要把这一点说出来` : null;
}

/**
 * 问话里跟进状态写错了字：程序直接说没有这个状态，不查（T-1371）。
 * 工具那层的 跟进状态写错() 只看模型传的参数，模型换个参数或自己改成别的值，就答成「0 位」
 */
export function 状态写错直答(问: string, b: Parameters<typeof statusLabel>[0]): string | null {
  const 序 = 状态问们.findIndex((式) => 式.test(问.trim()));
  const 认 = 写错的状态字(状态问们[序]?.exec(问.trim())?.[1], b);
  // 第一种语序之后的两种更口语，状态后面容易粘着条件（「昨天改的」）：只有差一个字才直说，其余交给模型
  if (!认 || (序 > 0 && !认.近.length)) return null;
  const { 写的, 叫法, 近 } = 认;
  return `没有「${写的}」这个跟进状态，这次没查。${近.length ? `是不是${近.map((v) => `「${v}」`).join("或")}？` : ""}\n\n跟进状态只有这几个：${叫法.join("、")}。`;
}
