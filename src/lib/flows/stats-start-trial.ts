/**
 * 数据核算起始时间「试算」（228 第 6 条，E-1372）：设置页填了日期、还没保存时，列出按这个日期算之后各处的数（现在 → 以后）。
 * 只读：全是 count，不写任何东西；日期、时钟都是传进来的，代码里不写死日期。取条件走和全站同一个函数（stats-start-pure 的 起算条件），
 * 「现在」那一列用已保存的起算日、「以后」那一列用试算的日期，两列同一套条件、只差日期。
 */
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma";
import { 起算条件, 起算时刻 } from "@/lib/biz-core/stats-start-pure";
import { 在跟口径, 统计名单条件 } from "@/lib/biz-core/stats-start";
import { 并条件, 不进统计 } from "@/lib/project-core/system-created";
import { 首页卡条件, type 项目卡键 } from "@/lib/project-core/home-cards";
import { 将回公海的客户们 } from "@/lib/enterprise/home-cards-db"; import { 暂未跟进负责人们 } from "@/lib/biz-core/home-card-people";
import { 生效组织规则 } from "@/lib/project-core/org-rules-store";
import { 字典of } from "@/lib/project-core/stage-dict";

/** null = 这一项没开（客户回收没开），界面写「—」 */
export type 试算行 = { 名: string; 现在: number | null; 以后: number | null };

/** 日期不对 = null，调用方回「日期不对」 */
export async function 试算起算日(试算日: string, 已存日: string | null, 现在: Date = new Date()): Promise<试算行[] | null> {
  if (!起算时刻(试算日)) return null;
  const 两列 = async (名: string, 数: (起算: Prisma.ProjectWhereInput | undefined) => Promise<number | null>): Promise<试算行> => ({
    名, 现在: await 数(起算条件(已存日)), 以后: await 数(起算条件(试算日)),
  });
  const 项目 = (w: Prisma.ProjectWhereInput) => (起算: Prisma.ProjectWhereInput | undefined) => prisma.project.count({ where: 并条件(w, 起算) });
  const 客户 = (w: Prisma.CustomerWhereInput) => (起算: Prisma.ProjectWhereInput | undefined) => prisma.customer.count({ where: { AND: [w, ...(起算 ? [起算 as Prisma.CustomerWhereInput] : [])] } });
  // 首页卡（全员的圈）：条件走首页卡自己的那一个函数，和首页数卡、项目页点卡进去是同一句
  const 规则 = await 生效组织规则();
  // 只在企业版的设置页调用（入口先判企业版）
  const 字典 = 字典of(true);
  const 卡 = (键: 项目卡键, 负责人们?: readonly string[]) => 项目(首页卡条件(键, 规则, 字典, 现在, 负责人们));
  const 没跟进的人 = await 暂未跟进负责人们(undefined);
  return [
    await 两列("项目（数据页、渠道页的范围）", 项目(并条件(不进统计))),
    await 两列("复盘在跟项目", 项目(在跟口径(true).在跟)),
    await 两列("首页「本月新增」卡", 卡("month-new")),
    await 两列("首页「重点项目」卡", 卡("key")),
    await 两列("首页「暂未跟进」卡", 卡("no-follow", 没跟进的人)),
    // 3 天内回公海（客户数）：和首页卡、客户列表同一个函数 将回公海的客户们，只换起算条件；客户回收没开 = null（写「—」）
    await 两列("首页「3 天内回公海」卡", async (起算) => {
      const r = await 将回公海的客户们({ id: "", role: "ADMIN" }, 现在, { 起算客户: (起算 as Prisma.CustomerWhereInput | undefined) ?? null, 全员: true });
      return r.开 ? r.匹配.length : null;
    }),
    await 两列("本月赢单", 卡("month-won")),
    await 两列("订单阶段的项目（数据页阶段）", 项目(并条件(统计名单条件(false), { phase: "订单", result: null, pooledAt: null }))),
    await 两列("客户（不含公海，复盘客户分布）", 客户({ pool: { is: null } })),
    await 两列("未解决的卡点（卡点看板、复盘）", (起算) => prisma.entBlocker.count({ where: { status: { not: "已解决" }, ...(起算 ? { project: 起算 } : {}) } })),
  ];
}
