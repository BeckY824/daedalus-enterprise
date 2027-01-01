/**
 * 企业版首页右侧的四张指标卡（10-29 首页改版 #10 / 待 2）：口径全在这一个文件里，会上要改哪张就改这里。
 * 这里只拼条件、算日子，不碰 prisma（界面、单测都能直接引）；取数在 home-cards-db.ts，项目页筛选在 list.ts，
 * 两边都用这里的条件，所以卡上的数和点进 /projects?f=… 看到的行是同一批。
 *
 * **首页摆哪四张只看 首页摆的卡 这一个常量**（10-29 定稿：本月新增、重点项目、暂未跟进、即将逾期）。
 * 换别的只改那一行：取数（数首页卡）只数摆着的卡，没摆的卡项目页 ?f=… 照样能筛。
 * 数谁的（10-29 定稿）：当前账号能看的那一圈——业务员只数自己的；老板 / 总管理员数全员；别的上级数自己 + 直属和间接下属。
 * 这一圈和复盘页「全部」是同一个（board-member.ts 的 看板的人 的 谁），卡上的数和项目页 ?f=… 都按它筛负责人。
 *
 * 卡（URL 参数 f 的值 → 卡名 → 口径）：
 *   month-new  本月新增   这个月（北京时间自然月，1 号 0 点起）新建的项目，不管现在是否还在推、有没有结局；
 *                          补零项目客户的脚本补建的（creatorId = 补建创建人或 importBatch = 补建批次，createdAt = 客户建档时间）不算新建（system-created.ts）
 *   key        重点项目   在推的项目里，项目自己的级别（Project.level，迁移 093，界面显示成星级）是 重点级别（S / A）的。
 *                          S 比 A 高一档，也算重点。不看客户级别；也不看项目标签（11-08 定标签和级别是两列、各自填，F-项目-14，标签另在 Project.projTag）
 *   no-follow  暂未跟进   在推的项目里，现负责人还没在这个项目上记过一条沟通的（挂在项目上、记录人是现负责人、没删的沟通一条都没有）。
 *                          11-18 审核 P1-1：建档的人（市场）向导里记的首条、换人之前原负责人记的，都不算现负责人跟进过——
 *                          卡按负责人数，员工读它是「我手上还没联系过的」。Prisma 比不了两张表的列，所以按负责人一路一路写（现负责人没记过沟通），
 *                          调用方要把这一圈负责人传进来（home-cards-db.ts 暂未跟进负责人们）。
 *                          例外（11-17）：补建的项目（老客户补的潜客培育）客户身上有过沟通就不算——导入的老客户沟通记在客户上、没挂项目，
 *                          补了项目不等于没人跟过。历史分析回填的（被人领走后还在推的）同样例外。别的项目照旧只看挂在项目上的沟通（客户名下另一个项目的沟通不算这个项目跟进过）
 *   due-soon   3 天内回公海（原叫即将逾期）  在推的线索 / 商机项目里，超时回收日在 即将逾期天数（3 天）以内的；
 *                          回收日和项目页「即将回收」标签同一套算法（timeout.ts 的 超时回收日），只是提前量从 1 天放到 3 天。
 *                          组织规则里「超时回收」没开 = 没有回收日 = 恒为 0
 *   month-won  本月赢单   这个月有一条「商机 → 订单」节点留痕的项目（ProjectNodeLog，和数据看板「转订单」同一口径）；不摆在首页，项目页能筛
 *
 * 「今日待办」不再是首页的卡（10-29 定稿）：今天 + 逾期的数只有一个，reminders-db.ts 的 数提醒——首页问候、左栏角标、Dock 都读它。
 *
 * 「在推」= 没结局、不在项目公海（active.ts 的 在推项目条件）。
 * 取数还是走带限定的 prisma（lib/team-scope.ts），上面那一圈是在它之上再按负责人筛（服务端兜底）。
 */
import { 未填签约日期条件, 项目订单落段 } from "./sign-date";
import type { Prisma } from "@/generated/prisma";
import { dayjs } from "@/lib/utils";
import type { 组织规则 } from "@/lib/project-core/org-rules";
import { 节点超时天数, 算回收起点的留痕, 超时回收在跑 } from "@/lib/project-core/timeout";
import { 同名们, type 阶段字典 } from "@/lib/project-core/stage-dict";
import { 不算补建, 补建的, 历史分析的, 仅记录用的 } from "@/lib/project-core/system-created";
import { 待认领条件 } from "@/lib/project-core/pending-claim";

