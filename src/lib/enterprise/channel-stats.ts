/**
 * 企业版渠道统计（2026-10-29）：渠道列表那一排数全在这一个函数里算，口径改了只改这里。
 *
 * 纯数据和纯函数，客户端组件也 import（类型、开关、全称拼法）；读库的在 channel-stats-db.ts。
 *
 * 现在的口径：
 * - 项目归哪个渠道：看**项目来源**（Project.channelId，迁移 077）；老项目没填项目来源的，退回去看客户来源
 *   （Customer.channelId）。规矩写在 项目算哪个渠道() 里，读库的 channel-stats-db.ts 照它取数。
 * - 关联线索：这个渠道的项目里，眼下还在「线索」阶段的——没结局的（审核 11-18 统计 P1-3：线索流失已经结束了，不算「还在」；
 *   在公海、没结局的照算）。即「在线索阶段、扣掉已流失」，表头就写这一句；和有效线索各成一列（客户 11-18 第 10 题选 A）。
 * - 有效线索：和同页看板「有效线索」同一个口径（channel-dash.ts 算看板底数）——这批项目（全部 / 这一档新建的）里，
 *   线索验证（EntLeadVerify.verdict）判了「有效线索」的；没判过、初验无效、判无效的都不算。见 是有效线索()。
 *   这批里一条都没落定（已判定 = 0，同看板 已判定()）时界面写「—」不写 0，见 有效线索显示()；
 *   历史数据（旧系统转来的）不清楚的停在线索验证由销售手动确认，判了才进这个数。
 * - 关联商机 / 关联订单：眼下在「商机」/「订单」阶段的；关联项目：全部阶段。
 *   「在哪个阶段」和项目列表按阶段筛同一句（stage-dict.ts 项目在阶段，11-11）：有结局的按结局归哪个阶段认，不看 phase。
 * - 名单（11-11 渠道数字点开看名单）：每个数点进项目列表（渠道 + 阶段），列表比这里少的那几条（在公海、
 *   或你数得到但不在你项目列表里的）单独数出来，界面上写一句；见 渠道统计.名单、名单链接()。
 * - 累计成交：「订单」阶段、结果不是「异常状态」的项目金额，按币种合计、不换汇。
 * - 当前投入：渠道投入里的「消耗」按币种合计。没标种类的老行当消耗；「充值」不进合计、不进产出比。
 * - 总投入产出比 = 累计成交 ÷ 消耗合计。消耗和成交都只有同一种币种（成交可以是 0）才算；混了币种、或还没录消耗，给 null 和一句为什么。
 * - 累计运营天数：创建日期（当地日历天）到结束日期，没填结束日期就到今天；不算头尾两天里的那一天（同一天 = 0 天）。
 * - 线索→商机 / 商机→订单 两个转化率（10-30 B5）：口径见 算转化()；分母 0 给 null，界面显示「—」。
 * - 谁能录投入：见 能录投入()；谁能新建、编辑、停用、删除渠道：见 能管渠道()。
 * - 统计范围（10-30 B2）：数的是「我看得见的」项目——读库那边走 prisma 的范围扩展，和客户列表「按组织看客户」是同一套，
 *   老板、总管理员看全部，别人只数自己和下属的。这个文件只管算，不管范围。
 */
import { businessTimeZone } from "../business-clock";
import { 管理员类别们of, 是系统管理员of, type 组织 } from "./org-core";
import { 字典of, 项目在阶段, type 阶段字典 } from "../project/stage-dict";

/**
 * 渠道投入谁能录、能删（10-29 P16；11-19 客户答复）：只有系统管理员、市场管理（11-01 起账号管理员不算）。
 * 业务角色是总管理、但不是系统管理员的（含条线总管理）只能看；渠道负责人、销售管理、别的角色都只能看。
 * 固定写死，不进「后台设置谁能改」那张表；服务端动作和抽屉都从这里取
 */
export function 能录投入(org: 组织, 我: { id: string; role: string }): boolean {
  const 类们 = 管理员类别们of(org, 我.id);
  if (类们.has("总管理员") && 是系统管理员of(org, 我.id)) return true;
  // 管理员（admin）只读（11-01）：兼了市场管理也不行
  return 类们.has("市场管理") && !类们.has("管理员");
}
export const 不能录投入 = "只有系统管理员、市场管理能录渠道投入，别的角色只能看";

