/**
 * 数据核算起始时间「试算」（228 第 6 条，E-1372）：设置页填了日期、还没保存时，列出按这个日期算之后各处的数（现在 → 以后）。
 * 只读：全是 count，不写任何东西；日期、时钟都是传进来的，代码里不写死日期。取条件走和全站同一个函数（stats-start-pure 的 起算条件），
 * 「现在」那一列用已保存的起算日、「以后」那一列用试算的日期，两列同一套条件、只差日期。
 */
import { prisma } from "@/lib/prisma";
import { dayjs } from "@/lib/utils";
import type { Prisma } from "@/generated/prisma";
import { 起算条件, 起算时刻 } from "./stats-start-pure";
import { 在跟口径 } from "./stats-start";
import { 并条件, 不进统计 } from "@/lib/project/system-created";

export type 试算行 = { 名: string; 现在: number; 以后: number };

/** 日期不对 = null，调用方回「日期不对」 */
export async function 试算起算日(试算日: string, 已存日: string | null, 现在: Date = new Date()): Promise<试算行[] | null> {
  if (!起算时刻(试算日)) return null;
  const 月初 = dayjs(现在).startOf("month").toDate();
  const 两列 = async (名: string, 数: (起算: Prisma.ProjectWhereInput | undefined) => Promise<number>): Promise<试算行> => ({
    名, 现在: await 数(起算条件(已存日)), 以后: await 数(起算条件(试算日)),
  });
  const 项目 = (w: Prisma.ProjectWhereInput) => (起算: Prisma.ProjectWhereInput | undefined) => prisma.project.count({ where: 并条件(w, 起算) });
  const 客户 = (w: Prisma.CustomerWhereInput) => (起算: Prisma.ProjectWhereInput | undefined) => prisma.customer.count({ where: { AND: [w, ...(起算 ? [起算 as Prisma.CustomerWhereInput] : [])] } });
  return [
    await 两列("项目（数据页、渠道页的范围）", 项目(并条件(不进统计))),
    await 两列("在跟项目（首页重点项目、复盘）", 项目(在跟口径(true).在跟)),
    await 两列("本月新建的项目（首页「本月新增」）", 项目({ createdAt: { gte: 月初 } })),
    await 两列("客户（不含公海，复盘客户分布）", 客户({ pool: { is: null } })),
    await 两列("未解决的卡点（卡点看板、复盘）", (起算) => prisma.entBlocker.count({ where: { status: { not: "已解决" }, ...(起算 ? { project: 起算 } : {}) } })),
  ];
}