const 有过沟通 = { followUps: { some: { deletedAt: null } } } satisfies Prisma.CustomerWhereInput;

/** 能当项目页筛选（/projects?f=…）的卡 */
export const 项目卡键们 = ["month-new", "key", "no-follow", "due-soon", "month-won", "no-sign-date"] as const;
export type 项目卡键 = (typeof 项目卡键们)[number];
/** 全部认得的卡（都是项目筛选） */
export const 首页卡键们 = 项目卡键们;
export type 首页卡键 = 项目卡键;

/** 首页右侧那一列摆哪几张、什么顺序。改主意只改这里（10-29 定稿） */
export const 首页摆的卡: readonly 首页卡键[] = ["month-new", "key", "no-follow", "due-soon"];

/**
 * 首页右侧那一整列指标卡此刻显不显示（12-07 用户：开始聊天之后右侧四个模块不显示，对话区占满）。
 * 当前这段对话有至少一条消息就收起，不分屏幕宽窄（原 HC-5「≥1340 不收」作废）；回到空的新对话再摆出来。
 * 只有驾驶舱（给了指标卡、不是右侧窄面板）才有这一列。
 */
export function 显示指标列({ 驾驶舱, 消息数 }: { 驾驶舱: boolean; 消息数: number }): boolean {
  return 驾驶舱 && 消息数 <= 0;
}

/**
 * 卡上的数字着什么色：soon 有数就标橙（还没过期、快要处理的），good 有数就标绿（正向 / 能直接动手的）；没写的只是个量。
 * 红色只留给已经过期的（10-30 交互审核），首页这几张都还没过期，所以没有红
 */
export const 首页卡色: Partial<Record<首页卡键, "good" | "soon">> = {
  "no-follow": "soon",
  "due-soon": "soon",
  "month-won": "good",
};

/** 摆着的卡各几个（home-cards-db.ts 的 数首页卡 给，首页右侧那一列画）；没摆的卡不数 */
export type 首页卡数 = Partial<Record<首页卡键, number>> & { 没读出来?: readonly 首页卡键[]; /** 启用了数据核算起始时间：截的那几张卡点进去带 ss=1（首页卡链接） */ 起算?: true };

/**
 * 按「数据核算起始时间」截的卡（T-0422；228 起 E-1372 定：设了以后全站不例外，首页也截）：建档在起算日之前的项目（3 天内回公海按客户建档日）不数，
 * 点进去的名单带 ss=1、和卡上数一致。「还没填签约日期的订单」（257）和本月赢单（暂按那句）也在列。没设起算日 = 全部原样
 */
export const 起算截的卡: readonly 首页卡键[] = ["month-new", "key", "no-follow", "due-soon", "month-won", "no-sign-date"];

/** 「重点项目」认的项目级别（Project.level，大写）：S、A 两档；项目标签（projTag）不算进来 */
export const 重点级别 = ["S", "A"] as const;

/** 「即将逾期」：回收日离今天还剩几天以内（含当天）。项目页「即将回收」标签是 1 天，这里放宽到 3 天 */
export const 即将逾期天数 = 3;

/** 卡名、项目页页头的「当前筛选」、卡下面那行口径小字；短 = 首页卡上的一行短句（完整口径进 ⓘ 浮层，12-07） */
export const 首页卡口径: Record<首页卡键, { 名: string; 说明: string; 短: string }> = {
  "month-new": { 名: "本月新增", 说明: "这个月新建的项目，含已结束", 短: "本月新建 · 含已结束" },
  key: { 名: "重点项目", 说明: `在推的项目里，项目级别是 ${重点级别.join(" / ")} 的`, 短: `${重点级别.join(" / ")} 级在推项目` },
  "no-follow": { 名: "暂未跟进", 说明: "在推的项目里，负责人自己还没在项目上记过一条沟通的", 短: "负责人还没记过沟通" },
  "due-soon": { 名: `${即将逾期天数} 天内回公海`, 说明: `${即将逾期天数} 天内、按客户数：今天起 ${即将逾期天数} 天内，再没有有效沟通就会进公海的客户；其中有的在客户列表里还标着「沉睡待定」；没开客户回收时首页不摆这张卡`, 短: `${即将逾期天数} 天内 · 按客户数` },
  "month-won": { 名: "本月赢单", 说明: "这个月签约的项目（按签约日期；没填的按进订单那天）。老订单没填签约日期的暂不在内，见「还没填签约日期的订单」", 短: "本月商机转订单" },
  "no-sign-date": { 名: "还没填签约日期的订单", 说明: "在订单阶段、没填签约日期、也没有进订单记录的项目；这几单现在没有算进业绩，填了签约日期就按那一天算", 短: "订单还没填签约日期" },
};