/**
 * 渠道本身谁能管（10-30 B1；11-19 客户答复）：新建、编辑、停用、删除渠道，和录投入是同一拨人——系统管理员、市场管理（别的总管理只看）。
 * 别的角色只读：界面不出按钮，服务端动作也直接挡。只在企业版用，团队版照旧
 */
export function 能管渠道(org: 组织, 我: { id: string; role: string }): boolean {
  return 能录投入(org, 我);
}
export const 不能管渠道 = "只有系统管理员、市场管理能新建、编辑、停用、删除渠道，别的角色只能看";

/**
 * 项目算哪个渠道的（2026-10-29 定稿：客户来源记第一次的渠道、不再改，每个项目各记各的）：
 * - 项目自己填了来源（Project.channelId）→ 就算这个渠道，哪怕和客户来源不一样；
 * - 没填（P6 之前建的老项目，或建的时候客户也没来源）→ 退回去用客户来源；
 * - 两个都空 → null，不进任何渠道的统计。
 * 关联项目数、累计成交（成交数和金额）都按它分渠道。
 */
export function 项目算哪个渠道(项目来源: string | null | undefined, 客户来源: string | null | undefined): string | null {
  return 项目来源 || 客户来源 || null;
}

/**
 * 产出比的平均值 / 最高值 / 最低值三列（10-29 P16 打开）：摆在「投入产出比」后面，抽屉统计里也有。
 * 口径见 产出比分布()；要临时收起改成 false，列和抽屉那一项一起不见
 */
export const 显示产出比分布 = true;

export type 币种合计 = { 币种: string; 合计: number };

export type 统计用项目 = {
  /** 这个项目算哪个渠道的，见文件头「项目归哪个渠道」 */
  channelId: string | null;
  phase: string;
  result: string | null;
  amount: number;
  currency: string;
  /** 金额待核（Project.amountPending，E-658 二）：照旧计入累计成交，只数个数、列上注「含待核 N 单」；不给 = 不待核 */
  amountPending?: boolean;
  /** 线索验证的判定（EntLeadVerify.verdict）；没有那一行 = null / 不给（当没判）。有效线索 只认「有效线索」 */
  判定?: string | null;
  /** 项目创建时间：按时间段（本月 / 本季 / 自定义）算列表统计时用（2D），不给只进「全部」 */
  createdAt?: Date;
  /** 补建的（老客户补的潜客培育，project/system-created.ts）：不是这段时间新建的，分档的「关联项目」不算它，「全部」照算 */
  补建?: boolean;
  /** 待认领（project/pending-claim.ts，E-564）：11-17 补建批次里没人接手的。不进任何一格统计，只在 渠道统计.待认领 里单列个数 */
  待认领?: boolean;
  /** 建项目时落在哪个阶段（建项目那条节点日志的 toPhase）；不给当「线索」——手动建、线索转项目、向导都从线索起 */
  起步阶段?: string;
  /** 节点日志里到过的阶段（每条 toPhase）；不给就只看眼下的 phase */
  到过阶段们?: string[];
  /** 节点日志的到哪、何时（2D）：按时间段算商机、订单、成交时取「头一回到」的时间，同看板 channel-dash.ts 商机时间 / 订单时间 */
  节点们?: { toPhase: string; at: Date }[];
  /**
   * 读库时给（企业版、带了是谁在看）：这个项目在不在这个人的项目列表里（list.ts 列表里的项目）、
   * 在不在公海页「渠道名单」里（list.ts 公海名单条件：在公海、按同一条归属规则这个人看得到）。不给就不算 名单
   */
  在列表?: boolean;
  在公海?: boolean;
};
/** date = 投入日期：按时间段算时用（2D），不给只进「全部」。kind 不给、或不是「充值」，都当消耗 */
export type 统计用投入 = { channelId: string; amount: number; currency: string; date?: Date; kind?: string | null };
export type 统计用渠道 = { id: string; createdAt: Date; endDate: Date | null };

