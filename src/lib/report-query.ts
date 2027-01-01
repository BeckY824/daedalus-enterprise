/**
 * 问数据 —— 查询规格与聚合。
 *
 * AI 不写 SQL：它只把自然语言翻译成下面这个受限的 QuerySpec
 * （指标 × 拆分维度 × 时间范围），能查什么、怎么组合在代码里白纸黑字。
 * 模型永远碰不到数据库，最坏结果是"这个问题答不了"，不会是查错或注入。
 *
 * 纯函数，不碰网络与数据库；取数在 lib/agent/report-run.ts 里用 Prisma 完成（调用方是 agent 的 query_metric）。
 */
import { dayjs } from "@/lib/utils";
import { 签约叫, type BusinessConfig } from "./business-config";

export const METRICS = {
  leads_count: { label: "新增线索数", unit: "条" },
  lead_conversion: { label: "线索转化率", unit: "%" },
  customers_count: { label: "新增学员数", unit: "人" },
  // 2026-10-03 起按币种分行、不换汇：每行的 currency 就是那一行的币种
  contract_amount: { label: "签约金额", unit: "按币种（见每行 currency，不换汇）" },
  contract_count: { label: "签约单数", unit: "笔" },
  followups_count: { label: "跟进次数", unit: "次" },
} as const;
export type Metric = keyof typeof METRICS;

export const GROUP_BYS = {
  month: "按月",
  sales: "按销售负责人",
  channel: "按渠道",
  source: "按线索来源",
  grade: "按年级",
  followStatus: "按跟进状态",
  decisionStatus: "按决策状态",
  type: "按跟进类型",
} as const;
export type GroupBy = keyof typeof GROUP_BYS;

/** 指标/维度的显示词随请求配置；协议键和允许组合保持稳定。 */
export function 指标显示(metric: Metric, b: BusinessConfig): string {
  return METRICS[metric].label.replace(/学员/g, b.customer).replace(/签约/g, 签约叫(b));
}
export function 维度显示(group: GroupBy, b: BusinessConfig): string {
  return group === "grade" ? `按${b.fields.grade}` : GROUP_BYS[group];
}

/** 每个指标允许的拆分维度。不在表里的组合直接拒绝，宁可答不了也不答错 */
export const VALID_GROUPS: Record<Metric, GroupBy[]> = {
  leads_count: ["month", "source", "sales"],
  lead_conversion: ["month", "source"],
  customers_count: ["month", "sales", "channel", "grade", "followStatus", "decisionStatus"],
  contract_amount: ["month", "sales", "channel"],
  contract_count: ["month", "sales", "channel"],
  followups_count: ["month", "sales", "type"],
};

export type QuerySpec = {
  metric: Metric;
  groupBy: GroupBy | null;
  /** YYYY-MM-DD，含当天；null = 不限 */
  from: string | null;
  to: string | null;
  /** 只算这几位负责人名下的（签约指标、企业版按项目口径；AI 工具「负责人」参数换成 id 后塞进来，别处不用） */
  ownerIds?: string[];
};

function asDate(v: unknown): string | null {
  if (typeof v !== "string" || !v.trim()) return null;
  const d = dayjs(v);
  return d.isValid() ? d.format("YYYY-MM-DD") : null;
}

/** @throws 指标未知或组合不支持时抛中文错误，直接给提问的人看 */
export function sanitizeQuerySpec(raw: unknown, b?: BusinessConfig): QuerySpec {
  const r = (raw ?? {}) as Record<string, unknown>;
  const metric = r.metric as Metric;
  if (!(metric in METRICS)) {
    throw new Error("这个问题超出了可查的指标范围（线索/客户/转化率/成交/跟进），请换个问法");
  }
  let groupBy: GroupBy | null = null;
  if (r.groupBy != null && r.groupBy !== "") {
    const g = r.groupBy as GroupBy;
    if (!(g in GROUP_BYS)) throw new Error("不认识的拆分维度，请换个问法");
    if (!VALID_GROUPS[metric].includes(g)) {
      throw new Error(`「${b ? 指标显示(metric, b) : METRICS[metric].label}」不支持${b ? 维度显示(g, b) : GROUP_BYS[g]}拆分`);
    }
    groupBy = g;
  }
  let from = asDate(r.from);
  let to = asDate(r.to);
  if (from && to && from > to) [from, to] = [to, from];

  /**
   * 起点在未来的查询一律拒绝。
   *
   * 提示词已要求模型把"明天能签几单"判为不支持，但模型不一定遵守——
   * 真实复现过：它把这问题翻译成"查明天的签约单数"，如实答"0 笔"。
   * 数字没错，可读的人会以为系统在预测明天签不了单，比直接说不支持更糟。
   * 这里做最后一道拦截：查询只回答已经发生的事。
   */
  if (from && dayjs(from).isAfter(dayjs(), "day")) {
    throw new Error("这个问题问的是将来，系统只能查已经发生的数据");
  }

  return { metric, groupBy, from, to };
}

