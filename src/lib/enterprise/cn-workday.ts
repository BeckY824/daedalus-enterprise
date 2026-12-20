/**
 * 中国大陆工作日判定（北京时间，按天）：超时未跟进自动转「周末和法定节假日整天不执行，顺延到下一个工作日 08:30」用（客户 11-21 选方案 B，
 * lib/enterprise/reply-overdue.ts）。
 *   - 法定放假日（含调休放假的工作日）= 不上班
 *   - 调休上班的周六、周日 = 上班，照常计时
 *   - 其余：周一到周五上班，周六周日不上班
 *   - 表里没有的年份 = 只按周一到周五兜底（不扣法定节假日、不认调休），并记一条日志提醒录入
 *
 * 每年要录：国务院办公厅每年 11 月前后发布下一年《关于 XXXX 年部分节假日安排的通知》，发布后把那一年照原文加进 节假日表，
 * 附 gov.cn 原文链接。不要按往年规律猜。
 *
 * 公司自定放假日 / 补班日（P-转-49，E-490 第 7 条）：设置页只有系统管理员能录，存在 Setting（key 见 公司自定日key），这里叠在国务院节假日表上面：
 *   公司放假 = 不上班；公司补班 = 上班（周末也算）；公司自定优先于国务院表。所有按工作日算的地方（超时转、合并申请 5 个工作日、
 *   离职交接 15 个工作日、线索验证超时）都经 是工作日，所以都认它。进程里存一份，异步入口先 await 刷新公司自定日()（10 秒内不重读），本进程保存时立刻换上。
 *
 * 合并申请 5 个工作日到期（merge-request.ts 到期时刻）也用这张表。
 * 离职交接「15 个工作日」（M-公海-49，tri-state.ts 工作日数）11-27 起也用这张表（E-431，挂起日在 Setting enterprise.handover_holiday_since 那天及以后的交接生效；更早挂起的老交接照旧只数周一到周五）。
 */

type 年表 = {
  /** 放假区间（含两头，北京日期 YYYY-MM-DD） */
  放假: readonly (readonly [string, string])[];
  /** 调休上班的日子（都是周六或周日） */
  上班: readonly string[];
};

/** 按年份录的放假、调休上班安排；照国务院办公厅通知原文 */
export const 节假日表: Readonly<Record<number, 年表>> = {
  // 2026：国务院办公厅关于2026年部分节假日安排的通知（国办发明电〔2025〕7号，2025-11-04 发布）
  // https://www.gov.cn/zhengce/zhengceku/202511/content_7047091.htm
  2026: {
    放假: [
      ["2026-01-01", "2026-01-03"], // 元旦
      ["2026-02-15", "2026-02-23"], // 春节
      ["2026-04-04", "2026-04-06"], // 清明节
      ["2026-05-01", "2026-05-05"], // 劳动节
      ["2026-06-19", "2026-06-21"], // 端午节
      ["2026-09-25", "2026-09-27"], // 中秋节
      ["2026-10-01", "2026-10-07"], // 国庆节
    ],
    上班: ["2026-01-04", "2026-02-14", "2026-02-28", "2026-05-09", "2026-09-20", "2026-10-10"],
  },
  // 2027：国务院办公厅关于2027年部分节假日安排的通知（国办发明电〔2026〕10号，2026-11-05 发布）
  // https://www.gov.cn/zhengce/content/202611/content_7085101.htm
  2027: {
    放假: [
      ["2027-01-01", "2027-01-03"], // 元旦
      ["2027-02-05", "2027-02-13"], // 春节
      ["2027-04-03", "2027-04-05"], // 清明节
      ["2027-05-01", "2027-05-05"], // 劳动节
      ["2027-06-09", "2027-06-09"], // 端午节
      ["2027-09-15", "2027-09-15"], // 中秋节
      ["2027-10-01", "2027-10-07"], // 国庆节
    ],
    上班: ["2027-01-31", "2027-02-14", "2027-05-08", "2027-09-26", "2027-10-09"],
  },
};