export type 渠道统计 = {
  关联线索: number;
  /**
   * 同一批项目（同时段、同口径）里，在线索阶段但已有结局的（线索流失，含验证判无效）：不进关联线索，列表上写「不含已流失 N 条」，
   * 顶部总线索卡写三项式（E-589，已流失 M = N 之和）（E-578：总线索数它、下表不数，页面原来没提示）
   */
  已流失?: number;
  有效线索: number;
  /** 这批项目里线索验证落定了的（判有效 / 判无效，同看板 已判定()）；0 = 一条都没判过，有效线索显示「—」 */
  已判定: number;
  关联商机: number;
  关联订单: number;
  关联项目: number;
  /** 这批渠道项目里待认领的个数（没算进上面任何一格）；没有 = 不给，界面不显示 */
  待认领?: number;
  累计成交: 币种合计[];
  /** 累计成交里金额待核的单数（已含在累计成交里）；没有 = 不给，界面不注 */
  累计成交待核?: number;
  当前投入: 币种合计[];
  /** 总投入产出比；算不了是 null，原因见 产出比说明 */
  产出比: number | null;
  产出比说明: string | null;
  累计运营天数: number;
  /** 线索→商机：分子 / 分母 / 比例（分母 0 时比例 null），口径见 算转化() */
  线索转商机: 转化;
  /** 商机→订单 */
  商机转订单: 转化;
  /**
   * 每个数点进项目列表能看到几条（列表）、其中差的里头有几条是在公海（公海）。只有读库带了「是谁在看」才有；
   * 主渠道合计那一行没有（合并统计 不带）
   */
  名单?: Record<名单键, { 列表: number; 公海: number }>;
};

/**
 * 能点开看名单的那几个数 → 落到项目列表筛哪个阶段（项目 = 不筛阶段）。
 * 关联线索另带 open=1（只看没结局的，名单链接），和这里「眼下还在线索阶段」一个数；
 * 有效线索按线索验证的判定数，项目列表没有按判定筛，界面上只给数、不给链接（有效线索不点开）
 */
export const 名单键们 = { 关联线索: "线索", 有效线索: "线索", 关联商机: "商机", 关联订单: "订单", 关联项目: "" } as const;
export type 名单键 = keyof typeof 名单键们;
/** 点开时只看没结局的（项目列表、公海页带 open=1）：关联线索 = 眼下还在线索阶段 */
export const 只看没结局键: readonly 名单键[] = ["关联线索"];
/** 不给链接、只给数的（项目列表筛不出来）：有效线索按判定数 */
export const 不点开键: readonly 名单键[] = ["有效线索"];
/**
 * 选了时间段（本月 / 本季 / 自定义）时按「到达该阶段的时间」数的两个（2D，同看板，channel-dash.ts 算分期统计）：
 * 项目列表没有按到达时间筛，点开不带时间段、看这个渠道全部的，界面上写明；别的数带创建时间段，条数对得上
 */
export const 到达口径键: readonly 名单键[] = ["关联商机", "关联订单"];

/**
 * 列表统计跟看板时间段（2D）：点数字带同一段项目创建时间（北京日，channel-dash.ts 看板时段），落地条数 = 这一段的数；
 * 全部 = null 不带
 */
export type 名单时段 = { createdFrom?: string; createdTo?: string } | null | undefined;
/** 分档的数是「这段时间新建的」，不含补建的项目（project/system-created.ts）：带了时段就再带 onlyNew=1，列表、公海页同样排掉，点进去条数对得上 */
const 带时段 = (q: URLSearchParams, 时段: 名单时段) => {
  if (时段?.createdFrom) q.set("createdFrom", 时段.createdFrom);
  if (时段?.createdTo) q.set("createdTo", 时段.createdTo);
  if (时段?.createdFrom || 时段?.createdTo) q.set("onlyNew", "1");
  return q;
};

/** 点数字去的项目列表：这个渠道 + 同口径的阶段（项目列表按渠道筛和这里同一条归属规则：项目来源优先，没填跟客户来源） */
export function 名单链接(channelId: string, 键: 名单键, 时段?: 名单时段): string {
  const q = new URLSearchParams({ channelId });
  if (名单键们[键]) q.set("phase", 名单键们[键]);
  if (只看没结局键.includes(键)) q.set("open", "1");
  return `/projects?${带时段(q, 时段)}`;
}

