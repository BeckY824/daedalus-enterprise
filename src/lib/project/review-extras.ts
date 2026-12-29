import type { Prisma } from "@/generated/prisma";
import type { 分布条 } from "@/lib/stat-types";
import { 排原因行 } from "@/lib/project/blocker-rules";
import { 原到账编号 } from "./finance-board/origin-no";
import { 已取消项目 } from "./finance-board/states";
import type { 已退款 } from "./payment-pct";
import type { 组织规则 } from "./org-rules";
import { 节点超时天数, 超时回收在跑 } from "./timeout";
import { 本套名, type 阶段字典 } from "./stage-dict";

/**
 * 复盘页（企业版按项目）11-01 版式融合后多出来的几块：任务页签下的「回收提醒」、沟通页签旁的「还没沟通过的项目」、
 * 卡点页签和数据页签的「卡点分布」、数据页签「现在」最上面那排 KPI 和「超时预警」。
 * 这里只算、只拼条件，不碰库（单测直接引）；取数在 review-extras-db.ts。
 *
 * 看谁的：同复盘页其他块，范围 = 看板的人 给的那一圈（只看了某个人 = 他；老板、总管理员 = 不限），按项目负责人筛。
 * 口径都借现成的：回收日 = timeout.ts 的 超时回收日，「3 天内」= home-cards.ts 的 即将逾期；
 * 还没沟通过 = 首页「暂未跟进」卡（在推、一条沟通都没挂）；卡点范围 = 卡点看板那一圈（blocker.ts 卡点看板范围，不另起炉灶）。
 */

/** 范围 → 项目负责人条件；不限人 = undefined */
export function 负责人条件(范围: string | readonly string[] | undefined): Prisma.ProjectWhereInput | undefined {
  if (范围 === undefined) return undefined;
  return { ownerId: typeof 范围 === "string" ? 范围 : { in: [...范围] } };
}

/** 回收提醒：线索、商机每个节点一条（节点天数从组织规则读，企业版没设的按字典默认）；数 = 这一圈里 3 天内要回公海的项目 */
export type 回收条 = { 阶段: "线索" | "商机"; 节点: string; 天数: number; 数: number };
export type 回收提醒 = { 开: boolean; 条: 回收条[]; 总数: number; 接管?: true };
/** 超时回收开着、但被客户回收（三态）接管时界面说的话（timeout.ts 超时回收在跑） */
export const 超时回收被接管话 = "组织规则里超时回收开着，但被「客户回收」接管：项目不按节点天数收回，客户到期整位进公海。";

export function 回收条们(规则: 组织规则, 字典: 阶段字典, 各节点数: ReadonlyMap<string, number>): 回收提醒 {
  if (!超时回收在跑(规则)) return { 开: false, 条: [], 总数: 0, ...(规则.超时回收.开 ? { 接管: true as const } : {}) };
  const 条: 回收条[] = [];
  for (const 阶段 of ["线索", "商机"] as const)
    for (const 节点 of 字典.节点们[阶段]) {
      const 天数 = 节点超时天数(规则, 节点, 字典);
      if (天数) 条.push({ 阶段, 节点, 天数, 数: 各节点数.get(节点) ?? 0 });
    }
  // 节点改过名、存着旧名的项目：并到本套名下；字典里已经没有的节点不摆条，但算进总数
  let 总数 = 0;
  for (const n of 各节点数.values()) 总数 += n;
  return { 开: true, 条, 总数 };
}

/** 一组项目按节点数（节点按本套名并） */
export function 按节点数(们: readonly { node: string }[], 字典: 阶段字典): Map<string, number> {
  const m = new Map<string, number>();
  for (const p of 们) {
    const n = 本套名(p.node, 字典);
    m.set(n, (m.get(n) ?? 0) + 1);
  }
  return m;
}

