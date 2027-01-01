/**
 * 企业版首页四张指标卡的取数（口径在 home-cards.ts）。
 * 数谁的：看板的人（board-member.ts）给的那一圈 = 项目列表按负责人能看到的人（组织范围of）——最下级只自己，
 * 总管理 / 管理员全员，别的上级自己 + 实线下属整条链 + 虚线下属；没设业务角色谁都不数。
 * 11-01 起和复盘一样只按负责人数：市场「自己建的项目」那一圈（M-角色-03/04）不再算进首页卡，项目列表里照样看得到（只读）。
 * 在带限定的 prisma 之上再加这一圈的条件（首页卡范围），和点进 /projects?f=… 用的是同一个 prisma、同一组条件、同一圈人。
 * 项目卡一条 count；即将逾期要算回收日（起点取建项目、最近留痕、客户最近跟进三者最晚的），库里先按三样都够早筛一遍（即将逾期紧筛）再只读算日子要的几列。
 * 只数 首页摆的卡 里的，没摆的不查。
 */
import { 非别线项目条件 } from "@/lib/enterprise/pool-line-view";
import { 签约日期开着 } from "@/lib/project-core/sign-date-on";
import { prisma } from "@/lib/prisma";
import { 生效组织规则 } from "@/lib/project-core/org-rules-store";
import { 项目回收日, 算超时要的, 超时成员线, 补回收起点留痕 } from "./db";
import { 字典of } from "@/lib/project-core/stage-dict";
import type { 组织规则 } from "@/lib/project-core/org-rules";
import { 看板的人 } from "@/lib/biz-core/board-member";
import type { Prisma } from "@/generated/prisma";
import { 起算截的卡, 即将逾期, 即将逾期紧筛, 首页摆的卡, type 首页卡键, type 首页卡数 } from "./home-cards";
import { 首页卡条件, 在推, 即将逾期天数 } from "@/lib/project-core/home-cards";
import { 统计按未收窄范围算, 按名单收窄算 } from "@/lib/biz-core/coach-scope-stats";
import { 回收匹配们, type 回收匹配 } from "@/lib/agent/recycle-answer";
import { 客户id集合 } from "@/lib/search-keyword";
import { beijingDay } from "@/lib/business-clock";
import { 统计起算条件, 统计起算客户条件 } from "@/lib/enterprise/stats-start";
import { 批次条件, type 批次筛 } from "@/lib/project-core/import-batch";
import { 不进统计 } from "@/lib/project-core/system-created";
import { 订单落段, 未填签约日期条件 } from "@/lib/project-core/sign-date"; import { 签约圈, 签约取数, 签约算这些人的 } from "./sign-stats-db";

/** 卡和项目页按哪一圈负责人筛：undefined = 不另筛（老板 / 总管理员、或不是企业版） */
export async function 首页卡的人(user: { id: string; role: string }): Promise<readonly string[] | undefined> {
  return (await 看板的人(user)).谁;
}

/**
 * 卡和点卡进去的项目页按哪一圈筛（Prisma where）：undefined = 不另筛（总管理 / 管理员、或不是企业版）。
 * 负责人在 首页卡的人 里（同复盘，只按负责人）
 */
export async function 首页卡范围(user: { id: string; role: string }): Promise<Prisma.ProjectWhereInput | undefined> {
  const 谁 = await 首页卡的人(user);
  if (!谁) return undefined;
  return { ownerId: { in: [...谁] } };
}

/**
 * 暂未跟进按负责人一路一路数（home-cards.ts 现负责人没记过沟通）：圈里的人就是这一圈；
 * 不另筛（总管理 / 管理员，圈 = undefined）时取在推项目的全部负责人（走带限定的 prisma，看得到的才算）
 */
export async function 暂未跟进负责人们(圈的人: readonly string[] | undefined): Promise<string[]> {
  if (圈的人) return [...圈的人];
  return (await prisma.project.findMany({ where: 在推, distinct: ["ownerId"], select: { ownerId: true } })).map((p) => p.ownerId);
}

/** 库里先筛（即将逾期紧筛）出来的项目里，回收日真在 即将逾期天数 以内的 id（项目页 f=due-soon 也用它）；圈 = 首页卡范围（undefined = 不另筛） */
export async function 即将逾期的项目(规则: 组织规则, 今: Date = new Date(), 圈?: Prisma.ProjectWhereInput): Promise<string[]> {
  const 粗 = 即将逾期紧筛(规则, 字典of(true), 今);
  if (!粗) return [];
  const [们, 成员] = await Promise.all([prisma.project.findMany({ where: { AND: [粗, ...(圈 ? [圈] : [])] }, select: 算超时要的 }).then((x) => 补回收起点留痕(x, prisma, 今)), 超时成员线(规则)]);
  return 们.filter((p) => 即将逾期(项目回收日(规则, p, 成员), 今)).map((p) => p.id);
}