/** 项目页「3 天内回公海」筛选（f=due-soon，复盘页 / 回收提醒进来）仍是项目口径，名和说明单独给，不借首页卡那份（卡是按客户数） */
export const 项目页回收筛 = { 名: `${即将逾期天数} 天内回公海的项目`, 说明: `按项目数：按节点天数没跟进、${即将逾期天数} 天内会被收回的项目` };
export const 项目页卡口径 = (键: 首页卡键): { 名: string; 说明: string } => (键 === "due-soon" ? 项目页回收筛 : 首页卡口径[键]);

/** 点卡去哪：项目页带上这张卡的筛选（列表按同一圈人筛，行数 = 卡上的数） */
export function 首页卡链接(键: 首页卡键): string {
  // 3 天内回公海改按客户数（1215A-16）：去客户列表，带 recycleWithin（同 将回公海的客户们 的那一批）；范围放开到「我可见的」，圈由服务端按角色收
  if (键 === "due-soon") return `/customers?scope=visible&recycleWithin=${即将逾期天数}`;
  return `/projects?f=${键}`;
}

/** 启用了数据核算起始时间时的卡链接：截的卡带 ss=1（名单套同一个起算条件），别的卡原样（T-0422） */
export function 首页卡链接带起算(键: 首页卡键, 起算开?: boolean): string {
  const 链 = 首页卡链接(键);
  return 起算开 && 起算截的卡.includes(键) ? `${链}&ss=1` : 链;
}

