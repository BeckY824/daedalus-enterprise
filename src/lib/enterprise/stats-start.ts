/**
 * 数据统计起算日（E-1107 第 4 题、E-1111 第 6 题，T-0220）：系统设置里系统管理员可改的一格。
 * 存北京日期（YYYY-MM-DD）；空 = 不启用，统计和没这一格时完全一样。**代码里不写死任何日期**，生效只靠这一格。
 *
 * 口径：项目建档日（createdAt，导入的是原表日期）在起算日（北京 00:00）之前的项目，只留存、不进数据页「数据」页签的统计
 * （阶段 / 节点 / 结局 / 公海 / 漏斗 / 线索瀑布 / 按人 / 新建 / 转商机 / 转订单 / 成功交付 / 顶部概况的在跟与回款）；起算日当天 00:00 起建档的计入。
 * 受影响与不改的入口清单见 PR 正文。纯函数，不连库，读库的在 读统计起算日。
 */
import type { Prisma } from "@/generated/prisma";
import { getSetting } from "@/lib/settings";
import { 北京日 } from "./cn-workday";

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

/** 现在设的起算日（北京日期）；没设 / 存的不对 = null（不启用） */
export async function 读统计起算日(): Promise<string | null> {
  const v = await getSetting<unknown>(统计起算key);
  return typeof v === "string" && 起算时刻(v) ? v : null;
}

/** 统计用的项目条件：建档在起算日之前的不进；没设 = undefined（不加条件，和原来一样） */
export function 起算条件(日: string | null): Prisma.ProjectWhereInput | undefined {
  const t = 日 ? 起算时刻(日) : null;
  return t ? { createdAt: { gte: t } } : undefined;
}

export async function 统计起算条件(): Promise<Prisma.ProjectWhereInput | undefined> {
  return 起算条件(await 读统计起算日());
}