/**
 * 「3 天内回公海」按客户数（1215A-16，E-1309 一.3 选 A）：今天起 3 天内会进公海的客户，口径 = 客户列表「回收状态」那一格的「N 天后进公海」≤ 3
 * （待回收、没被暂缓、不在公海、不是市场成员名下、不在驻场暂缓，全由 三态标们 判，这里不另写一份；回收匹配们 是首页 AI「几天内回公海」也在用的那个函数）。
 * 圈 = 首页卡范围同一圈人，按客户负责人（销售 = 自己；销售管理 = 自己 + 下属；总管理 / 管理员不另筛）。
 * 客户回收（三态）没开：客户列表没有回收状态一列、也没有倒计时，这里 开 = false，首页卡写「—」，不数 0。
 * 客户列表点进来（/customers?recycleWithin=3）和首页卡都调这一个，条数一定相等。截断 = 待回收候选超过上限，数字至少这么多
 */
export async function 将回公海的客户们(user: { id: string; role: string }, 今: Date | string = new Date(), 选项: { 起算客户?: Prisma.CustomerWhereInput | null; 全员?: boolean } = {}): Promise<回收匹配> {
  // 选项只给设置页「试算」用：起算客户 给了（null = 不截）就用它、不读已存的；全员 = 不按人圈（试算列的是全员的数）。不给 = 和以前逐字一样
  const [谁, 起算] = await Promise.all([选项.全员 ? Promise.resolve(undefined) : 首页卡的人(user), 选项.起算客户 === undefined ? 统计起算客户条件() : Promise.resolve(选项.起算客户 ?? undefined)]);
  // 圈里是人（组织范围内的人数，不是客户数），逐个 equals 拼 OR，不用 in: 变量
  // 圈里一个人都没有（没业务角色 / 只在别人项目组里）= 谁的客户都不数：空 OR 放进 AND 会被 Prisma 当没有条件、变成全员，所以走 客户id集合([])
  const 圈where: Prisma.CustomerWhereInput = 谁 ? (谁.length ? { OR: 谁.map((id) => ({ salesOwnerId: id })) } : 客户id集合([])) : {};
  // 设了数据核算起始时间：客户按建档日截（和项目同一个取条件函数，客户表也有 createdAt）；没设 = where 逐字不变
  const where: Prisma.CustomerWhereInput = 起算 ? { AND: [圈where, 起算] } : 圈where;
  // 分批算完（每批 3000 位、最多 10 批），不像首页 AI 那样只核前 3000 位就截断：卡和列表不悄悄少算
  return 回收匹配们(where, 即将逾期天数, beijingDay(typeof 今 === "string" ? new Date(今) : 今), undefined, 10);
}

/** user = 当前登录的人（按他能看的那一圈数）；摆的 默认就是首页那一列，单测可以传别的 */
export const 数首页卡 = (...a: Parameters<typeof 数首页卡内>): ReturnType<typeof 数首页卡内> => 统计按未收窄范围算(() => 数首页卡内(...a));
async function 数首页卡内(user: { id: string; role: string }, 今: Date = new Date(), 摆的: readonly 首页卡键[] = 首页摆的卡, 挡?: Prisma.ProjectWhereInput): Promise<首页卡数> {
  const [规则, 谁, 起算] = await Promise.all([生效组织规则(), 首页卡的人(user), 统计起算条件()]);
  const 圈: Prisma.ProjectWhereInput | undefined = 谁 ? { ownerId: { in: [...谁] } } : undefined;
  const 字典 = 字典of(true);
  // 别线公海项目不数，和点卡进去的名单同一条（list.ts，T-1153）
  const 别 = await 非别线项目条件(user.id);
  const 数 = async (键: 首页卡键): Promise<number> => {
    if (键 === "due-soon") {
      // 这一张取数出错不拖垮整个首页：记日志、这张卡先没有数（写「—」），别的卡照常
      // 失败（-2）和客户回收没开（-1）分开：没开写「没开客户回收」，失败写「没读出来，刷新再试」
      const r = await 按名单收窄算(() => 将回公海的客户们(user, 今)).catch((e) => { console.error("[首页卡] 3 天内回公海取数出错，这张卡先不显示数", e); return null; });
      return r === null ? -2 : r.开 ? r.匹配.length : -1;
    }
    const 负责人们 = 键 === "no-follow" ? await 暂未跟进负责人们(谁) : undefined;
    // 卡的条件和圈里都可能有 OR，放进 AND 不打架
    // 本月赢单按签约那天的负责人圈（T-1487），转走看不到的也数
    const 签 = 签约取数(键 === "month-won" && !!谁);
    const 这圈 = 键 === "month-won" && 谁 ? 签约圈(谁) : 圈;
    return 签.库.project.count({ where: { AND: [首页卡条件(键, 规则, 字典, 今, 负责人们), 签.没删, ...(这圈 ? [这圈] : []), ...(起算 && 起算截的卡.includes(键) ? [起算] : []), ...(挡 ? [挡] : []), ...(别 ? [别] : [])] } });
  };
  const 数们 = await Promise.all(摆的.map(数));
  // -1 = 客户回收没开、-2 = 取数出错：都没有数（首页写「—」），不放进数里；出错的键另记在 没读出来，首页据此写「没读出来，刷新再试」
  const 数里 = Object.fromEntries(摆的.flatMap((键, i): [首页卡键, number][] => (数们[i] < 0 ? [] : [[键, 数们[i]]])));
  const 没读出来 = 摆的.filter((_, i) => 数们[i] === -2);
  const 带起算 = 起算 ? { 起算: true as const } : {};
  return 没读出来.length ? { ...数里, ...带起算, 没读出来 } : { ...数里, ...带起算 };
}