/** 超时预警的一行（数据页签）：3 天内回公海的项目，回收日早的在前 */
export type 预警行 = { id: string; 名: string; 节点: string; 负责人: string; 回收日: string;
  /** 项目阶段（线索 / 商机）：复盘「回收提醒」展开后原地记沟通要交（记项目沟通Action 的 阶段），PR5b ov.recycle */
  阶段?: string;
  /** 点这一行去哪：项目页会跳去的最终地址（lib/project/customer-detail-direct.ts 项目链接们）；没给 = /projects/<id>，项目页自己判 */
  项目去?: string; };
export const 预警最多 = 8;

/** 还没沟通过的项目（沟通页签旁）：首页「暂未跟进」同口径，最近建的在前，最多 5 个 + 总数 */
export type 缺沟通行 = { id: string; 名: string; 客户: string; 节点: string; 负责人: string; 建于: string;
  /** 点这一行去哪：项目页会跳去的最终地址（lib/project/customer-detail-direct.ts 项目链接们）；没给 = /projects/<id>，项目页自己判 */
  项目去?: string; };
export type 缺沟通 = { 总数: number; 行: 缺沟通行[] };
export const 缺沟通最多 = 5;

/** 卡点分布：按阻碍原因（T-0081：「按主体」列装的是原因；多的在前，没填 / 未分类放最后）+ 按状态 */
export type 卡点分布 = { 总数: number; 按主体: { 主体: string; 数: number }[]; 按状态: { 状态: string; 数: number }[] };
export const 卡点状态序 = ["待接受", "处理中", "已解决"] as const;

export function 排卡点分布(
  主体们: readonly { obstacle: string; _count: { _all: number } }[],
  状态们: readonly { status: string; _count: { _all: number } }[],
): 卡点分布 {
  const 主体 = new Map<string, number>();
  for (const g of 主体们) {
    const k = g.obstacle.trim() || "没填";
    主体.set(k, (主体.get(k) ?? 0) + g._count._all);
  }
  // 排序规则在 blocker-rules.ts 排原因行（卡点页「按原因」同一处）
  const 按主体 = 排原因行([...主体].map(([k, 数]) => ({ 名: k, 数 }))).map((x) => ({ 主体: x.名, 数: x.数 }));
  const 状态 = new Map(状态们.map((g) => [g.status, g._count._all]));
  const 序 = [...卡点状态序, ...[...状态.keys()].filter((s) => !(卡点状态序 as readonly string[]).includes(s))];
  const 按状态 = 序.flatMap((s) => (状态.get(s) ? [{ 状态: s, 数: 状态.get(s)! }] : []));
  return { 总数: 状态们.reduce((s, g) => s + g._count._all, 0), 按主体, 按状态 };
}

/** 数据页签「现在」最上面那排 */
export type 复盘概况 = {
  /** 在推的项目（没结局、不在公海） */
  在跟: number;
  /** 待认领（pending-claim.ts）：11-17 补建批次里没人接手的在推项目，不算在「在跟」里，单列看得见；老数据没有这一项 = 0 */
  待认领?: number;
  /** 逾期的任务 + 跟进计划（同任务页签「逾期」卡） */
  逾期任务: number;
  /** 未解决卡点（待接受 + 处理中，同卡点看板那一圈） */
  未解决卡点: number;
  /** 已回款：这一圈项目上记的回款，只合本位币 */
  已回款: number;
  /** 待回款：合同金额 − 已回款（本位币的合同；不催回款的单不算，见 不催回款），不到 0 记 0 */
  待回款: number;
  /** 别的币种的回款或合同有几个项目（只提示，不折算） */
  外币项目: number;
  /** 金额第二刀 C：「财务管理」开着时才有——已回款里的外币按各笔款到日汇率折过；无率笔数 = 没有汇率、没算进去的外币回款笔数 */
  回款折算?: true;
  无率笔数?: number;
  /** 已回款里减过已确认的退款（悬停要说明） */
  减了退款?: true;
  /** 到账要财务确认时：已回款里也有还没确认的（悬停要说明，和财务总览的「已收」不是一个数） */
  含没确认的?: true;
  /** 3 天内回公海（同首页卡口径，按这一圈负责人数）；超时回收没开 = null */
  将回公海: number | null;
  /** 超时回收开着但被客户回收接管（此时 将回公海 = null） */
  回收接管?: true;
};