/** 渠道页转化漏斗 / 三层转化率点进项目列表：一次带多少个渠道 id 封顶（地址栏长度；超了不做成可点，ⓘ 里说） */
export const 漏斗渠道上限 = 150;
/**
 * 漏斗那一层点开去哪（F-073）：当前页筛出来的这批渠道（主渠道 / 属性 / 负责人筛完剩下的）+ 同口径阶段 + 创建时间段。
 * 一个渠道走原来的 channelId（筛选栏的渠道框能回显）；多个走 channelIds（逗号分隔，项目列表带一枚能关的标签）。
 * 阶段 ""= 不筛阶段（总线索）；渠道为空或超上限给 null（不做成可点）。可见范围不在这里放宽，落地的项目列表自己按权限收
 */
export function 漏斗链接(ids: string[], 阶段: "" | "商机" | "订单", 时段?: 名单时段): string | null {
  if (!ids.length || ids.length > 漏斗渠道上限) return null;
  const q = new URLSearchParams(ids.length === 1 ? { channelId: ids[0] } : { channelIds: ids.join(",") });
  if (阶段) q.set("phase", 阶段);
  return `/projects?${阶段 ? q : 带时段(q, 时段)}`;
}

/**
 * 点「另 M 条在公海」去的公海页（11-11）：公海页的渠道名单，筛好这个渠道 + 同口径的阶段（P-看-03 公海只在公海页出现，不放进项目列表）。
 * 公海页按项目一条一行列（客户在客户公海的，领的是整位客户），条数 = 名单.公海
 */
export function 公海名单链接(channelId: string, 键: 名单键, 时段?: 名单时段): string {
  const q = new URLSearchParams({ projChannel: channelId });
  if (名单键们[键]) q.set("phase", 名单键们[键]);
  if (只看没结局键.includes(键)) q.set("open", "1");
  return `/pool?${带时段(q, 时段)}`;
}

/** 数字旁边那句拆成几段（界面上前两段各自能点）：项目列表里 N 条、另 M 条在公海、其余只能数到的；对得上给 null */
export function 名单段(总数: number, 名单: { 列表: number; 公海: number } | undefined): { 列表: number; 公海: number; 其余: number } | null {
  if (!名单 || 名单.列表 === 总数) return null;
  const 差 = Math.max(0, 总数 - 名单.列表);
  const 公海 = Math.min(名单.公海, 差);
  return { 列表: 名单.列表, 公海, 其余: 差 - 公海 };
}

/** 点这个数先去哪：项目列表里一条都没有、全在公海的，直接去公海页（不先落到空的项目列表）；两边都没有就还去项目列表 */
export function 数字链接(channelId: string, 键: 名单键, 名单: { 列表: number; 公海: number } | undefined, 时段?: 名单时段): string {
  return 名单 && 名单.列表 === 0 && 名单.公海 > 0 ? 公海名单链接(channelId, 键, 时段) : 名单链接(channelId, 键, 时段);
}

/** 数字旁边那句（纯文字，悬停提示用）：列表里比这个数少几条、为什么；对得上给 null */
export function 名单差话(总数: number, 名单: { 列表: number; 公海: number } | undefined): string | null {
  const 段 = 名单段(总数, 名单);
  if (!段) return null;
  if (!段.公海 && !段.其余) return `项目列表里 ${段.列表} 条`;
  const 另 = [段.公海 ? `${段.公海} 条在公海，到公海页看` : "", 段.其余 ? `${段.其余} 条你只能数到、项目列表不列` : ""].filter(Boolean).join("；");
  return `项目列表里 ${段.列表} 条（另 ${另}）`;
}

export type 转化 = { 分子: number; 分母: number; 比例: number | null };

const 阶段序: Record<string, number> = { 线索: 0, 商机: 1, 订单: 2 };
const 序 = (阶段: string | null | undefined) => 阶段序[阶段 ?? ""] ?? 0;

/** 这个项目走到过的最远阶段（线索 < 商机 < 订单）：眼下的阶段和日志里到过的取最远，退回去的也算到过 */
export function 最远阶段(p: 统计用项目): number {
  return Math.max(序(p.phase), ...(p.到过阶段们 ?? []).map(序));
}