/** 「其中 N 单还没填签约日期」的 N：按本人可见范围，和项目页 ?f=no-sign-date 的名单条数同一个条件同一圈人（210） */
export async function 数未填签约日期(user: { id: string; role: string }, 今: Date = new Date(), 挡?: Prisma.ProjectWhereInput): Promise<number> {
  return (await 数首页卡(user, 今, ["no-sign-date"], 挡))["no-sign-date"] ?? 0;
}

/**
 * 232：没填签约日期的两类数（数据页、项目页本月赢单筛选头说明用）：
 *   暂按：这一段 / 本月赢单里，有「商机→订单」留痕、没填签约日期的（业绩按进订单那天算）；
 *   没算：在订单、没填、也没有进订单记录的（业绩没数，= 数未填签约日期 的 N 但按页面选的人和批次）。
 * 人 = 页面选的人 / 一圈人（不给 = 本人可见的那一圈）；批 = 页面选的导入批次。
 */
export async function 数没填签约两类(user: { id: string; role: string }, o: { 人?: string | readonly string[]; 批?: 批次筛 | null; 段?: { gte: Date; lte: Date }; 本月赢单?: Date; /** 按不按起算日截；不给 = 截（数据页）。项目页本月赢单跟名单的 sp.ss（269） */ 按起算?: boolean }): Promise<{ 暂按: number; 没算: number }> {
  return 统计按未收窄范围算(async () => {
    const 人 = o.人 ?? (await 首页卡的人(user));
    // 257-1：圈里一个人都没有（空数组）= 谁的都不数；OR:[] 放进 AND 会被 Prisma 当没有条件、数成看得到的全部
    if (typeof 人 !== "string" && 人 !== undefined && 人.length === 0) return { 暂按: 0, 没算: 0 };
    // 257-2：设了数据核算起始时间，两类都按建档日截（和点开的名单带 ss=1 同一个条件）；没设 = undefined、逐字不变
    const 起算 = o.按起算 === false ? undefined : await 统计起算条件();
    const 圈: Prisma.ProjectWhereInput[] = 人 === undefined ? [] : [typeof 人 === "string" ? { ownerId: 人 } : { OR: [...人].map((id) => ({ ownerId: id })) }];
    const 批 = 批次条件(o.批);
    const 别 = await 非别线项目条件(user.id);
    const 别的 = [...(批 ? [批] : []), ...(起算 ? [起算] : []), ...(别 ? [别] : [])];
    const 共 = [...圈, ...别的];
    // 暂按的是签约业绩：和转订单 / 本月赢单名单同一圈（T-1487）。数据页那支转走看不到的也数；名单那支只数列得出来的
    const 签 = 签约取数(人 !== undefined && !o.本月赢单);
    // 选了人 / 一圈人时数据页「转订单」不数公海里的，数据页那支暂按也不数（保持 暂按 ≤ 转订单）；没选人（总管理看全部）不加。
    // 274-2：项目页本月赢单那支不加——名单本来就含公海里的，暂按要等于名单里没填的行数
    const 签约的: Prisma.ProjectWhereInput[] = 人 === undefined ? [] : [o.本月赢单 ? 签约圈(人) : 签约算这些人的(人)];
    const 暂按条件: Prisma.ProjectWhereInput = o.本月赢单
      ? { AND: [首页卡条件("month-won", await 生效组织规则(), 字典of(签约日期开着()), o.本月赢单), { signDate: null }, ...签约的, ...别的] }
      : { phase: "订单", signDate: null, logs: { some: { kind: "node", fromPhase: "商机", toPhase: "订单", ...(o.段 ? 订单落段(o.段) : {}) } }, AND: [...不进统计.AND, 签.没删, ...签约的, ...别的] };
    const [暂按, 没算] = await Promise.all([签.库.project.count({ where: 暂按条件 }), prisma.project.count({ where: { AND: [未填签约日期条件, ...共] } })]);
    return { 暂按, 没算 };
  });
}