/** 不算待回款的单：没成的项目合同不会再回款——线索流失，或已取消（丢单、纠纷取消、作废） */
export const 不催回款 = (p: { result: string | null; exceptionCategoryId?: string | null }): boolean =>
  p.result === "线索流失" || 已取消项目({ result: p.result, exceptionCategoryId: p.exceptionCategoryId ?? null });

export function 算回款(
  们: readonly {
    contractAmount: number | null;
    contractCurrency: string | null;
    /** 项目币种：合同没写币种时按它（同项目页） */
    currency?: string | null;
    result: string | null;
    /** 异常类别：分出纠纷取消、作废 */
    exceptionCategoryId?: string | null;
    entPayments: readonly { id?: string; currency: string; amount: number; fxRate?: number | null }[];
    /** 已确认的退款（财务板块开着才传）：只从已回款里减，待回款不动 */
    entRefunds?: readonly 已退款[];
    /** 多合同开着时合同合计里别的币种（金额第二刀 G）：本位币那份也要算待回款；关着没有 */
    别币?: readonly { 币种: string; 数: number }[];
  }[],
  本位币: string,
  /** 金额第二刀 C：「财务管理」开着且本位币是 CNY 时传 true：外币回款按各笔自己的汇率折进已回款，没有汇率的不进（数在 无率笔数）。不传 = 和以前完全一样 */
  折算 = false,
): { 已回款: number; 待回款: number; 外币项目: number; 无率笔数?: number; 减了退款?: true } {
  let 减了退款 = false;
  let 已回款 = 0;
  let 待回款 = 0;
  let 外币项目 = 0;
  let 无率笔数 = 0;
  for (const p of 们) {
    let 本币回 = p.entPayments.filter((x) => x.currency === 本位币).reduce((s, x) => s + x.amount, 0);
    let 冲待回 = 本币回;
    let 无率 = 0;
    const 合同币 = p.contractCurrency ?? p.currency ?? 本位币;
    if (折算 && 本位币 === "CNY") {
      // 外币回款先冲同币种的合同（美元合同的待回款由美元回款冲，不动人民币待回款）；项目里没有那个币种的合同时，才折人民币去冲主币种。没有汇率的不折、不冲，数在 无率笔数
      const 有合同币 = new Set<string>();
      if (p.contractAmount) 有合同币.add(合同币);
      for (const b of p.别币 ?? []) if (b.数 > 0) 有合同币.add(b.币种);
      for (const x of p.entPayments) {
        if (x.currency === 本位币) continue;
        if (typeof x.fxRate === "number" && x.fxRate > 0) {
          本币回 += x.amount * x.fxRate;
          if (!有合同币.has(x.currency)) 冲待回 += x.amount * x.fxRate;
        } else 无率++;
      }
      无率笔数 += 无率;
    } else 冲待回 = 本币回;
    const 有外币 = (折算 && 本位币 === "CNY" ? 无率 > 0 : p.entPayments.some((x) => x.currency !== 本位币)) || (!!p.contractAmount && 合同币 !== 本位币) || (p.别币 ?? []).some((b) => b.币种 !== 本位币 && b.数 > 0);
    if (有外币) 外币项目++;
    // 退款：外币按原到账那笔的汇率减；没算进已回款的（外币不折算 / 没汇率）也不减。待回款不动（纠纷取消全退不能变回待回款）
    let 退 = 0;
    for (const r of p.entRefunds ?? []) {
      const 原率 = p.entPayments.find((x) => x.id === 原到账编号(r.paymentId))?.fxRate;
      if (r.currency === 本位币) 退 += r.amount;
      else if (折算 && 本位币 === "CNY" && typeof 原率 === "number" && 原率 > 0) 退 += r.amount * 原率;
    }
    if (退) 减了退款 = true;
    已回款 += 本币回 - 退;
    const 本币合同 = (p.contractAmount && 合同币 === 本位币 ? p.contractAmount : 0) + (p.别币 ?? []).filter((b) => b.币种 === 本位币).reduce((s, b) => s + b.数, 0);
    if (本币合同 && !不催回款(p))
      待回款 += Math.max(0, 本币合同 - 冲待回);
  }
  if (减了退款) 已回款 = Math.round(已回款 * 100) / 100;
  const 退记 = 减了退款 ? { 减了退款: true as const } : {};
  return 折算 && 本位币 === "CNY" ? { 已回款: Math.round(已回款 * 100) / 100, 待回款: Math.round(待回款 * 100) / 100, 外币项目, 无率笔数, ...退记 } : { 已回款, 待回款, 外币项目, ...退记 };
}