const 天 = 86_400_000;
const 京偏 = 8 * 3_600_000;

/** 'YYYY-MM-DD' → 那天 UTC 零点的毫秒（只当日历用） */
const 日数 = (d: string): number => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
const 日串 = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

/** 展开后的：年份 → { 放假天们, 上班天们 } */
const 展开 = new Map<number, { 放假: Set<string>; 上班: Set<string> }>();
for (const [年, 表] of Object.entries(节假日表)) {
  const 放假 = new Set<string>();
  for (const [起, 止] of 表.放假) for (let t = 日数(起); t <= 日数(止); t += 天) 放假.add(日串(t));
  展开.set(Number(年), { 放假, 上班: new Set(表.上班) });
}

/** 公司自定的一天：放假 / 补班（周末补班也算上班） */
export type 公司自定日 = { 日: string; 类型: "放假" | "补班"; 说明: string };
export const 公司自定日key = "enterprise.company_days";
/** 操作日志里这一项的对象类型 */
export const 公司自定日实体 = "EntCompanyDays";
export const 公司自定日上限 = 400;

const 合法日 = (d: unknown): d is string => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) && 日串(日数(d)) === d;

/** 存的值 → 干净的列表：日期不合法、类型不是放假 / 补班的丢掉，同一天只留最后一条，按日期排，最多 公司自定日上限 条，说明截 40 字 */
export function 规整公司自定日(v: unknown): 公司自定日[] {
  if (!Array.isArray(v)) return [];
  const m = new Map<string, 公司自定日>();
  for (const x of v) {
    if (!x || typeof x !== "object") continue;
    const { 日, 类型, 说明 } = x as Record<string, unknown>;
    if (!合法日(日) || (类型 !== "放假" && 类型 !== "补班")) continue;
    m.set(日, { 日, 类型, 说明: typeof 说明 === "string" ? 说明.trim().slice(0, 40) : "" });
  }
  return [...m.values()].sort((a, b) => (a.日 < b.日 ? -1 : a.日 > b.日 ? 1 : 0)).slice(0, 公司自定日上限);
}

/**
 * 离职交接 / 待交接「15 个工作日」改扣法定节假日的口径起日（北京日期）：存在 Setting（key 见 交接节假日起key，部署时由迁移补进去，不写死在代码里）。
 * 挂起日在这一天及以后的走 是工作日（扣法定节假日、认调休），更早的老交接照旧只数周一到周五。
 * 进程里存一份，随 刷新公司自定日 一起读；读不到 / 不是合法日期 = null = 一律按旧口径（周一到周五）并记一条日志
 */
export const 交接节假日起key = "enterprise.handover_holiday_since";
let 交接节假日起: string | null = null;
let 提醒过缺交接起 = false;
/** 交接节假日起日是不是已经从库里读到过（设公司自定日 只动放假 / 补班，不代表读过它，所以节流要另看这个） */
let 读过交接起 = false;
/** 换上这个值（测试直接设；传 null 清掉） */
export function 设交接节假日起(v: string | null): void {
  交接节假日起 = v && 合法日(v) ? v : null;
  if (交接节假日起 === null) 读过交接起 = false; // 清掉 = 当没读过，下次刷新不被节流跳过
}
/** 当前进程里的交接节假日口径起日；没读到记一次日志，返回 null */
export function 取交接节假日起(): string | null {
  if (交接节假日起 === null && !提醒过缺交接起) {
    提醒过缺交接起 = true;
    console.warn(`[工作日] Setting ${交接节假日起key} 没读到，离职交接的工作日数先一律按周一到周五算（不扣法定节假日）；部署迁移会补这一项`);
  }
  return 交接节假日起;
}

