/**
 * T-1058 后半：多合同开着时，首页 AI 按「合同金额」筛选 / 排序用合同合计（主币种那份，不折算）。
 * 做法：合同金额条件不进库，其余条件（含权限、遮金额的排除）照旧在库里；候选只取 id 和算金额的几列，在内存里按合计筛、排，
 * 要的那几行、计数、分组、订单金额合计再按 id 分段回库，不碰 SQL 变量上限。
 */
import { prisma } from "@/lib/prisma";
import { 分段查, 分片 } from "../sql-chunk";
import { 多合同开着 } from "@/lib/project-core/contracts-switch";
import { 合同金额们of } from "../project/contracts-db";
import { 合同格列, 合同金额列名, 按展示金额分组含待核, type 项目合同格 } from "../project/order-amount";
import { 认字段, type 查询规格, type 条件 } from "./query";
import { 合计说明全量, 带待核话, 空则异常说明, 数没登记签订日期, 按备注签订日期筛 } from "./records-reply";
import { DEFAULT_BUSINESS, type BusinessConfig } from "../business-config";

const 是合同金额 = (名: string | undefined, b?: BusinessConfig) => !!名 && 认字段("项目", 名, b).列 === 合同金额列名;

/** 条件或排序用到合同金额时，「币种」（筛选、分组）问的是合同的主币种，在内存里算；条件或排序里有商机金额时说不清归谁，照旧按项目上那一格 */
function 问合同币种(s: 查询规格, b?: BusinessConfig): boolean {
  const 列们 = [...s.条件.map((c) => c.字段), ...(s.排序 ? [s.排序.字段] : [])].map((名) => 认字段("项目", 名, b).列);
  return 列们.includes(合同金额列名) && !列们.includes("amount");
}
const 合同币种条件 = (s: 查询规格, b?: BusinessConfig): 条件[] => (问合同币种(s, b) ? s.条件.filter((c) => 认字段("项目", c.字段, b).列 === "currency") : []);

/** 这次查询要不要按合同合计走：多合同开着、查项目、筛或排用到合同金额。按合同金额分组不做（走老路、带说明句）。条件之间只有「且」，规格里没有「或」 */
export function 按合计查(s: 查询规格, b?: BusinessConfig): boolean {
  if (s.表 !== "项目" || !多合同开着() || 是合同金额(s.分组, b)) return false;
  return s.条件.some((c) => 是合同金额(c.字段, b)) || 是合同金额(s.排序?.字段, b);
}

/** 进库的那份规格：拿掉合同金额的条件和排序、问合同的币种条件 */
export function 进库规格(s: 查询规格, b?: BusinessConfig): 查询规格 {
  if (!按合计查(s, b)) return s;
  const 币条 = 合同币种条件(s, b);
  return { ...s, 条件: s.条件.filter((c) => !是合同金额(c.字段, b) && !币条.includes(c)), 排序: 是合同金额(s.排序?.字段, b) ? undefined : s.排序 };
}

/** 和库里的比法一致：没填的金额不算大于、小于、等于、不等于 */
function 中(数: number | null, c: 条件): boolean {
  if (c.运算 === "为空") return 数 == null;
  if (数 == null) return false;
  if (c.运算 === "大于") return 数 > Number(c.值);
  if (c.运算 === "小于") return 数 < Number(c.值);
  if (c.运算 === "等于") return 数 === Number(c.值);
  if (c.运算 === "不等于") return 数 !== Number(c.值);
  return true; // 非空
}

/** 同库里文本列的比法；包含不分大小写 */
function 币中(币: string | null, c: 条件): boolean {
  if (c.运算 === "为空") return !币;
  if (!币) return false;
  if (c.运算 === "等于") return 币 === c.值;
  if (c.运算 === "不等于") return 币 !== c.值;
  if (c.运算 === "属于") return (c.值 as string[]).includes(币);
  if (c.运算 === "包含") return 币.toLowerCase().includes(String(c.值).toLowerCase());
  return true; // 非空
}

type 行 = Record<string, unknown>;
type 参 = { where?: unknown; orderBy?: Record<string, unknown>; take?: number; select?: 行; by?: string[] };
type 可查表 = { count: (a: unknown) => Promise<number>; findMany: (a: unknown) => Promise<行[]>; groupBy: (a: unknown) => Promise<行[]> };

