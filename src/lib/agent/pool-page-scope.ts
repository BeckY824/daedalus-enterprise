/**
 * 在公海页问 X³（T-0828）：页面上的池、关键词和别的筛选，工具照着用。
 * 名单不自己拼条件：直接调公海页那个 读公海页（归池、按业务线、历史导入隐藏、原负责人回避都在里面），所以和页面同一份，
 * 页面上看不到的别线公海客户也不会列出来。
 *   - 公海页名单()     没有再加别的条件时（「页面上这些是哪些」）：直接照页面的行回，不管多少条，总数都和页面一样
 *   - 页面范围条件()   还要叠别的条件、数数、查别的表时：取出这些行的 id 当条件；超过 叠加上限 就明说，不拿全库的数冒充
 * 认不出的、这个人用不了的筛选记进 ctx.没算进来的筛选，runAgent 在答案末尾由程序说明（pool-line-note.ts 补筛选句）。
 * 模型明说要看「我负责的 / 团队」（scope=mine / team）时是在问别的范围，不套公海页筛选。
 */
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { dayjs } from "@/lib/utils";
import { 客户筛选条件 } from "@/app/(app)/customers/query";
import { 读公海页筛, 公海页读参 } from "@/app/(app)/pool/filters";
import { 公海筛选说法, 公海页不是筛选, type 公海页面筛选 } from "../ai-page-filters";
import { 读公海页 } from "../enterprise/unified-pool-db";
import { 不含已隐藏句 } from "../enterprise/history-hide-text";
import { 能看公海小标 } from "../enterprise/permissions";
import { 权限组织 } from "../enterprise/org";
import { 生效组织规则 } from "../project/org-rules-store";
import { 并入id们 } from "../pool-name-exception";
import { 问回收吗 } from "./recycle-answer";
import type { ToolContext } from "./tool-context";

/** 能当条件再叠加的最多几条：id 会和可见范围、别的条件拼进同一句 SQL，参数一共不能过 999（sql-chunk.ts） */
export const 叠加上限 = 400;
const 列几行 = 30;

type 页上 = Pick<ToolContext, "userId" | "页面" | "公海筛选" | "没算进来的筛选">;
const 有值 = (v: string | undefined) => !!v && v !== "0";
/** 带着哪些筛选（排序不算） */
const 筛着 = (f: 公海页面筛选 | undefined): string[] => Object.keys(f ?? {}).filter((k) => !公海页不是筛选.has(k) && 有值(f![k]));

/** 地址栏里有、但没起作用的：不认识的参数、值认不出的、这个人用不了的 */
export function 没起作用的筛选(f: 公海页面筛选, 能用: { 小标: boolean; 三态开: boolean }): string[] {
  const 认 = 读公海页筛(f) as Record<string, string>;
  return 筛着(f).filter((k) => !认[k] || (k === "poolTag" && !能用.小标) || (k === "phoneIncomplete" && !能用.三态开)).map((k) => 公海筛选说法[k] ?? k.slice(0, 20));
}

async function 读这一页(ctx: 页上, 几行: number, 连历史 = false) {
  const f = { ...ctx.公海筛选, ...(连历史 ? { hist: "1" } : {}) };
  const [我, org, 规则] = await Promise.all([prisma.user.findUniqueOrThrow({ where: { id: ctx.userId }, select: { id: true, name: true, role: true } }), 权限组织(), 生效组织规则()]);
  const 小标 = 能看公海小标(我, org), 三态开 = 规则.三态.开;
  ctx.没算进来的筛选 = 没起作用的筛选(f, { 小标, 三态开 });
  const { 筛选, 名单 } = 公海页读参(读公海页筛(f), 三态开);
  return 读公海页(我, 筛选, 1, 几行, 名单, { 看小标: 小标 });
}

const 问别的范围 = (args: Record<string, unknown>) => args.mine === true || args.scope === "mine" || args.scope === "team";
/** search_customers 里除了范围以外还给了条件没有；把页面上的关键词又抄一遍不算 */
const 另有条件 = (args: Record<string, unknown>, f: 公海页面筛选): boolean =>
  ["query", "channelName", "ownerName", "followStatus", "decisionStatus", "createdFrom", "createdTo", "expectedSignFrom", "expectedSignTo"].some((k) => {
    const v = typeof args[k] === "string" ? (args[k] as string).trim() : "";
    return !!v && !(k === "query" && v === (f.keyword ?? "").trim());
  }) || 问回收吗(args);

