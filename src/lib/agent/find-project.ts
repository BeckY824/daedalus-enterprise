/**
 * 按名字找时把看得到的项目名也比一遍（T-1227 续）：find_person、search_customers / get_customer 搜空共用。
 * 可见范围、别线公海只给名、公海打码、交接走的不列、客户名露不露、历史分析标注，都是 list_projects 那一套；不带任何金额。
 * 在原来几张表找完之后另加，不参与「原样没找到就模糊找」的判断，原来对得上的结果不变。
 */
import { prisma } from "@/lib/prisma";
import { 开AI口 } from "@/lib/enterprise/pool-line-gate";
import { 离职交接不放行条件 } from "@/lib/enterprise/offboard-hidden";
import { 别线项目说明 } from "@/lib/enterprise/pool-line-ai";
import { 公海名打码 } from "@/lib/biz-core/phone-mask";
import { 记客户 } from "@/lib/biz-core/name-mask";
import { 比项目名 } from "./same-name-read";
import { 客户显名, 显名列 } from "@/lib/biz-core/customer-title";
import { 看得到的客户 } from "@/lib/biz-core/visible-customers";
import { 露客户 } from "@/lib/project-core/db";
import { 是历史分析, 是仅记录用, 来源字 } from "@/lib/project-core/system-created";
import { 项目名关键词条件 } from "./pool-line-filter";
import { 名字在别处, 像号码, type 别处命中, type 找人结果 } from "./find-name";
import type { ToolContext } from "./tool-context";

/** 和别的表同一个上限 */
const 最多列 = 5;

/** @param 已列 线索阶段项目里已经给过的项目 id，不重复列（同名的另一个项目照列） */
async function 找项目(名: string, ctx: ToolContext, 不列别线: boolean, 已列: ReadonlySet<unknown>): Promise<别处命中 | null> {
  const q = 名.trim();
  if (!q || !比项目名(ctx) || 像号码(q)) return null;
  const 我 = { id: ctx.userId };
  const [口, 交接挡] = await Promise.all([开AI口(ctx.userId), 离职交接不放行条件(我)]);
  // 原样对不上，再试去掉空格、去掉末尾「项目」二字
  const 紧 = q.replace(/\s+/g, "");
  for (const 词 of new Set([q, 紧, ...(/.{2}项目$/.test(紧) ? [紧.slice(0, -2)] : [])])) {
    const 条件 = await 项目名关键词条件(词);
    const where = 口.项目({ AND: [条件, ...(交接挡 ? [交接挡] : [])] });
    const [总, 行, 别线] = await Promise.all([
      prisma.project.count({ where }),
      prisma.project.findMany({
        where, take: 最多列, orderBy: [{ name: "asc" }, { id: "asc" }],
        select: { id: true, name: true, phase: true, source: true, customerId: true, ownerId: true, pooledAt: true, customer: { select: { ...显名列, pool: { select: { customerId: true } } } } },
      }),
      不列别线 ? [] : 口.别线项目名(条件, 1000, 交接挡),
    ]);
    if (!总 && !别线.length) continue;
    const 可见 = await 看得到的客户(行.map((p) => p.customerId));
    const 记录 = [
      ...行.map((p) => 记客户({
        项目: 公海名打码(p.name, !!p.customer.pool),
        ...(露客户(我, p, 可见) ? { 客户: 公海名打码(客户显名(p.customer), !!p.customer.pool), 客户id: p.customerId } : { 客户: "（公海里同事的客户，看不到名字）" }),
        项目id: p.id,
        阶段: p.phase,
        ...(p.pooledAt ? { 归属: "公海" } : {}),
        ...(是历史分析(p) || 是仅记录用(p) ? { 数据来源: `${来源字(p.source)}（不计入个数和统计）` } : {}),
      }, p.customerId)),
      // 别线公海项目只有名字；不知道是哪位客户的，记成空串 = 打码从严
      ...别线.slice(0, 最多列 - 行.length).map((p) => 记客户({ 项目: 公海名打码(p.name, true), 项目id: p.id, 说明: 别线项目说明 }, "")),
    ].filter((r) => !已列.has(r.项目id));
    if (!记录.length) return null;
    const 全 = 总 + 别线.length - 已列.size;
    const 没列 = 全 - 记录.length;
    return {
      表: "项目",
      条数: Math.max(全, 记录.length),
      记录,
      怎么查: `这些是项目名里含「${词}」的项目，有几个就逐个说，不要自己挑一个；回款用 query_records（表=项目回款，条件：项目名称 包含 …），详情用 list_projects（keyword=项目名）${没列 > 0 ? `。另有 ${没列} 个没列出，回答里要写明` : ""}`,
    };
  }
  return null;
}

/** 搜空时去别的表找（名字在别处），项目名也比 */
export async function 名字在别处含项目(q: string, 号: (p: string | null) => string | null, 法: NonNullable<Parameters<typeof 名字在别处>[2]>, ctx: ToolContext): Promise<别处命中[]> {
  const [别处, 项目] = await Promise.all([名字在别处(q, 号, 法), 找项目(q, ctx, !!法.不列别线, new Set())]);
  return 项目 ? [...别处, 项目] : 别处;
}

/** find_person 的结果后面加上项目这一类 */
export async function 补项目(r: 找人结果, name: string, ctx: ToolContext): Promise<找人结果> {
  if (r.号码 || r.号码藏着) return r;
  const 已列 = new Set(r.命中.filter((h) => (h.表 as string) === "线索阶段项目").flatMap((h) => h.记录.map((x) => x.项目id)));
  const 项目 = await 找项目(name, ctx, ctx.页面 === "公海", 已列);
  if (项目) r.命中.push(项目);
  return r;
}
