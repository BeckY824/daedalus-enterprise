/** 从 lib/project/home-cards 拆出来、企业版也要用的那几个：只靠底层，说明见原文件 */
import { 未填签约日期条件, 项目订单落段 } from "@/lib/project-core/sign-date";
import type { Prisma } from "@/generated/prisma";
import { dayjs } from "@/lib/utils";
import type { 组织规则 } from "@/lib/project-core/org-rules";
import { 节点超时天数, 超时回收在跑 } from "@/lib/project-core/timeout";
import type { 阶段字典 } from "@/lib/project-core/stage-dict";
import { 不算补建, 补建的, 历史分析的, 仅记录用的 } from "@/lib/project-core/system-created";
import { 待认领条件 } from "@/lib/project-core/pending-claim";

const 有过沟通 = { followUps: { some: { deletedAt: null } } } satisfies Prisma.CustomerWhereInput;

/** 能当项目页筛选（/projects?f=…）的卡 */
export export const 项目卡键们 = ["month-new", "key", "no-follow", "due-soon", "month-won", "no-sign-date"] as const;

export export type 项目卡键 = (typeof 项目卡键们)[number];

/** 「重点项目」认的项目级别（Project.level，大写）：S、A 两档；项目标签（projTag）不算进来 */
export export const 重点级别 = ["S", "A"] as const;

/** 「即将逾期」：回收日离今天还剩几天以内（含当天）。项目页「即将回收」标签是 1 天，这里放宽到 3 天 */
export export const 即将逾期天数 = 3;

/** 本月起止（北京时间）：[起, 止) */
export function 本月起止(今: Date | string = new Date()): { 起: Date; 止: Date } {
  const 月初 = dayjs(今).startOf("month");
  return { 起: 月初.toDate(), 止: 月初.add(1, "month").toDate() };
}

export const 在推 = { result: null, pooledAt: null } satisfies Prisma.ProjectWhereInput;

/**
 * 「即将逾期」库里先粗筛：回收日 = 起点 + 节点天数（下一步时间只提醒、不收回，11-18），起点不早于建项目那天，
 * 所以回收日落在 今 + N 天以内，必然是「建项目不晚于 今 + N − 最短节点天数」。
 * 这是必要条件，不是充分条件——剩下的在 JS 里用 项目回收日 逐个算。超时回收没开 = null（一个都不会有）
 */
export function 即将逾期粗筛(规则: 组织规则, 字典: 阶段字典, 今: Date | string = new Date()): Prisma.ProjectWhereInput | null {
  const 线 = 逾期线(规则, 字典, 今);
  return 线 && { ...会逾期的, createdAt: { lt: 线.起点 } };
}

/** 两种筛共用的底：在推的线索 / 商机、客户不在客户公海、不在验证中 */
export const 会逾期的 = {
  ...在推,
  phase: { in: ["线索", "商机"] },
  customer: { pool: { is: null } },
  // 验证中（等复核 / 等销售……）的线索不收回，也就不算 3 天内回公海（X-78，和 lib/project/db.ts 验证中不收 同一条；只有企业版有验证行）
  NOT: { entLeadVerify: { is: { pending: { not: null } } } },
} satisfies Prisma.ProjectWhereInput;

/**
 * 粗筛的线：建项目早于哪一刻才可能按天数到期（按全部节点里最短的天数）。
 * 超时回收没开、一个天数都没有 = null
 */
export function 逾期线(规则: 组织规则, 字典: 阶段字典, 今: Date | string): { 起点: Date } | null {
  if (!超时回收在跑(规则)) return null;
  // 外贸那套单设的天数（C7）也算进最短，不然外贸项目时长更短时会被粗筛漏掉
  const 天数们 = [
    ...Object.keys(规则.超时回收.节点天数).map((n) => 节点超时天数(规则, n, 字典)),
    ...Object.keys(规则.超时回收.外贸节点天数 ?? {}).map((n) => 节点超时天数(规则, n, 字典, "外贸")),
    字典.默认超时天数,
  ].filter((d): d is number => !!d && d > 0);
  if (!天数们.length) return null;
  const 最短 = Math.min(...天数们);
  const 今天 = dayjs(今).startOf("day");
  return { 起点: 今天.add(即将逾期天数 - 最短 + 1, "day").toDate() };
}

/**
 * 每张卡在库里的条件。即将逾期给的是粗筛（还要再用 即将逾期 过一遍）；
 * 超时回收没开时给一个查不出东西的条件，卡上是 0、项目页是空列表
 */
/**
 * 现负责人没在项目上记过沟通（暂未跟进的主体）：负责人们 = 要数的那一圈负责人，每人一路 ownerId = 他 且项目上没有他记的、没删的沟通。
 * 一个人都没有 = 查不出东西
 */
export function 现负责人没记过沟通(负责人们: readonly string[]): Prisma.ProjectWhereInput {
  const 们 = [...new Set(负责人们)];
  if (!们.length) return { id: { in: [] } };
  return { OR: 们.map((o) => ({ ownerId: o, followUps: { none: { followUp: { ownerId: o, deletedAt: null } } } })) };
}

/** 暂未跟进里除「现负责人没记过沟通」以外的条件 */
export function 暂未跟进别的条件() {
  // 补建的、历史分析回填的（客户身上就是那批旧沟通）：客户有过沟通就不算没跟进。分两条 NOT 写，历史分析的 用 null 安全的写法
  return { ...在推, NOT: [{ ...补建的, customer: 有过沟通 }, { ...历史分析的, customer: 有过沟通 }, 仅记录用的, 待认领条件()] } satisfies Prisma.ProjectWhereInput;
}

/**
 * 负责人们：只有 no-follow 用（现负责人没记过沟通），不传就抛——这张卡不知道数谁就数不对。
 * 别的卡不看它
 */
export function 首页卡条件(键: 项目卡键, 规则: 组织规则, 字典: 阶段字典, 今: Date | string = new Date(), 负责人们?: readonly string[]): Prisma.ProjectWhereInput {
  switch (键) {
    case "month-new": {
      const { 起, 止 } = 本月起止(今);
      return { createdAt: { gte: 起, lt: 止 }, ...不算补建 };
    }
    case "key":
      // 仅记录用的（X-147，还停在潜客培育）不算在推：重点、暂未跟进都不数它；本月新增走 不算补建（已含）、3 天内回公海按 超时回收日（默认不收它）
      return { ...在推, level: { in: [...重点级别] }, NOT: 仅记录用的 };
    case "no-follow":
      if (!负责人们) throw new Error("暂未跟进要传这一圈负责人（首页卡条件 第 5 个参数）");
      return { ...暂未跟进别的条件(), AND: [现负责人没记过沟通(负责人们)] };
    case "due-soon":
      return 即将逾期粗筛(规则, 字典, 今) ?? { id: { in: [] } };
    case "no-sign-date": return 未填签约日期条件;
    case "month-won": {
      const { 起, 止 } = 本月起止(今);
      return 项目订单落段({ gte: 起, lt: 止 }); // 188：本月赢单 = 签约日期落在本月的（没填的按第一次进订单那天）
    }
  }
}