/** 在公海页问「这一页有哪些」：照页面的行回；不是这种问法 = null，走原来的路 */
export async function 公海页名单(args: Record<string, unknown>, ctx: ToolContext): Promise<{ summary: string; data: Record<string, unknown> } | null> {
  if (ctx.页面 !== "公海" || !ctx.公海筛选 || 问别的范围(args) || 另有条件(args, ctx.公海筛选)) return null;
  const d = await 读这一页(ctx, 列几行, args.hist === true);
  const 日 = (v: string | null) => (v ? dayjs(v).format("YYYY-MM-DD") : null);
  const 隐藏 = "隐藏历史数" in d ? 不含已隐藏句(d.隐藏历史数) : "";
  const 没算 = ctx.没算进来的筛选 ?? [];
  const customers = d.行.map((r) => ({
    // 客户不露的（同事的客户、只是项目在公海）不带 id 和名字，和页面一样只看得到项目
    ...(r.客户名 ? { id: r.customerId, name: r.客户名 } : { 客户: "同事的客户，领了才看得到名字" }),
    归属: r.种 === "客户" ? "公海" : "客户归同事，项目在公海",
    公海属性: r.属性, 项目: r.项目名, 当前进程: r.进程, 入池时间: 日(r.入池时间), 入池原因: r.入池原因, 最后跟进: 日(r.最后跟进),
  }));
  const 名们 = d.行.map((r) => r.客户名 ?? r.项目名 ?? "").filter(Boolean);
  return {
    summary: `公海页这一页的范围：${d.总数} 条${d.总数 > customers.length ? `，列出前 ${customers.length}` : ""}${名们.length ? `——${名们.slice(0, 6).join("、")}${名们.length > 6 ? "…" : ""}` : ""}${隐藏 ? `；${隐藏}` : ""}`,
    data: {
      total: d.总数, shown: customers.length, 范围: "用户正在看的公海页（页面上的筛选已经算进来）",
      ...(隐藏 ? { 已隐藏说明: `${隐藏}（历史导入默认隐藏，回答里要写明；用户问历史导入或要全部公海时带 hist=true 再查）` } : {}),
      ...(没算.length ? { 没算进来的筛选: 没算 } : {}),
      customers,
    },
  };
}

export type 页面条件们 = { 客户: Prisma.CustomerWhereInput; 项目: Prisma.ProjectWhereInput; 话: string };
/** 当前页的筛选变成查询条件：客户页走客户列表那份，公海页走 读公海页；没筛 = null。公海页结果太多会抛错（工具照原话回给模型） */
export async function 页面范围条件(ctx: ToolContext, args: Record<string, unknown> = {}): Promise<页面条件们 | null> {
  if (ctx.页面筛选 && Object.keys(ctx.页面筛选).length) {
    const 客户 = await 客户筛选条件(ctx.页面筛选, ctx.userId);
    return { 客户, 项目: { customer: { is: 客户 } }, 话: "当前客户页范围；" };
  }
  if (ctx.页面 !== "公海" || !筛着(ctx.公海筛选).length || 问别的范围(args)) return null;
  const d = await 读这一页(ctx, 叠加上限);
  // 带的筛选一个都没起作用 = 页面也没筛，不套；说明照样由 没算进来的筛选 带出去
  if (筛着(ctx.公海筛选).length === ctx.没算进来的筛选!.length) return null;
  if (d.总数 > 叠加上限) throw new Error(`用户正在看的公海页筛出 ${d.总数} 条，超过 ${叠加上限} 条，没法在上面再加条件或统计。请告诉用户先在页面上筛小一点；不要拿全部公海的数当这一页的。只问这一页有哪些、有几条，可以用不带条件的 search_customers。`);
  const 平 = d.行.flatMap((r) => r.子 ?? [r]);
  const 项目ids = 平.flatMap((r) => (r.种 === "项目" && r.projectId ? [r.projectId] : []));
  const 整位 = [...new Set(平.flatMap((r) => (r.种 === "客户" ? [r.customerId] : [])))];
  const 名单拆的 = 平.flatMap((r) => (r.种 === "客户" && r.id.split(":").length > 2 && r.projectId ? [r.projectId] : [])); // 渠道名单按项目一条一行：只认那几个项目
  return {
    客户: { OR: 并入id们([...new Set(平.map((r) => r.customerId))]) },
    项目: { OR: 名单拆的.length ? 并入id们([...项目ids, ...名单拆的]) : [...并入id们(项目ids), ...并入id们(整位, "customerId")] },
    话: "当前公海页范围；",
  };
}