/**
 * 客户分布（11-03 客户反馈：复盘数据页最下方加客户分布图；同日又要「像地图那种的呈现」）：这一圈负责的客户（不含公海、回收站）按国家、按业务线数。
 * 按国家给两份，都出自同一次 groupBy：
 *   - 按国家：地图旁的榜单用。前 8 个照摆，其余并成「其他」；没填的不在里面，单写一行「未填国家 N 个」（未填国家）
 *   - 全部国家：地图用。不截断、不含没填的
 * 业务线没填的仍单列、排最后
 */
export type { 分布条 };
export type 客户分布 = { 总数: number; 按国家: 分布条[]; 全部国家: 分布条[]; 未填国家: number; 按业务线: 分布条[] };
export const 国家最多 = 9;

/** 名字去空格后合并同名，多的在前、同数按拼音；空的（null、全空格）另数 */
function 数一列(们: readonly { 键: string | null; 数: number }[]): { 有: 分布条[]; 空: number } {
  const 计 = new Map<string, number>();
  let 空 = 0;
  for (const g of 们) {
    const k = g.键?.trim();
    if (k) 计.set(k, (计.get(k) ?? 0) + g.数);
    else 空 += g.数;
  }
  return { 有: [...计].map(([名, 数]) => ({ 名, 数 })).sort((a, b) => b.数 - a.数 || a.名.localeCompare(b.名, "zh")), 空 };
}

function 排一列({ 有, 空 }: { 有: 分布条[]; 空: number }, 没填: string | null, 最多 = Infinity): 分布条[] {
  const 前 = 有.length > 最多 ? [...有.slice(0, 最多 - 1), { 名: "其他", 数: 有.slice(最多 - 1).reduce((s, x) => s + x.数, 0) }] : 有;
  return 空 && 没填 ? [...前, { 名: 没填, 数: 空 }] : 前;
}

export function 排客户分布(
  国家们: readonly { addrCountry: string | null; _count: { _all: number } }[],
  线们: readonly { bizLine: string | null; _count: { _all: number } }[],
): 客户分布 {
  const 国 = 数一列(国家们.map((g) => ({ 键: g.addrCountry, 数: g._count._all })));
  return {
    总数: 国家们.reduce((s, g) => s + g._count._all, 0),
    按国家: 排一列(国, null, 国家最多),
    全部国家: 国.有,
    未填国家: 国.空,
    按业务线: 排一列(数一列(线们.map((g) => ({ 键: g.bizLine, 数: g._count._all }))), "未填业务线"),
  };
}

/** 数据页签「按负责人」表的「超时未跟」列（UI-03 2-一-3c）：超时未跟进的项目（reply-overdue 我超时未跟进的 判定）按负责人数 */
export function 按负责人数(项目们: readonly { ownerId: string }[]): Record<string, number> {
  const 数: Record<string, number> = {};
  for (const p of 项目们) 数[p.ownerId] = (数[p.ownerId] ?? 0) + 1;
  return 数;
}
/** 两列异常数：逾期 = 每人逾期几条任务；超时 = 每人几个超时未跟进的（「超时自动转」没开 = null） */
export type 按人异常 = { 逾期: Record<string, number>; 超时: Record<string, number> | null };
