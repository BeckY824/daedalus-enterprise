/**
 * query_records 交给模型的那一份回答（E-1302 / E-1303 返工）。从 tools.ts 拆出来：tools.ts 在文件行数基线里只减不增。
 *  - run.ts 把每个工具结果的前 {@link 工具结果字数上限} 个字交给模型，后面的被切掉：
 *    这里按这个上限算「放得下几行」，「只看了一部分」写的条数 = 模型真看到的条数；合计、说明排在「结果」前面，不会被切。
 *  - 条件用到备注里的签订日期时，另数没登记的订单（没登记不等于没签）。
 */
import { prisma, defaultClient } from "../prisma";
import { 限定的我 } from "../team-scope";
import { 开AI口 } from "@/lib/enterprise/pool-line-gate";
import { 备注签订日期 } from "../report-query";
import { 多合同开着 } from "@/lib/project-core/contracts-switch";
import { 待核旁注 } from "@/lib/project-core/amount-pending-words";
import { 按展示金额分组含待核, 无合同单条件of } from "@/lib/project/order-amount";
import type { 条件, 查询规格 } from "./query";

/**
 * 回款、线索验证、提成这几张表收到哪些项目上，和项目详情页同一口径；null = 不收。这条是可见范围，财务装没装都走它。
 * 范围用底层 defaultClient：传带钩子的 prisma 时，缓存冷着算范围的查询会走回钩子、等自己。
 */
export async function 看得到的项目号(userId: string): Promise<string[] | null> {
  if ((await 限定的我(defaultClient)) === null) return null;
  const 口 = await 开AI口(userId); // 别线公海项目的钱不给（T-0803）
  return (await prisma.project.findMany({ where: 口.项目(), select: { id: true } })).map((p) => p.id);
}

/** run.ts 三处把工具结果交给模型前都按这个字数切 */
export const 工具结果字数上限 = 12000;

/** 模型把回款查询写错时，跟着报错给它的正确写法 */
export const 按项目名查回款写法 = '。按项目名查回款这样写（「条件」里没有项目字段，走关联）：{"表":"项目回款","关联":{"路径":"项目回款.项目","条件":[{"字段":"项目名称","运算":"包含","值":"项目名"}]}}';

type 回答料 = {
  话: string;
  总数: number;
  /** 库里取到的行数（take 之后） */
  取到: number;
  /** 已经整理成中文列名的行；放不下的从后面去掉 */
  结果: unknown[];
  /** 合计、说明这类：排在「结果」前面 */
  前置: Record<string, unknown>;
  补一句: string;
  /** 结果被截断时才带上的说明 */
  截断另注?: Record<string, unknown>;
};

/** 挂在项目下的表没带项目 / 客户条件、又被截断：别让模型拿这一部分说某个项目没有（T-1227） */
export const 没按项目筛 = { 没按项目筛: "这是全部项目的，没有按项目筛；不能据此说某个项目没有记录或是 0。问某个项目要带条件「项目名称」再查一次" };

export function 放得下的回答(o: 回答料): { summary: string; data: Record<string, unknown> } {
  const 少于 = (k: number) => o.总数 > o.取到 || k < o.结果.length;
  const 造 = (k: number) => {
    const 条数 = k < o.结果.length ? k : o.取到;
    return {
      条数,
      data: {
        查询: o.话, 总数: o.总数, 列出: k,
        ...(少于(k) ? { 只看了一部分: `共 ${o.总数} 条，只取到前 ${条数} 条；回答里写明「只看了 ${条数} 笔 / 共 ${o.总数} 笔」，不拿这一部分下全部结论（要全貌改用分组 / 只计数，或缩小条件分几次查）`, ...o.截断另注 } : {}),
        ...o.前置,
        结果: o.结果.slice(0, k),
      } as Record<string, unknown>,
    };
  };
  // 放得下的最多行数：二分（行数越多字越多）
  let 低 = 0, 高 = o.结果.length;
  while (低 < 高) {
    const 中 = Math.ceil((低 + 高) / 2);
    if (JSON.stringify(造(中).data).length <= 工具结果字数上限) 低 = 中; else 高 = 中 - 1;
  }
  const { 条数, data } = 造(低);
  return { summary: `${o.话} → ${o.总数} 条${少于(低) ? `（只看了前 ${条数} 条，共 ${o.总数} 条）` : ""}${o.补一句}`, data };
}

/** 一条「备注」条件是不是在按签订日期筛（写了「签订日期」，或值是 年-月 开头的日期串） */
export const 按备注签订日期筛 = (c: 条件) =>
  c.字段 === "备注" && c.运算 === "包含" && typeof c.值 === "string" && (c.值.includes("签订日期") || /^\d{4}(\s*[-/.年]|$)/.test(c.值.trim()));

/**
 * 项目表按备注签订日期筛时，另数「按其余条件」没登记签订日期的订单（没登记的怎么筛都筛不到，不报笔数模型会说成「没有」）。
 * `编` 把去掉这几条后的规格编成和主查询同一套范围的 where（调用处负责）。不是这种查询返回 null。
 */
export async function 数没登记签订日期(规格: 查询规格, 编: (其余: 查询规格) => Promise<Record<string, unknown>>): Promise<Record<string, unknown> | null> {
  if (规格.表 !== "项目" || !规格.条件.some(按备注签订日期筛)) return null;
  const where = await 编({ ...规格, 条件: 规格.条件.filter((c) => !按备注签订日期筛(c)) });
  const 们 = await prisma.project.findMany({ where: { AND: [where, { phase: "订单" }] } as never, select: { remark: true } });
  return {
    按其余条件订单备注没登记签订日期的笔数: 们.filter((p) => !备注签订日期(p.remark)).length,
    没登记说明: "这些订单备注里没写签订日期（只有导入的老合同才写），按签订日期筛一定筛不到它们；没登记不等于没签，回答里要单独写这个笔数",
  };
}