/** 地址栏里的 f：认得的卡原样给回，乱传、传数组、传老的 today-todo 都当没筛 */
export function 认首页卡(v: unknown): 项目卡键 | "" {
  return typeof v === "string" && (项目卡键们 as readonly string[]).includes(v) ? (v as 项目卡键) : "";
}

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
const 会逾期的 = {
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
function 逾期线(规则: 组织规则, 字典: 阶段字典, 今: Date | string): { 起点: Date } | null {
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
 * 比 即将逾期粗筛 再紧一层的必要条件（11-10，代码体检 P3）：首页卡「即将逾期」、复盘「将回公海」只数不列的用。
 * 粗筛只卡建项目那天、且按所有节点里最短的天数卡，开了超时回收后几乎每个在推项目都过得去，首页每次加载都把它们连客户、最近留痕取回来算一遍。
 * 回收日 = 起 + 节点天数（下一步时间只提醒、不收回，11-18），起 = max(建项目, 最近一条留痕, 客户最近跟进, 起算日)（timeout.ts 超时回收日 / 计时起点），所以回收日落在 今 + N 天以内，必然是：
 *   - 建项目、最近留痕、客户最近跟进三样都不晚于 今 + N − 这个节点的天数（粗筛只卡了第一样、天数用的是全部节点里最短的）；
 *     从起算日算、按这个节点的天数都到不了 N 天以内的，这一路一个都不会有
 * 仍是必要条件，取回来照旧用 项目回收日 逐个算，数出来的和粗筛一样（tests/ent-due-soon-prefilter.test.ts 两种筛对拍）。
 * 项目列表 f=due-soon 仍用粗筛（首页卡条件）：那边取到 500 条为止，换筛会改它满 500 时列出来的东西
 */
export function 即将逾期紧筛(规则: 组织规则, 字典: 阶段字典, 今: Date | string = new Date()): Prisma.ProjectWhereInput | null {
  const 线 = 逾期线(规则, 字典, 今);
  if (!线) return null;
  const 今天 = dayjs(今).startOf("day");
  const 算 = 规则.超时回收.起算日 ? dayjs(规则.超时回收.起算日).startOf("day") : null;
  const 起算 = 算 && 算.isValid() ? 算 : null;
  const 按天数: Prisma.ProjectWhereInput[] = [];
  for (const { 节点, 天数 } of 按天数的几路(规则, 字典)) {
    // 天数不是正数（存坏了，规整时本来就拦）：这一路不另卡，和粗筛一样只卡建项目那天
    if (天数 <= 0) { 按天数.push({ node: 节点, createdAt: { lt: 线.起点 } }); continue; }
    // 起点最早也是起算日：从起算日算、按这个天数都到不了 N 天以内，这一路就一个都没有
    if (起算 && !即将逾期(起算.add(天数, "day").format("YYYY-MM-DD"), 今)) continue;
    const 起点早于 = 今天.add(即将逾期天数 - 天数 + 1, "day").toDate();
    按天数.push({
      node: 节点,
      createdAt: { lt: 起点早于 },
      // 最近跟进是售后回访撑起来的（E-318：回收起点不认售后回访，db.ts 回收认的最近跟进们）：lastFollowAt 晚了也可能快到期，放进来逐个算
      customer: { OR: [{ lastFollowAt: null }, { lastFollowAt: { lt: 起点早于 } }, { followUps: { some: { afterSale: true, deletedAt: null, occurredAt: { gte: 起点早于 } } } }] },
      // 超时自动转那行不重置起点（同 db.ts 补回收起点留痕），这里也不算，不然刚被轮转的会被筛掉漏数
      logs: { none: { at: { gte: 起点早于 }, ...算回收起点的留痕 } },
    });
  }
  if (!按天数.length) return { id: { in: [] } }; // 一路都没有 = 查不出东西；不套空的「或」（T-0985）
  return { ...会逾期的, OR: 按天数 };
}

/**
 * 按天数到期分几路：天数一样的节点一路，没单设天数的节点（按字典默认）一路。
 * 一个节点内贸、外贸两套天数不一样时取短的（项目按哪条线算要看项目和负责人，库里不分，取短的不会漏）；
 * 节点名连旧名一起认（同 节点超时天数）；两套都没有天数、字典也没有默认的节点不会被收，不在任何一路里
 */
function 按天数的几路(规则: 组织规则, 字典: 阶段字典): { 节点: Prisma.StringFilter; 天数: number }[] {
  const 设了的 = [...new Set([...Object.keys(规则.超时回收.节点天数), ...Object.keys(规则.超时回收.外贸节点天数 ?? {})].flatMap(同名们))];
  const 路 = new Map<number, string[]>();
  for (const n of 设了的) {
    const 两套 = [节点超时天数(规则, n, 字典), 节点超时天数(规则, n, 字典, "外贸")].filter((d): d is number => d !== null);
    if (!两套.length) continue;
    const 天数 = Math.min(...两套);
    路.set(天数, [...(路.get(天数) ?? []), n]);
  }
  const 出: { 节点: Prisma.StringFilter; 天数: number }[] = [...路].map(([天数, 节点]) => ({ 节点: { in: 节点 }, 天数 }));
  if (字典.默认超时天数) 出.push({ 节点: { notIn: 设了的 }, 天数: 字典.默认超时天数 });
  return 出;
}

/** 回收日在 即将逾期天数 以内（含今天、含已过的——已过的夜扫 / 打开页面时会先收走） */
export function 即将逾期(回收日: string | null, 今: Date | string = new Date()): boolean {
  if (!回收日) return false;
  return dayjs(回收日).diff(dayjs(今).startOf("day"), "day") <= 即将逾期天数;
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

/**
 * 上面那条的反面，一句 SQL 写法：在推项目里现负责人记过沟通的项目 id。名单分组要一次拿全（按负责人一路一路查，3000 客户要 200 毫秒以上），
 * 用「暂未跟进别的条件」取出项目再减掉这些。
 * CROSS JOIN 只为定先后（从在推项目起查，结果和 JOIN 一样）：写 JOIN 时 SQLite 从沟通表起扫全部沟通，每次进客户详情多十几毫秒。**改上面那条要一起改这里**（tests/ent-roster-group-same.test.ts 两边对拍）
 */
export const 现负责人记过沟通SQL = `SELECT DISTINCT fp."projectId" AS id FROM "Project" p
  CROSS JOIN "FollowUpProject" fp ON fp."projectId" = p."id"
  CROSS JOIN "FollowUp" f ON f."id" = fp."followUpId"
  WHERE p."result" IS NULL AND p."pooledAt" IS NULL AND f."ownerId" = p."ownerId" AND f."deletedAt" IS NULL`;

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