/**
 * 两个转化率（10-30 B5）。「到过」按最远阶段算，不看眼下停在哪：
 * - 眼下在商机 / 订单的当然到过商机；后来退回线索的（导入覆盖、团队版能倒退）日志里到过也算——只看眼下会漏；
 * - 丢单、线索流失这些结果不挪阶段，照它所在阶段算到过。
 * - 线索→商机：分母 = 从「线索」起步的项目；分子 = 其中到过商机（含后来进了订单）的。
 * - 商机→订单：分母 = 到过商机、且不是直接从「订单」起步的；分子 = 其中到过订单的。
 * 导入时直接落在商机 / 订单的项目没经过前一步，不进那一步的分母，这样两个比例都不会超过 100%。
 * 分母 0 → 比例 null（界面「—」）。比例是 0~1 的小数，不取整，显示交给 转化率字()
 */
export function 算转化(项目们: 统计用项目[]): { 线索转商机: 转化; 商机转订单: 转化 } {
  const 比 = (分子: number, 分母: number): 转化 => ({ 分子, 分母, 比例: 分母 > 0 ? 分子 / 分母 : null });
  let 线索起 = 0, 线索到商机 = 0, 商机底 = 0, 商机到订单 = 0;
  for (const p of 项目们) {
    const 起 = 序(p.起步阶段 ?? "线索");
    const 远 = Math.max(最远阶段(p), 起);
    if (起 === 0) {
      线索起++;
      if (远 >= 1) 线索到商机++;
    }
    if (起 <= 1 && 远 >= 1) {
      商机底++;
      if (远 >= 2) 商机到订单++;
    }
  }
  return { 线索转商机: 比(线索到商机, 线索起), 商机转订单: 比(商机到订单, 商机底) };
}

/** 有效线索：线索验证判了「有效线索」的（同看板 channel-dash.ts 的「有效」，审核 11-18 统计 P1-3） */
export function 是有效线索(p: Pick<统计用项目, "判定">): boolean {
  return p.判定 === "有效线索";
}

/** 落定了的判定才算「已判定」：有效线索、无效线索；初验无效还在等复核、暂未判定没判（看板 channel-dash.ts 也用这一个） */
export function 判定落定(判定: string | null | undefined): boolean {
  return 判定 === "有效线索" || 判定 === "无效线索";
}

/**
 * 有效线索格子里写什么（列表、详情抽屉、主渠道合计同一个，客户 11-18 第 10 题选 A）：
 * 一条都没判过 → null（界面「—」，同看板）；判过 → 有效线索数（可以是 0）
 */
export function 有效线索显示(s: Pick<渠道统计, "有效线索" | "已判定"> | undefined): number | null {
  return s && s.已判定 > 0 ? s.有效线索 : null;
}

/** 关联线索：眼下还在线索阶段——在线索阶段（stage-dict.ts 项目在阶段）且没结局 */
export function 还在线索(p: Pick<统计用项目, "phase" | "result">, 字典: 阶段字典): boolean {
  return !p.result && 项目在阶段(p, "线索", 字典);
}

/** 在线索阶段、已有结局（线索流失）的：关联线索不数它，只在旁边写「不含已流失 N 条」 */
export function 已流失线索(p: Pick<统计用项目, "phase" | "result">, 字典: 阶段字典): boolean {
  return !!p.result && 项目在阶段(p, "线索", 字典);
}

/** 总线索三项的公式一句白话：关联线索、总线索两处悬停都用它（E-585、E-589：两处说法要和它一致） */
export const 已流失公式 = "总线索 = 关联线索 + 已流失 + 已转商机/订单（都按这段时间新建的项目数）。总线索含已流失，关联线索不含；各渠道的已流失加起来 = 总线索里的已流失。已转商机/订单不是右边按进商机时间数的「关联商机/订单」。";

/** 关联线索格旁用的那句「不含已流失 N 条」；0 条不写 */
export function 已流失话(n: number | undefined): string | null {
  if (!n || n <= 0) return null;
  return `不含已流失 ${n.toLocaleString("zh-CN")} 条`;
}

/** E-589 顶部总线索卡小字：三个数都露出来，0 也写 */
export function 总线索三项话(a: number, l: number, c: number): string {
  const f = (n: number) => n.toLocaleString("zh-CN");
  return `= 关联线索 ${f(a)} + 已流失 ${f(l)} + 已转商机/订单 ${f(c)}`;
}

/** 总线索卡悬停：公式整句 + 本期三个数和合计 */
export function 总线索悬停(a: number, l: number, c: number, t: number): string {
  const f = (n: number) => n.toLocaleString("zh-CN");
  return `${已流失公式}（本期：关联线索 ${f(a)}、已流失 ${f(l)}、已转商机/订单 ${f(c)}，合计 总线索 ${f(t)}）`;
}

