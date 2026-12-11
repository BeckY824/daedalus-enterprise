/**
 * 数据核算起始时间（E-1107 第 4 题、E-1111 第 6 题，T-0220）：系统设置里系统管理员可改的一格。
 * 存北京日期（YYYY-MM-DD）；空 = 不启用，统计和没这一格时完全一样。**代码里不写死任何日期**，生效只靠这一格。
 *
 * 口径：项目建档日（createdAt，导入的是原表日期）在起算日（北京 00:00）之前的项目，只留存、不进数据页「数据」页签的统计
 * （阶段 / 节点 / 结局 / 公海 / 漏斗 / 线索瀑布 / 按人 / 新建 / 转商机 / 转订单 / 成功交付 / 顶部概况的在跟与回款）；起算日当天 00:00 起建档的计入。
 * 受影响与不改的入口清单见 PR 正文。纯函数，不连库，读库的在 读统计起算日。
 */
import type { Prisma } from "@/generated/prisma";
import { getSetting } from "@/lib/settings";
import { 不进统计, 仅记录用的, 历史分析的, 并条件 } from "@/lib/project/system-created";
import { 待认领条件 } from "@/lib/project/pending-claim";
import { 统计起算key, 起算时刻, 起算条件 } from "./stats-start-pure";

export { 统计起算key, 统计起算参数, 带统计起算, 起算时刻, 起算在今天之后, 起算条件 } from "./stats-start-pure";

/** 现在设的起算日（北京日期）；没设 / 存的不对 = null（不启用） */
export async function 读统计起算日(): Promise<string | null> {
  const v = await getSetting<unknown>(统计起算key);
  return typeof v === "string" && 起算时刻(v) ? v : null;
}

export async function 统计起算条件(): Promise<Prisma.ProjectWhereInput | undefined> {
  return 起算条件(await 读统计起算日());
}

/**
 * 名单套 ss=1 时和数据页同一口径的项目条件（数据页 项目现在 的范围 + 在跟，project-stats.ts）：
 * 一、不进统计的（历史分析回填、仅记录用、历史导入隐藏）不列——数据页的阶段 / 结局 / 公海都不算它们；
 *    例外：历史分析回填的、被人领走还在推的（没结局、不在公海、不是仅记录用），数据页算进「在跟」的各阶段和按人，名单也列；
 * 二、按人看（地址栏带 ownerId）：待认领的在推项目不算在那个人头上（数据页按人那几列先扣掉，另列「待认领」），名单也不列。
 * 起算日本身的条件另由 统计起算条件 给，这里不重复。
 */
export function 统计名单条件(按人: boolean): Prisma.ProjectWhereInput {
  return 并条件(
    { OR: [不进统计, { ...历史分析的, result: null, pooledAt: null, NOT: 仅记录用的 }] },
    按人 ? { NOT: { AND: [{ result: null, pooledAt: null }, 待认领条件()] } } : undefined,
  );
}
