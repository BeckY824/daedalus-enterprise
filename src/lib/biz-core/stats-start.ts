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
import { 不进统计, 仅记录用的, 历史分析的, 并条件 } from "@/lib/project-core/system-created";
import { 有规矩 } from "@/lib/house-rules";
import { 待认领条件 } from "@/lib/project-core/pending-claim";
import { 统计起算key, 起算时刻, 起算条件, 投入起算条件 } from "@/lib/biz-core/stats-start-pure";

export { 投入起算条件, 统计起算key, 统计起算参数, 带统计起算, 起算时刻, 起算在今天之后, 起算条件 } from "@/lib/biz-core/stats-start-pure";

/** 现在设的起算日（北京日期）；没设 / 存的不对 = null（不启用） */
export async function 读统计起算日(): Promise<string | null> {
  const v = await getSetting<unknown>(统计起算key);
  return typeof v === "string" && 起算时刻(v) ? v : null;
}

/** 起算日这一套只在企业版有（设置页试算等入口先判它） */
export const 起算功能开着 = (): boolean => 有规矩("看板");

export async function 投入起算条件读(): Promise<{ date: { gte: Date } } | undefined> {
  // 起算日只在企业版生效；不是企业版不截
  return 有规矩("看板") ? 投入起算条件(await 读统计起算日()) : undefined;
}

/** 同一个起算条件，给客户表用（客户按建档日 createdAt 截，228）；没设 / 不是企业版 = undefined */
export async function 统计起算客户条件(): Promise<Prisma.CustomerWhereInput | undefined> {
  return (await 统计起算条件()) as Prisma.CustomerWhereInput | undefined;
}

/**
 * 沟通数的起算条件，全系统一份（264-3）：挂了项目的沟通按项目建档日，没挂项目的按客户建档日。
 * 「沟通」「有效沟通」页签、首页 AI 沟通数、个人回顾、有效沟通一档（含超时转走）都用它；没设 = undefined
 */
export async function 统计起算沟通条件(): Promise<Prisma.FollowUpWhereInput | undefined> {
  const [项目, 客户] = await Promise.all([统计起算条件(), 统计起算客户条件()]);
  if (!项目 || !客户) return undefined;
  return { OR: [{ projectNode: { is: { project: 项目 } } }, { projectNode: { is: null }, customer: 客户 }] };
}

export async function 统计起算条件(): Promise<Prisma.ProjectWhereInput | undefined> {
  return 有规矩("看板") ? 起算条件(await 读统计起算日()) : undefined;
}

/**
 * 数据页「在跟」口径，全系统只有这一份（数据页取数 project-stats.ts、名单 ss=1 / stat=1、复盘「在跟项目」卡都调它，不再各抄一遍）：
 * - 范围：不进统计的（历史分析回填、仅记录用、历史导入隐藏）都不算；排待认领 = true 时待认领的整个排掉；
 * - 在跟：没结局、不在公海、不是仅记录用的；排待认领 = true 时再扣掉待认领的；
 * - 领走的历史：历史分析回填的、被人领走还在推的（没结局、不在公海、不是仅记录用），数据页算进「在跟」的各阶段和按人，范围里不含它们；
 * - 名单（按人）：名单列的项目 = 范围 ∪ 领走的历史；按人看（地址栏带 ownerId）时在推的待认领不算在那个人头上（数据页按人列另列「待认领」）。
 * - 渠道名单：渠道页点数字进来（stat=1）用，不含领走的历史（渠道页「总线索」不数历史分析）；复盘「在跟项目」卡用 stat=2 = 在跟口径(true).名单(false)。
 * 排待认领：数据页取数传 数据页按人排待认领（常量，现 false = 阶段分布含待认领）；复盘「在跟项目」卡传 true（卡上的数不含待认领，另有一格单列）。
 * 起算日（统计起算条件）、负责人范围、导入批次是各处另加的，这里不重复。
 */
export function 在跟口径(排待认领: boolean): {
  范围: Prisma.ProjectWhereInput;
  在跟: Prisma.ProjectWhereInput;
  领走的历史: Prisma.ProjectWhereInput;
  名单: (按人: boolean) => Prisma.ProjectWhereInput;
  /** 渠道页口径（stat=1）：范围 + 还在走的待认领排掉；渠道页总线索不数历史分析，领走的历史不在里面 */
  渠道名单: Prisma.ProjectWhereInput;
} {
  const 范围 = 并条件(不进统计, 排待认领 ? { NOT: 待认领条件() } : undefined);
  const 在跟: Prisma.ProjectWhereInput = { result: null, pooledAt: null, NOT: 排待认领 ? [仅记录用的, 待认领条件()] : 仅记录用的 };
  const 领走的历史 = 并条件(在跟, 历史分析的);
  const 在推待认领: Prisma.ProjectWhereInput = { AND: [{ result: null, pooledAt: null }, 待认领条件()] };
  return {
    范围,
    在跟,
    领走的历史,
    名单: (按人) => 并条件(
      { OR: [范围, 领走的历史] },
      按人 ? { NOT: 在推待认领 } : undefined,
    ),
    渠道名单: 并条件(范围, { NOT: 在推待认领 }),
  };
}

/** 复盘「在跟项目」卡的口径：卡上数字不含待认领（另有一格单列），链接带 stat=2（项目名单读 在跟口径(true).名单(false)）才对得上 */
export const 复盘在跟口径 = () => 在跟口径(true);

/** 名单套 ss=1 时和数据页同一口径：见 在跟口径（起算日本身另由 统计起算条件 给） */
export function 统计名单条件(按人: boolean, 排待认领 = false): Prisma.ProjectWhereInput {
  return 在跟口径(排待认领).名单(按人);
}