/** 工具结果里「按其余条件没登记签订日期」的笔数；没有这一项返回 undefined */
export function 取没登记数(data: unknown): number | undefined {
  const n = data && typeof data === "object" ? (data as Record<string, unknown>).按其余条件订单备注没登记签订日期的笔数 : undefined;
  return typeof n === "number" ? n : undefined;
}
/** 全空时接在写死那句后面的写死补句；没有数或为 0 返回空串（原话不变） */
export const 没登记尾句 = (n: number | undefined) => (n && n > 0 ? `另外按其余条件有 ${n} 笔订单没登记签订日期，按签订日期筛不到，不等于没签。` : "");

// ---- 金额被遮（T-0632）：取数工具回明确的「看不到」标记，不回 0 / null（模型会说成「是 0」「没填」）----
export const 金额看不到标记 = "（权限：您看不到这一项）";
export const 金额看不到工具说明 = `金额被遮的项目（只因您是创建人、公海里的、下级建别人负责的等）：金额一栏回「${金额看不到标记}」，意思是**您没有权限看**，不是 0、也不是没填；回答照说「这一项您看不到」，不得说成 0 或没填，也不要猜数。`;
export const 金额看不到合计说明 = (n: number) => `有 ${n} 个项目的金额您看不到，不计入上面的合计；回答合计时要说明「另有 ${n} 项看不到、没算进去」`;

/** 签约金额旁的「看不到」说明（query_metric、my_recap 同一句） */
export const 签约金额看不到话 = (n: number) => `另有 ${n} 项您看不到，没算进来：这 ${n} 个订单的金额您没有权限看，不在上面的签约金额里；回答签约金额时要原样说明，不得说成金额为 0`;

/** 「看不到」的项数：和订单金额合计同口径的全量数（只数会进合计的订单：订单阶段、非异常、非无合同老单），不是列出 / 取到的那几行 */
export async function 数被遮订单(计数where: Record<string, unknown>, 遮条件: Record<string, unknown>, 开: boolean): Promise<number> {
  return prisma.project.count({ where: { AND: [计数where, 遮条件, { phase: "订单" }, { OR: [{ result: null }, { result: { not: "异常状态" } }] }, { NOT: 无合同单条件of(开) }] } as never });
}

/** query_records 的前置说明：被遮订单数按全量数（同合计的 where），有才写「金额说明」 */
export async function 被遮前置(计数where: Record<string, unknown>, 遮条件: Record<string, unknown>, 开: boolean): Promise<Record<string, unknown>> {
  const n = await 数被遮订单(计数where, 遮条件, 开);
  return n ? { 金额说明: 金额看不到合计说明(n) } : {};
}

// ---- 订单金额合计（从 tools.ts 搬来，行数基线）----
export const 合计说明全量 = "服务端按全部符合条件的订单算的（订单阶段、不含异常状态、不含无合同的历史成交，按币种分开）；汇总订单金额请直接用它，别用列出的行自己加";
export const 合计说明按列出 = "按上面列出的这批订单算的（不含异常状态、不含无合同的历史成交，按币种分开）；汇总订单金额请直接用它";
/** 条件把结局收成只有异常状态、合计又是空的：别让模型把空对象说成 0 元（E-789 r3） */
const 异常不汇总说明 = "异常状态的项目不计业绩，不汇总金额";

export function 空则异常说明(合计: Record<string, number>, 只限异常: boolean, 否则: string): string {
  return 只限异常 && Object.keys(合计).length === 0 ? 异常不汇总说明 : 否则;
}

/** 合计说明后面接「含待核 N 单」（T-0879，E-658 二：待核的不许当成已核数写进对外材料）；没有待核原样 */
export function 带待核话(说明: string, 待核数: number): string {
  return 待核数 > 0 ? `${说明}；${待核旁注(待核数)}（金额还没核实，说这个合计时要带上，不能当成已核数用在对外材料里）` : 说明;
}

/**
 * 订单金额合计（E-789）：服务端在全量 where（和总数同一个）上算，只算订单阶段、不含「异常状态」（不计业绩）、不含历史成交无合同的老单（金额不进合计），按币种分开。
 * 不靠提示语让模型自己在前 N 行里扣；没有订单行 = 空对象。只限异常且合计为空时换一句说明，不报 0 元。
 */
export async function 订单金额合计(where: Record<string, unknown>, 只限异常: boolean, 开: boolean): Promise<{ 订单金额合计: Record<string, number>; 订单金额合计说明: string }> {
  const 组 = await 按展示金额分组含待核(prisma, { AND: [where, { phase: "订单" }, { OR: [{ result: null }, { result: { not: "异常状态" } }] }] } as never, ["currency"] as const, 开, 多合同开着());
  const 合计: Record<string, number> = {};
  for (const g of 组) if (g._sum.amount) 合计[g.currency] = Math.round((合计[g.currency] ?? 0) * 100 + Math.round(g._sum.amount * 100)) / 100;
  return { 订单金额合计: 合计, 订单金额合计说明: 带待核话(空则异常说明(合计, 只限异常, 合计说明全量), 组.reduce((n, g) => n + g.待核, 0)) };
}

