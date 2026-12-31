/**
 * 数据核算起始时间（E-1107 第 4 题、E-1111 第 6 题，T-0220）：系统设置里系统管理员可改的一格。
 * 存北京日期（YYYY-MM-DD）；空 = 不启用，统计和没这一格时完全一样。**代码里不写死任何日期**，生效只靠这一格。
 *
 * 口径：项目建档日（createdAt，导入的是原表日期）在起算日（北京 00:00）之前的项目，只留存、不进数据页「数据」页签的统计
 * （阶段 / 节点 / 结局 / 公海 / 漏斗 / 线索瀑布 / 按人 / 新建 / 转商机 / 转订单 / 成功交付 / 顶部概况的在跟与回款）；起算日当天 00:00 起建档的计入。
 * 受影响与不改的入口清单见 PR 正文。纯函数，不连库（客户端组件也引它）；读库的在 stats-start.ts。
 */
import type { Prisma } from "@/generated/prisma";
/** 北京日（与 cn-workday 的 北京日 同式；那份文件连着 settings / prisma，客户端组件不能引） */
const 北京日 = (t: Date): string => new Date(t.getTime() + 8 * 3_600_000).toISOString().slice(0, 10);

export const 统计起算key = "enterprise.stats.startFrom";

/** 北京日期（YYYY-MM-DD）→ 那天北京 00:00 的时刻；不是真有的日期 = null */
export function 起算时刻(日: unknown): Date | null {
  if (typeof 日 !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(日)) return null;
  const t = new Date(`${日}T00:00:00+08:00`);
  return Number.isNaN(t.getTime()) || 北京日(t) !== 日 ? null : t;
}

/** 起算日在「今天」（按传入时钟的北京日）之后：保存允许，但要提示到那天之前数据页统计都为 0。今天本身、过去 = false；坏日期 = false */
export function 起算在今天之后(日: string, 现在: Date): boolean {
  return !!起算时刻(日) && 日 > 北京日(现在);
}

/** 地址栏参数：数据页点数字进名单时带 ss=1，名单页套同一个起算条件（统计起算条件），名单条数 = 数据页那个数 */
export const 统计起算参数 = "ss";

/** 在站内链接上带 ss=1（只在已启用时由数据页调用）；没启用 = 原样 */
export function 带统计起算(href: string, 开?: boolean): string {
  if (!开) return href;
  return `${href}${href.includes("?") ? "&" : "?"}${统计起算参数}=1`;
}

/** 统计用的项目条件：建档在起算日之前的不进；没设 = undefined（不加条件，和原来一样） */
export function 起算条件(日: string | null): Prisma.ProjectWhereInput | undefined {
  const t = 日 ? 起算时刻(日) : null;
  return t ? { createdAt: { gte: t } } : undefined;
}

/** 渠道投入的起算条件：投入日期在起算日（北京 0 点）之前的不进；没设 = undefined（和原来一样）。投入表存整天，没有只记到月的 */
export function 投入起算条件(日: string | null): { date: { gte: Date } } | undefined {
  const t = 日 ? 起算时刻(日) : null;
  return t ? { date: { gte: t } } : undefined;
}

/**
 * 项目名单是不是「从汇总点开的」（数据页数字 / 首页卡 / 复盘概况格点进来）：这类名单照汇总的范围列（行数 = 汇总数，E-1220 第二条），
 * 点进去的项目不在范围内的出提示页。判定只看地址栏：dz=1（数据页链接统一带）、open=1 / stat=1|2|3 / ss=1（数据页老链接）、f=首页卡键。
 * 手改地址栏也能列出来，但每一行点进去仍走提示页；普通项目页 / 客户页 / 首页「我的待办」不带这些，照旧收窄。
 */
export function 汇总点开的名单(sp: { dz?: string; open?: string; stat?: string; ss?: string; f?: string } | null | undefined): boolean {
  if (!sp) return false;
  return sp.dz === "1" || sp.open === "1" || sp.open === "mine" || sp.stat === "1" || sp.stat === "2" || sp.stat === "3" || sp.ss === "1" || (typeof sp.f === "string" && 汇总卡键们.has(sp.f));
}
const 汇总卡键们: ReadonlySet<string> = new Set(["month-new", "key", "no-follow", "due-soon", "month-won", "no-sign-date"]);

/**
 * 关掉「从汇总点开的名单」标签要清的参数：数据页链接常常同时带 open / stat / ss，只清 dz 的话 汇总点开的名单 仍成立、照旧不收窄。
 * f 只清首页卡的键（「待分配新线索」那个不算汇总，留着）
 */
export function 去掉汇总标(当前: { f?: string }): { dz: string; open: string; stat: string; ss: string; f?: string } {
  return { dz: "", open: "", stat: "", ss: "", ...(当前.f && 汇总卡键们.has(当前.f) ? { f: "" } : {}) };
}

/** 在站内链接上带 dz=1（数据页 / 复盘概况点进项目名单用，见 汇总点开的名单） */
export function 带汇总标(href: string): string {
  return `${href}${href.includes("?") ? "&" : "?"}dz=1`;
}

/** 首页 AI 问数答话里说清口径：设了起算日 = 「；按数据核算起始时间 X 起算（建档在这天之前的项目 / 客户不计）」；没设 = 空串（不加一个字） */
export function 起算说明话(日: string | null): string {
  return 日 && 起算时刻(日) ? `；按数据核算起始时间 ${日} 起算（建档在这天之前的项目 / 客户不计）` : "";
}
