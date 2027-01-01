/**
 * 自动分配的「起算」和「重数本月已分」（从 lead-assign.ts 拆出，守 600 行：起算时刻、按行数已分、起算补、月初）。
 * lead-assign.ts 原样再导出，老引用不变；这里只引 候选人 的类型，不引别的业务代码。
 */
import { businessDayjs } from "@/lib/business-clock";
import type { 候选人 } from "@/lib/biz-core/lead-assign";

/**
 * 起算时刻（11-18 客户定第 3 题 B：休假回来、月中加入的人按池里当前最少的数起算，不从 0 追）：Setting 里存 { userId: ISO 时刻 }。
 * 参与状态从暂停 / 禁止拨回正常时记（assign-actions 设自动分配参与），纯销售管理第一次进自动分配池时记（assign-eta 补记销售管理起算，内贸 11-18 第 9 题 B、外贸 11-23）；
 * 月中新建的账号不用记，按建号时间（= 进池）算。时刻不在本月的不起作用（每月 1 号人人从 0 起）
 */
export const 起算时刻key = "enterprise.lead_assign.start_at";

/** 存着的值规整成 userId → 时刻；存坏了的当没设 */
export function 认起算时刻(v: unknown): Map<string, Date> {
  const out = new Map<string, Date>();
  if (!v || typeof v !== "object" || Array.isArray(v)) return out;
  for (const [id, x] of Object.entries(v as Record<string, unknown>)) {
    const t = typeof x === "string" ? new Date(x) : null;
    if (id && t && !Number.isNaN(t.getTime())) out.set(id, t);
  }
  return out;
}

/** 本月一条算数的分配：给谁、什么时候（起算补 数「那一刻之前」用） */
export type 分配行 = { toUserId: string; at: Date; /** 分配那一刻是夜间 / 休息日（EntLeadAssign.slot 不是日常） */ 非日常?: boolean; /** 跨月的「最近一次非日常」行（不分月份取最晚）：只定 非日常末，不进本月条数 */ 跨月末?: boolean };

/** 按本月算数的分配行重数每人的本月已分（事务里重读计数也走这一句） */
export function 按行数已分(候选: readonly 候选人[], 行们: readonly 分配行[]): 候选人[] {
  const 数 = new Map<string, number>();
  const 非 = new Map<string, number>();
  const 末 = new Map<string, number>();
  for (const r of 行们) {
    if (r.跨月末) { 末.set(r.toUserId, Math.max(末.get(r.toUserId) ?? -Infinity, r.at.getTime())); continue; }
    数.set(r.toUserId, (数.get(r.toUserId) ?? 0) + 1);
    if (r.非日常) {
      非.set(r.toUserId, (非.get(r.toUserId) ?? 0) + 1);
      末.set(r.toUserId, Math.max(末.get(r.toUserId) ?? -Infinity, r.at.getTime()));
    }
  }
  return 候选.map((c) => {
    const { 非日常末: _, ...别的 } = c;
    return { ...别的, 已分: 数.get(c.userId) ?? 0, 非日常: 非.get(c.userId) ?? 0, ...(末.has(c.userId) ? { 非日常末: 末.get(c.userId)! } : {}) };
  });
}

/**
 * 起算补（第 3 题 B）：本月中途回来 / 加入的人，排序时按「那一刻同池里正常参与的其他人最少的本月已分」起算。
 * - 起算点 = 起算时刻（回到正常 / 销售管理进池）和进池（建号）里晚的那个，只认落在本月（≥ 月初）的；没有 = 不补
 * - 基数 = 同池（这次的候选）里、现在正常参与或只是本人停接、那一刻已经在池里（自己的起算点不晚于他）的其他人，在那一刻之前本月已分最少的条数（停接过的人连照记的一起算，T-1814；不然他实际条数少，会把基数拉低）。管理员暂停、禁止、回收次数满的不进基数
 * - 补 = max(0, 基数 − 他那一刻之前自己的本月已分)；排序用的本月已分 = 实际 + 补（补的那几条固定，之后照常一条条加）
 * 例：池 7 人，6 人本月各 20 条，第 7 人休假回来是 0 条 → 补 20，按 20 条起算，之后和大家轮流，不会连收 20 条。
 * 只影响排序（挑接手人 / 前面几条 / 挑的理由），分配记录、本月分配情况那一列照旧是实数
 * 只补日常轮次（基数、他自己都不含非日常条数，补进 已分）；非日常轮次（夜间 / 休息日）按「最近一次非日常分到的时刻」（不限月份、跨月接着轮）轮流，不做起算补
 */
export function 起算补(候选: readonly 候选人[], 起算: ReadonlyMap<string, Date>, 行们: readonly 分配行[], 不参与: ReadonlySet<string>, 月初: Date, 照记: Readonly<Record<string, { 时刻?: readonly number[] }>> = {}): 候选人[] {
  const 起点 = (c: 候选人): Date | null => {
    const 们 = [起算.get(c.userId), c.进池].filter((t): t is Date => !!t && t.getTime() >= 月初.getTime());
    return 们.length ? new Date(Math.max(...们.map((t) => t.getTime()))) : null;
  };
  const 点 = new Map(候选.map((c) => [c.userId, 起点(c)]));
  if (![...点.values()].some(Boolean)) return 候选.map((c) => ({ ...c }));
  if (候选[0]?.本次非日常) return 候选.map((c) => ({ ...c }));
  const 之前 = (userId: string, t: Date) => 行们.filter((r) => r.toUserId === userId && r.at.getTime() < t.getTime() && !r.非日常).length;
  return 候选.map((c) => {
    const t = 点.get(c.userId);
    if (!t) return { ...c };
    const 别人 = 候选.filter((o) => o.userId !== c.userId && !不参与.has(o.userId) && (点.get(o.userId)?.getTime() ?? -Infinity) <= t.getTime());
    if (!别人.length) return { ...c };
    const 基数 = Math.min(...别人.map((o) => 之前(o.userId, t) + (照记[o.userId]?.时刻?.filter((刻) => 刻 < t.getTime()).length ?? 0)));
    const 补 = Math.max(0, 基数 - 之前(c.userId, t));
    if (补 <= 0) return { ...c };
    return { ...c, 已分: c.已分 + 补, 起算: 基数, 补 };
  });
}

/** 本月月初（北京零点）那一刻：起算补 只认本月的起算点 */
export function 月初of(d: Date | string = new Date()): Date {
  // 传「YYYY-MM」= 那一格的月初：和同一流程里已取定的 月份() 用同一格，月末零点前后不会一头 12 月一头 1 月
  if (typeof d === "string") {
    if (!/^\d{4}-\d{2}$/.test(d)) throw new Error(`月初of 只认 YYYY-MM：${d}`);
    return businessDayjs(`${d}-01`).toDate();
  }
  return businessDayjs(d).startOf("month").toDate();
}

/** 某个「YYYY-MM」的月初（业务时区）：超时转出 / 补跑按它跑的那个月算，跨月零点不能拿真实时间的月初 */
export function 月初of月(月: string): Date {
  return businessDayjs(`${月}-01`).startOf("month").toDate();
}