/**
 * 免打扰（E-978 第 4 条，1A / 2A）：开关 + 起止时刻（北京时间，整点或半点）。默认开、22:00–08:30；开关关 = 夜里也照常计时（周末、节假日不归它管）。
 * Setting 存 { 起, 止 }（小时数，整点或半点，如 8.5 = 08:30）；坏值、没设 = 默认。跟着 刷新公司自定日 一起读
 */
export const 免打扰key = "enterprise.quiet_hours";
/** 开关 = 组织规则「免打扰」（rules-table.ts）那一行；没拨过 = 开；存的是 JSON false = 关 */
export const 免打扰开关key = "enterprise.rule.quiet_hours";
export type 免打扰设定 = { 开着: boolean; 起: number; 止: number };
export const 默认免打扰: 免打扰设定 = { 开着: true, 起: 22, 止: 8.5 };
let 免打扰现 = 默认免打扰;
export function 规整免打扰(v: unknown, 开关?: unknown): 免打扰设定 {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const 整点 = (x: unknown, 默: number) => (typeof x === "number" && Number.isInteger(x * 2) && x >= 0 && x < 24 ? x : 默);
  const 起 = 整点(o.起, 默认免打扰.起);
  const 止 = 整点(o.止, 默认免打扰.止);
  return { 开着: 开关 !== false, ...(起 === 止 ? { 起: 默认免打扰.起, 止: 默认免打扰.止 } : { 起, 止 }) };
}
export const 设免打扰 = (v: unknown, 开关?: unknown): void => { 免打扰现 = 规整免打扰(v, 开关); };
export const 读免打扰 = (): 免打扰设定 => 免打扰现;

/** 北京时间夜里（免打扰 [起, 止) 点，开关关 = 没有夜里）；周末、节假日不归它管。原在 reply-overdue.ts，分配时段（assign-slot.ts）也要用，搬到这里 */
export function 在夜里(t: Date): boolean {
  const { 开着, 起, 止 } = 读免打扰();
  if (!开着) return false; // E-978 1A：开关关 = 夜里也照常计时，全天 24 小时一样（周末、节假日不归开关管，见 不执行）
  const 墙 = new Date(t.getTime() + 京偏);
  const h = 墙.getUTCHours() + 墙.getUTCMinutes() / 60; // 止 可以是半点（默认 08:30 = 8.5）
  return 起 > 止 ? h >= 起 || h < 止 : h >= 起 && h < 止;
}
/** 只看免打扰设的起止（不管开关开没开）：休息日照常计时的白天范围用它——免打扰关了，周末也不变成全天（E-1244：周末白天 08:30–22:00），改了时段跟着改 */
export function 在夜里时段(t: Date): boolean {
  const { 起, 止 } = 读免打扰();
  const 墙 = new Date(t.getTime() + 京偏);
  const h = 墙.getUTCHours() + 墙.getUTCMinutes() / 60;
  return 起 > 止 ? h >= 起 || h < 止 : h >= 起 && h < 止;
}