/** 算不算进累计成交 */
export function 算成交(p: Pick<统计用项目, "phase" | "result">): boolean {
  return p.phase === "订单" && p.result !== "异常状态";
}

const 一天 = 86_400_000;
/** 日历天的序号：企业版固定北京（UTC+8，没有夏令时），不看进程时区；没开业务钟的按本机 */
const 第几天 = (d: Date) => Math.floor((d.getTime() + (businessTimeZone() ? 480 : -d.getTimezoneOffset()) * 60_000) / 一天);

export function 运营天数(创建: Date, 结束: Date | null, 今天: Date): number {
  return Math.max(0, 第几天(结束 ?? 今天) - 第几天(创建));
}

const 分 = (x: number) => Math.round(x * 100) / 100;

/** 只有明确标了「充值」才不进投入合计。没标、空串、老数据都当消耗，加列前的数不变 */
export function 是消耗(kind: string | null | undefined): boolean {
  return kind !== "充值";
}

/** 从一笔笔投入里留下消耗。产出比、当前投入、看板投入、CPL 都先过这一道 */
export function 消耗投入<T extends { kind?: string | null }>(行: readonly T[]): T[] {
  return 行.filter((x) => 是消耗(x.kind));
}

/**
 * 余额 = 充值合计 − 消耗合计，按币种，两位小数。某一币种两边相抵是 0 也留下（0 是数，不是没这笔账）。
 * 阶段 1 只给纯函数，不接界面。能力注册表 src/lib/capability.ts 由 L3 交；交之前新入口认企业版()，这里不读环境变量
 * （客户端组件也 import 这个文件）。没标种类的老行算在消耗里。
 */
export function 渠道余额(行: { amount: number; currency: string; kind?: string | null }[]): 币种合计[] {
  const 充 = 合计(行.filter((x) => x.kind === "充值"));
  const 耗 = 合计(消耗投入(行));
  const 币种们 = [...new Set([...充.map((x) => x.币种), ...耗.map((x) => x.币种)])];
  return 币种们
    .map((币种) => ({ 币种, 合计: 分((充.find((x) => x.币种 === 币种)?.合计 ?? 0) - (耗.find((x) => x.币种 === 币种)?.合计 ?? 0)) }))
    .sort((a, b) => b.合计 - a.合计);
}

/** 余额预警：某一币种余额低于这条线就列出来。线不给 = 0，花超了才算，刚好花完（0）不算。不接界面 */
export function 余额预警(行: { amount: number; currency: string; kind?: string | null }[], 线 = 0): 币种合计[] {
  return 渠道余额(行).filter((x) => x.合计 < 线);
}

/** CPL = 消耗金额 ÷ 线索数，两位小数。线索数不是正数时返回 null，不返回 Infinity / NaN */
export function 算CPL(消耗金额: number, 线索数: number): number | null {
  if (!(线索数 > 0) || !Number.isFinite(线索数)) return null;
  const v = (Number(消耗金额) || 0) / 线索数;
  return Number.isFinite(v) ? 分(v) : null;
}

/** 按币种的 CPL。充值不算进消耗。一笔消耗都没有给空数组。线索数不是正数时整份返回 null */
export function 渠道CPL(行: { amount: number; currency: string; kind?: string | null }[], 线索数: number): { 币种: string; CPL: number }[] | null {
  if (!(线索数 > 0) || !Number.isFinite(线索数)) return null;
  const out: { 币种: string; CPL: number }[] = [];
  for (const x of 合计(消耗投入(行))) {
    const CPL = 算CPL(x.合计, 线索数);
    if (CPL !== null) out.push({ 币种: x.币种, CPL });
  }
  return out;
}

/** 按币种加（跳过 0、两位小数、大的在前）；渠道看板合计也用它，和列表的累计成交、当前投入一个算法 */
export function 合计(行: { amount: number; currency: string }[]): 币种合计[] {
  const m = new Map<string, number>();
  for (const r of 行) {
    const v = Number(r.amount) || 0;
    if (v === 0) continue;
    m.set(r.currency, (m.get(r.currency) ?? 0) + v);
  }
  return [...m.entries()].map(([币种, 合]) => ({ 币种, 合计: 分(合) })).sort((a, b) => b.合计 - a.合计);
}