export type ResultRow = { /** 分组键（渠道 id|币种等），内部配对用 */ key?: string; label: string; value: number; note?: string; /** 金额类指标：这一行是哪种币 */ currency?: string };

/**
 * 计数/求和类聚合。key 用实体 id 而不是显示名——成员和学员姓名允许重复，
 * 按姓名归组会把两个人的数字悄悄加进同一行（数据复盘页同款硬规则）。
 */
export function sumRows(
  items: { key: string; label: string; value: number; currency?: string }[],
  opts: { byMonth?: boolean; /** 内部配对用：行里带分组键；默认不带，免得多出的字段漏进问数 / 报表输出 */ withKey?: boolean } = {},
): ResultRow[] {
  const map = new Map<string, ResultRow>();
  for (const it of items) {
    const cur = map.get(it.key);
    if (cur) cur.value += it.value;
    // 组键：不可枚举，只给读数打码认这一行是哪个渠道 / 同事，不进任何输出（T-1099）
    else map.set(it.key, Object.defineProperty({ ...(opts.withKey ? { key: it.key } : {}), label: it.label, value: it.value, ...(it.currency ? { currency: it.currency } : {}) }, "组键", { value: it.key }));
  }
  const rows = [...map.values()];
  // 按月看的是走势，必须按时间排；其余按数值倒序，第一行就是答案
  rows.sort(opts.byMonth ? (a, b) => a.label.localeCompare(b.label) : (a, b) => b.value - a.value);
  return rows;
}

/** 转化率聚合：value 为百分比（1 位小数），note 记「转化/新增」的原始分子分母 */
export function rateRows(
  items: { key: string; label: string; created: number; converted: number }[],
  opts: { byMonth?: boolean } = {},
): ResultRow[] {
  const map = new Map<string, { label: string; created: number; converted: number }>();
  for (const it of items) {
    const cur = map.get(it.key) ?? { label: it.label, created: 0, converted: 0 };
    cur.created += it.created;
    cur.converted += it.converted;
    map.set(it.key, cur);
  }
  const rows = [...map].map(([键, r]) => Object.defineProperty({
    label: r.label,
    value: r.created > 0 ? Math.round((r.converted / r.created) * 1000) / 10 : 0,
    note: `${r.converted}/${r.created}`,
  }, "组键", { value: 键 })); // 同 sumRows：不可枚举，只给打码认是哪个渠道
  rows.sort(opts.byMonth ? (a, b) => a.label.localeCompare(b.label) : (a, b) => b.value - a.value);
  return rows;
}

export function bucketMonth(d: Date): string {
  return dayjs(d).format("YYYY-MM");
}

/**
 * 订单备注里登记的签订日期（销帮帮导入的老合同才有这一行，E-1303）。
 * 写法认「签订日期：2026-04-18」「签订日期:2026/4/18」「签订日期：2026年4月18日」；没这一行或写不全的返回 null（= 没登记）。
 */
export function 备注签订日期(remark: string | null | undefined, 现在: Date = new Date()): string | null {
  if (!remark) return null;
  const m = /签订日期\s*[:：]\s*(\d{4})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})/.exec(remark);
  if (!m) return null;
  const 串 = `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  const d = dayjs(串);
  // 193：「2030年13月1日」这类不可能的日期（dayjs 会顺延成别的日子）、未来的日期都算认不出
  if (!d.isValid() || d.format("YYYY-MM-DD") !== 串 || 串 > dayjs(现在).format("YYYY-MM-DD")) return null;
  return 串;
}

/** 企业版按项目的签约指标是按哪天、哪个金额算的（回答里照这句说：按签约日期，没填的暂按点进订单那天） */
export function 签约口径说明(金额口径: "预计成交金额" | "结算优先"): string {
  const 钱 = 金额口径 === "结算优先" ? "金额取财务已确认的结算金额，没有就取合同金额（多份合同取生效合同的合计，不同币种各算各的），再没有取预计成交金额；「历史成交・无合同」的老单金额按 0 元计（财务已确认结算的除外）" : "金额取项目上的「预计成交金额」（商机金额），不是合同金额";
  return `签约单数 / 金额按每个项目的「签约日期」算，一个项目只数一次，算在签约那天的负责人名下（之后转给别人也不变）；还没填签约日期的单，暂按点进订单那一天算，回答里要说清有几单是这样、请负责人补填；${钱}；现在结局是「异常状态」的项目金额不计；按币种分行、不换汇。以前签的单、11 月导入时就已经是订单的：补填了签约日期的按签约日期算，没补的不在这个数里。订单备注里的「签订日期」只有导入的老合同有，另行统计。`;
}