let 公司放假 = new Set<string>();
let 公司补班 = new Set<string>();
let 上次读 = 0;
/** 上次读库失败的时刻：交接起日读不到时，10 秒内不重复读库、不重复打日志 */
let 读失败于 = 0;
/** 换上这一份（保存后本进程立刻生效；测试直接设） */
export function 设公司自定日(列表: readonly 公司自定日[]): void {
  公司放假 = new Set(列表.filter((x) => x.类型 === "放假").map((x) => x.日));
  公司补班 = new Set(列表.filter((x) => x.类型 === "补班").map((x) => x.日));
  上次读 = Date.now();
}
/** 先读库里这份（动态引入，纯函数那边的测试不用连库）；10 秒内读过不重读；读不出来不抛、留着旧的 */
export async function 刷新公司自定日(强制 = false): Promise<void> {
  const 节流中 = !强制 && Date.now() - 上次读 < 10_000;
  if (节流中 && 读过交接起) return;
  if (!强制 && Date.now() - 读失败于 < 10_000) return; // 刚失败过，下个周期再试
  try {
    const { getSetting } = await import("@/lib/settings");
    // 节流中（刚 设公司自定日 过）只补读交接起日，不拿库里的放假 / 补班覆盖刚设的
    if (!节流中) 设公司自定日(规整公司自定日(await getSetting<unknown>(公司自定日key)));
    设免打扰(await getSetting<unknown>(免打扰key), await getSetting<unknown>(免打扰开关key));
    const 起 = await getSetting<unknown>(交接节假日起key);
    if (typeof 起 === "string") 设交接节假日起(起);
    读过交接起 = true;
    读失败于 = 0;
  } catch (e) {
    读失败于 = Date.now();
    if (节流中) {
      // 只是补读交接起日失败：不推后 上次读（放假 / 补班那份没动）
      console.error(`[工作日] 补读 ${交接节假日起key} 失败，10 秒后再试，先按已有的算`, e);
    } else {
      console.error("[工作日] 读公司自定放假 / 补班日 / 交接起日失败，先按已有的算", e);
      上次读 = Date.now();
    }
  }
}

/** 这一年录没录节假日安排 */
export const 有节假日表 = (年: number): boolean => 展开.has(年);

/**
 * 当前年和下一年里还没录节假日安排的年份（now 由调用方传，测试注入固定时钟）。
 * 缺表时 是工作日 只能按周一到周五算（不扣法定节假日、不认调休），所以提前一年告警：
 * 设置页给系统管理员提示，不静默回落。国务院通常 11 月前后发下一年通知，录入见本文件顶部说明；不许按往年规律编造。
 */
export function 缺节假日表的年(now: Date): number[] {
  const 年 = +北京日(now).slice(0, 4);
  return [年, 年 + 1].filter((y) => !展开.has(y));
}

/** 一个瞬间在北京是哪天（YYYY-MM-DD） */
export const 北京日 = (t: Date): string => 日串(t.getTime() + 京偏);
/** 一个瞬间的北京时间（YYYY-MM-DD HH:mm），设置页显示用 */
export const 北京时刻话 = (t: Date): string => new Date(t.getTime() + 京偏).toISOString().slice(0, 16).replace("T", " ");

/** 没录的年份只提醒一次（钟一分钟一遍，别刷屏） */
const 提醒过缺表 = new Set<number>();

/** 北京这一天（YYYY-MM-DD）上不上班：放假 → 否；调休上班 → 是；其余周一到周五是；表里没这一年按周一到周五兜底 */
export function 是工作日(日: string): boolean {
  const 年 = +日.slice(0, 4);
  if (公司放假.has(日)) return false;
  if (公司补班.has(日)) return true;
  const 表 = 展开.get(年);
  if (表) {
    if (表.放假.has(日)) return false;
    if (表.上班.has(日)) return true;
  } else if (!提醒过缺表.has(年)) {
    提醒过缺表.add(年);
    console.warn(`[工作日] ${年} 年的法定节假日安排还没录（lib/enterprise/cn-workday.ts 节假日表），先按周一到周五算；国务院办公厅通知发布后请录入`);
  }
  const 周 = new Date(日数(日)).getUTCDay();
  return 周 !== 0 && 周 !== 6;
}

/** 是不是「放假日」：国家放假区间或公司自定放假（调休上班、公司补班不算）。放假区间里的周六日算节假日、不算周末（E-1144 第 7 条） */
export function 是放假日(日: string): boolean {
  if (公司放假.has(日)) return true;
  if (公司补班.has(日)) return false;
  return 展开.get(+日.slice(0, 4))?.放假.has(日) ?? false;
}

/** 这一天的下一天（YYYY-MM-DD） */
export const 下一天 = (日: string): string => 日串(日数(日) + 天);
/** 这一天的前一天（YYYY-MM-DD） */
export const 前一天 = (日: string): string => 日串(日数(日) - 天);