/** 累计成交里待核的单数（算成交 那批里 amountPending 的）；0 = 不给这一项 */
export function 成交待核数(们: Pick<统计用项目, "amountPending">[]): { 累计成交待核?: number } {
  const n = 们.filter((p) => p.amountPending).length;
  return n > 0 ? { 累计成交待核: n } : {};
}

/**
 * 总投入产出比，两位小数。投入须是消耗合计（算渠道统计、算看板底数先过 消耗投入）。
 * 这个函数只做除法，不看种类：调用方把充值加进来，这里分不出来。
 */
export function 算产出比(成交: 币种合计[], 投入: 币种合计[]): { 产出比: number | null; 产出比说明: string | null } {
  const 投 = 投入.filter((x) => x.合计 !== 0);
  if (投.length === 0) return { 产出比: null, 产出比说明: "还没录投入" };
  if (投.length > 1) return { 产出比: null, 产出比说明: "投入有几种币种，不换汇，算不了" };
  const 币 = 投[0].币种;
  if (成交.some((x) => x.币种 !== 币)) return { 产出比: null, 产出比说明: `成交里有${币}以外的币种，不换汇，算不了` };
  const 成 = 成交.reduce((s, x) => s + x.合计, 0);
  return { 产出比: 分(成 / 投[0].合计), 产出比说明: null };
}

export function 算渠道统计(渠道们: 统计用渠道[], 项目们: 统计用项目[], 投入们: 统计用投入[], 今天: Date = new Date(), 字典: 阶段字典 = 字典of(true)): Record<string, 渠道统计> {
  const 项目按渠道 = new Map<string, 统计用项目[]>();
  for (const p of 项目们) {
    if (!p.channelId) continue;
    (项目按渠道.get(p.channelId) ?? 项目按渠道.set(p.channelId, []).get(p.channelId)!).push(p);
  }
  const 投入按渠道 = new Map<string, 统计用投入[]>();
  for (const x of 投入们) (投入按渠道.get(x.channelId) ?? 投入按渠道.set(x.channelId, []).get(x.channelId)!).push(x);

  // 读库带了「在不在列表」才算名单（单测直接调、团队版不带）
  const 带名单 = 项目们.some((p) => p.在列表 !== undefined);
  const 名单of = (们: 统计用项目[]) => ({ 列表: 们.filter((p) => p.在列表).length, 公海: 们.filter((p) => !p.在列表 && p.在公海).length });
  const out: Record<string, 渠道统计> = {};
  for (const c of 渠道们) {
    const 全项 = 项目按渠道.get(c.id) ?? [];
    const 项 = 全项.filter((p) => !p.待认领);
    const 待认领数 = 全项.length - 项.length;
    const 在 = (阶段: "线索" | "商机" | "订单") => 项.filter((p) => 项目在阶段(p, 阶段, 字典));
    const 线索 = 项.filter((p) => 还在线索(p, 字典));
    const 已流失 = 项.filter((p) => 已流失线索(p, 字典)).length;
    const 有效 = 项.filter(是有效线索);
    const 已判定 = 项.filter((p) => 判定落定(p.判定)).length;
    const 商机 = 在("商机");
    const 订单 = 在("订单");
    const 累计成交 = 合计(项.filter(算成交));
    const 成交待核 = 成交待核数(项.filter(算成交));
    const 当前投入 = 合计(消耗投入(投入按渠道.get(c.id) ?? []));
    out[c.id] = {
      关联线索: 线索.length,
      已流失,
      有效线索: 有效.length,
      已判定,
      关联商机: 商机.length,
      关联订单: 订单.length,
      关联项目: 项.length,
      ...(待认领数 > 0 ? { 待认领: 待认领数 } : {}),
      累计成交,
      ...成交待核,
      当前投入,
      ...算产出比(累计成交, 当前投入),
      累计运营天数: 运营天数(c.createdAt, c.endDate, 今天),
      ...算转化(项),
      ...(带名单 ? { 名单: { 关联线索: 名单of(线索), 有效线索: 名单of(有效), 关联商机: 名单of(商机), 关联订单: 名单of(订单), 关联项目: 名单of(项) } } : {}),
    };
  }
  return out;
}