/** 把项目表包一层：count / findMany / groupBy 都只认合同合计对得上的项目 */
export function 按合计的表(原: 可查表, s: 查询规格, b?: BusinessConfig) {
  const 条件们 = s.条件.filter((c) => 是合同金额(c.字段, b));
  const 排 = 是合同金额(s.排序?.字段, b) ? s.排序! : null;

  const 币条 = 合同币种条件(s, b);

  // 同一问里计数、取行、订单合计、币种话反复要同一批候选：按 where 记一次
  const 记 = new Map<string, ReturnType<typeof 取全部>>();
  function 全部(where: unknown, orderBy?: unknown) {
    const 键 = JSON.stringify([where, 排 ? null : (orderBy ?? null)]);
    return 记.get(键) ?? 记.set(键, 取全部(where, orderBy)).get(键)!;
  }
  async function 取全部(where: unknown, orderBy?: unknown) {
    const rows = await 原.findMany({ where, ...(排 ? {} : { orderBy }), select: { id: true, ...合同格列, currency: true } });
    const 带 = rows as unknown as (项目合同格 & { id: string; currency: string | null })[];
    const 合 = await 合同金额们of(带);
    return 带.map((r) => ({ id: r.id, 项目币种: r.currency, ...合.get(r.id)! }));
  }
  async function 候选(where: unknown, orderBy?: unknown) {
    // 没填合同金额的没有合同币种，币种条件退回项目上那一格
    const 出 = (await 全部(where, orderBy)).filter((r) => 条件们.every((c) => 中(r.数, c)) && 币条.every((c) => 币中(r.币种 ?? r.项目币种, c)));
    // 同库里的排法：没填的从小到大排最前、从大到小排最后
    if (排) 出.sort((x, y) => ((x.数 ?? -Infinity) === (y.数 ?? -Infinity) ? 0 : (x.数 ?? -Infinity) < (y.数 ?? -Infinity) ? -1 : 1) * (排.降序 ? -1 : 1));
    return 出;
  }
  const ids = async (where: unknown) => (await 候选(where)).map((r) => r.id);

  const 表: 可查表 = {
    async count(a) {
      return (await 候选((a as 参).where)).length;
    },
    async findMany(a) {
      const q = a as 参;
      const 留 = (await 候选(q.where, q.orderBy)).map((r) => r.id).slice(0, q.take);
      return 分段查(留, (段) => 原.findMany({ where: { AND: [q.where, { id: { in: 段 } }] }, select: { ...q.select, id: true } }), { 保序: (r) => String(r.id) });
    },
    async groupBy(a) {
      const q = a as 参;
      if (q.by!.join() === "currency" && 问合同币种(s, b)) {
        const 数 = new Map<string | null, number>();
        for (const r of await 候选(q.where)) 数.set(r.币种 ?? r.项目币种, (数.get(r.币种 ?? r.项目币种) ?? 0) + 1);
        return [...数].map(([currency, n]) => ({ currency, _count: { _all: n } }));
      }
      const 并 = new Map<string, 行>();
      for (const r of await 分段查(await ids(q.where), (段) => 原.groupBy({ ...q, where: { AND: [q.where, { id: { in: 段 } }] } }))) {
        const 键 = JSON.stringify(q.by!.map((k) => r[k]));
        const 前 = 并.get(键)?._count as { _all: number } | undefined;
        并.set(键, { ...r, _count: { _all: (前?._all ?? 0) + (r._count as { _all: number })._all } });
      }
      return [...并.values()];
    },
  };

  return {
    表,
    /** 同 records-reply 的 订单金额合计，只在筛中的项目上算 */
    async 订单合计(where: Record<string, unknown>, 只限异常: boolean, 开: boolean) {
      const 组 = await 分段查(await ids(where), (段) => 按展示金额分组含待核(prisma, { AND: [where, { id: { in: 段 } }, { phase: "订单" }, { OR: [{ result: null }, { result: { not: "异常状态" } }] }] } as never, ["currency"] as const, 开, true));
      const 合计: Record<string, number> = {};
      for (const g of 组) if (g._sum.amount) 合计[g.currency] = Math.round((合计[g.currency] ?? 0) * 100 + Math.round(g._sum.amount * 100)) / 100;
      return { 订单金额合计: 合计, 订单金额合计说明: 带待核话(空则异常说明(合计, 只限异常, 合计说明全量), 组.reduce((n, g) => n + g.待核, 0)) };
    },
    /** 「按备注签订日期筛」时另数的没登记笔数：同样只数合同金额对得上的 */
    async 没登记(规格: 查询规格, 编: (其余: 查询规格) => Promise<Record<string, unknown>>, 全部where: Record<string, unknown>) {
      if (!规格.条件.some(按备注签订日期筛)) return null; // 不按签订日期筛就不用取候选
      const 全部id = await ids(全部where);
      let 出: Record<string, unknown> | null = null, 笔 = 0;
      for (const 段 of 分片(全部id.length ? 全部id : [""])) { // 一个都没有也数一遍（空 id 匹配不到任何单）
        出 = await 数没登记签订日期(规格, async (r) => ({ AND: [await 编(r), { id: { in: 段 } }] }));
        笔 += Number(出?.按其余条件订单备注没登记签订日期的笔数 ?? 0);
      }
      return 出 && { ...出, 按其余条件订单备注没登记签订日期的笔数: 笔 };
    },
    /** 只看命中的单有几种币种（含没参加比较的那几份）；一单都没命中时，看有没有别的币种没参加比较 */
    async 币种话(where: unknown): Promise<Record<string, string>> {
      const 命中 = (await 候选(where)).filter((r) => r.数 != null && r.币种);
      // 主币种以外的合同没参加比较
      const 看 = 命中.length ? 命中 : (await 全部(where)).filter((r) => r.分币种.some((x) => x.币种 !== r.币种));
      const 币 = [...new Set(看.flatMap((r) => [...(r.币种 ? [r.币种] : []), ...r.分币种.map((x) => x.币种)]))];
      if (!币.length || (币.length === 1 && 币[0] === (b?.currency ?? DEFAULT_BUSINESS.currency))) return {};
      const [有, 要] = 币.length === 1 ? [`的币种是 ${币[0]}`, `写明是 ${币[0]}`] : [`有 ${币.join("、")} 几种币种`, "分币种说"];
      return { 币种说明: `按主币种合同合计比大小、没有折算，这批项目${有}；问题没说币种时回答里${要}，不要跨币种比大小或相加` };
    },
  };
}