/**
 * 按主渠道合计（P-渠道-01 附.5，11-10）：同一个主渠道下各子渠道的统计并成一行。
 * - 个数（线索、商机、订单、项目、已判定）直接加：一个项目只算一个渠道，不会重复；
 * - 两个转化率按分子、分母各自加再重算比例（不是把比例平均）；
 * - 累计成交、当前投入按币种加，产出比照 算产出比 用合起来的两个数重算；
 * - 累计运营天数取最长的那个子渠道。
 * 一个子渠道都没有给全 0（同空统计）
 */
export function 合并统计(统计们: 渠道统计[]): 渠道统计 {
  const 加 = (k: "关联线索" | "已流失" | "有效线索" | "已判定" | "关联商机" | "关联订单" | "关联项目") => 统计们.reduce((s, x) => s + (x[k] ?? 0), 0);
  const 并转化 = (k: "线索转商机" | "商机转订单"): 转化 => {
    const 分子 = 统计们.reduce((s, x) => s + x[k].分子, 0);
    const 分母 = 统计们.reduce((s, x) => s + x[k].分母, 0);
    return { 分子, 分母, 比例: 分母 > 0 ? 分子 / 分母 : null };
  };
  const 并钱 = (k: "累计成交" | "当前投入") => 合计(统计们.flatMap((x) => x[k].map((y) => ({ amount: y.合计, currency: y.币种 }))));
  const 累计成交 = 并钱("累计成交");
  const 当前投入 = 并钱("当前投入");
  return {
    关联线索: 加("关联线索"),
    已流失: 加("已流失"),
    有效线索: 加("有效线索"),
    已判定: 加("已判定"),
    关联商机: 加("关联商机"),
    关联订单: 加("关联订单"),
    关联项目: 加("关联项目"),
    ...(统计们.some((x) => x.待认领) ? { 待认领: 统计们.reduce((s, x) => s + (x.待认领 ?? 0), 0) } : {}),
    累计成交,
    ...(统计们.some((x) => x.累计成交待核) ? { 累计成交待核: 统计们.reduce((s, x) => s + (x.累计成交待核 ?? 0), 0) } : {}),
    当前投入,
    ...算产出比(累计成交, 当前投入),
    累计运营天数: 统计们.reduce((m, x) => Math.max(m, x.累计运营天数), 0),
    线索转商机: 并转化("线索转商机"),
    商机转订单: 并转化("商机转订单"),
  };
}

/**
 * 产出比分布：一组渠道（列表里是同一个「渠道名称」下的各个来源）的投入产出比平均值 / 最高值 / 最低值。
 * - 平均是各来源产出比的简单平均（不按投入加权），保留两位；
 * - 算不了产出比的（没录投入、混了币种）不进，个数 = 进了的几个；一个都算不了给 null。
 * 对方只说要这三个数，没说加权；要改加权只改这里
 */
export function 产出比分布(统计们: 渠道统计[]): { 平均: number; 最高: number; 最低: number; 个数: number } | null {
  const 比 = 统计们.map((s) => s.产出比).filter((x): x is number => x !== null);
  if (比.length === 0) return null;
  return { 平均: 分(比.reduce((s, x) => s + x, 0) / 比.length), 最高: Math.max(...比), 最低: Math.min(...比), 个数: 比.length };
}

/** 渠道全称上限，和 name 原来的长度一样不设库约束，表单和导入都按这个挡 */
export const 全称上限 = 80;
export const 全称分隔 = "|";

/** 渠道全称 =「渠道名称|来源」；来源和渠道名称一样时只写渠道名称 */
export function 拼全称(渠道名称: string | null | undefined, 来源: string | null | undefined): string {
  const a = (渠道名称 ?? "").trim();
  const b = (来源 ?? "").trim();
  if (!a) return b;
  if (!b || a === b) return a;
  return `${a}${全称分隔}${b}`;
}

/** 反过来：从全称里拆出来源（编辑老渠道时回填表单）。渠道名称对不上前缀就整段当来源 */
export function 拆来源(全称: string, 渠道名称: string | null | undefined): string {
  const a = (渠道名称 ?? "").trim();
  if (!a) return 全称;
  if (全称 === a) return a;
  const 前缀 = `${a}${全称分隔}`;
  return 全称.startsWith(前缀) ? 全称.slice(前缀.length) : 全称;
}
