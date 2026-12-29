/**
 * 渠道页的总览看板（11-03）：摆在筛选栏和渠道列表之间，和列表用同一套筛选结果（属性 / 负责人 / 状态 / 关键词）——
 * 列表剩几个渠道，看板就按这几个渠道算。取数在 channel-dash-db.ts，这里只管算。
 *
 * 周期（本月 / 本季 / 全部）：不另建流水表，用现有的时间；边界按北京时间（UTC+8，没有夏令时）的当月 / 当季第一天零点，不看进程时区。
 * - 线索：项目创建时间。「总线索」= 这段时间新建的项目，全部周期 = 列表的「关联项目」。
 * - 商机：节点日志里头一回到「商机」（或直接到「订单」，跳过的也算经过了商机）那条的时间；导入时直接落在商机的，就是建项目那条。
 * - 订单：头一回进「订单」那条的时间。
 * - 成交额：算不算成交照列表（channel-stats.ts 的 算成交：订单阶段、不是异常状态），时间取进订单的时间。
 * - 后来退回去的项目，商机到过就算到过；订单只数现在在订单的（T-0219，和成交额同一口径）；没有节点日志的老数据按创建时间和眼下的阶段算。
 * - 投入：投入那笔的日期，只加「消耗」（充值不算；没标种类的老行当消耗）。
 *
 * MQL 有效率 = 有效线索 ÷ 已判定的线索（EntLeadVerify 的判定）。已判定只数「有效线索」「无效线索」两种落定的：
 * 「初验无效」还在等复核、可能翻回有效，「暂未判定」没判。一条都没判过 → null（界面「—」）。
 *
 * 线索→商机（11-03 用户定 A：和列表 算转化 一个口径）：只看从「线索」起步的项目（起步阶段取建项目那条节点日志，
 * 没有就当线索）——导入时直接落在商机 / 订单的没走过这一步，分子分母都不算，所以导入为主的渠道前期会是 0% 或偏低。
 * 分子 = 分母那批线索里到过商机的（同一批人里数，什么时候到的不限，T-1533）；分母：已判定的不到同期总线索的一半（判够占比）时用这段时间新建的、从线索起步的，
 * 卡片上写明；判够了改按定义用其中的有效线索。判得少时有效线索远少于实际，拿它作分母代表不了这批线索。
 * 分母是总线索时，分子分母 = 列表的线索→商机。
 * 每一档的两个转化率都不算系统补建的项目（分子分母都不进，T-1521，同 X³、数据页按人），上面「判够一半」的已判定、总线索也不算补建的；总线索、商机、订单、成交额照数。
 *
 * MQL 合格率（市场判定，E-951，开关 enterprise.market_judge.on 开着才有）= 起算后市场判「合格」的条数 ÷ 市场判过的条数（合格 + 不合格；未判不进分母，一条没判 = null、界面「—」）。
 * 范围同「已判定」：这一档新建的线索；起算时刻之前的线索没有判定行，不计（读库那头按起算过滤，见 market-judge.ts 读市场判定们）。
 * 和上面销售验证的有效率各算各的、不合并不折算；开关开着时上面的「有效率」叫「SQL 有效率（销售验证）」，关着叫法不变。
 *
 * 低效渠道预警：同期线索（不算系统补建的）≥ 30，并且下面三条占一条——转商机率不到全员的一半、有效率不到全员的一半（渠道和全员的有效率也不算补建的）、转商机是 0%。
 * 「全员」= 看板这批渠道合起来的比例（不是各渠道比例的平均）；渠道的转商机率和全员用同一个分母口径。最多 3 个，线索多的在前。
 */
import { 合并合计, type 币种合计 } from "../currency";
import { beijingDay } from "../business-clock";
import { 判定落定, type 渠道统计, type 统计用渠道, type 统计用项目, type 统计用投入 } from "./channel-stats";
import {
  低效预警 as 层低效预警, 周期起点 as 层周期起点, 商机时间 as 层商机时间, 订单时间 as 层订单时间, 渠道分期数, 环形 as 层环形,
  看板一屏, 看板各档 as 层看板各档, 看板底数 as 层看板底数,
} from "../review/metrics";
import type { 阶段字典 } from "../project/stage-dict";
import { 渠道启用, 主渠道显示名, 是历史未分店, type 主渠道行 } from "./channel-main-core";

export const 周期们 = ["本月", "本季", "全部"] as const;
export type 周期 = (typeof 周期们)[number];
/**
 * 档位（11-04 P-界面-10）：三个预设之后多一个「自定义」。地址栏 view=自定义&from=&to=，读法、北京日界线、两头都含
 * 用数据页那一份公共件（lib/custom-date-range.ts 读日期段 / 日期段界），这里只收算好的两个瞬间
 */
export const 自定义 = "自定义";
export type 档 = 周期 | typeof 自定义;

/** 地址栏 view 读成档（1215A-26：时间段写进地址栏，返回、刷新、复制链接都保持）：认不出的、没写的 = 全部 */
export function 档自地址(view: string | null | undefined): 档 {
  return view === 自定义 || (周期们 as readonly string[]).includes(view ?? "") ? (view as 档) : "全部";
}

/** 已判定占同期总线索（两边都不算系统补建的）到这个比例，线索→商机才改用有效线索作分母 */
export const 判够占比 = 0.5;
/** 低效预警：同期线索（不算系统补建的）至少这么多才看 */
export const 预警线索下限 = 30;
export const 预警最多 = 3;
/** 环形图最多几段（多出来的并成「其他」） */
export const 环最多 = 5;
/** 线索榜收起时摆几个（TOP5）；看板给的 榜 是全部（员工反馈 #5「只显示 Top5」：看板上能「展开全部」） */
export const 榜最多 = 5;

/** 周期从哪一刻起（北京时间当月 / 当季第一天零点）；全部 = null 不限。算法在复盘口径层 review/metrics.ts */
export const 周期起点: (周期: 周期, 今: Date) => Date | null = 层周期起点;

/** 自定义那一段的真实瞬间：日期段界() 给的 开始日 00:00 到 结束日 23:59:59.999，两头都含 */
export type 看板区间 = { from: Date; to: Date };

export type 看板项目 = {
  /** 已按 项目算哪个渠道() 归好 */
  channelId: string | null;
  phase: string;
  result: string | null;
  amount: number;
  currency: string;
  /** 多合同开着：合同合计里别的币种（主币种在 amount / currency），各进各的成交额；没有不给 */
  别币?: { 币种: string; 数: number }[];
  /** 金额待核（待核算数 判过、遮着的不给）：照旧计入成交额，只数单数 */
  amountPending?: boolean;
  createdAt: Date;
  /** 补建的（老客户补的潜客培育，project/system-created.ts）：不是这段时间新建的，分档（本月 / 本季 / 自定义）的「总线索」不算它，「全部」照算、只是不进两个转化率 */
  补建?: boolean;
  /** EntLeadVerify.verdict；没有那一行 = null（当没判） */
  判定: string | null;
  /** 市场判定（E-951，起算后最近一次）：合格 / 不合格；没判、起算之前、开关关着 = 不给 / null（不进分母） */
  市场判?: "合格" | "不合格" | null;
  /** 起步阶段：建项目那条节点日志（fromPhase 空）的 toPhase；没有 = 线索（同列表） */
  起步?: string;
  /** 节点日志（kind = node）的到哪、何时，顺序不要紧 */
  节点们: { toPhase: string; at: Date }[];
  /** 签约日期（188）：填了订单时间就取它 */
  signDate?: Date | null;
  /**
   * 看的人点进去在哪看得到（11-11）：项目列表 / 公海页（公海名单条件）/ 两边都不列（null，只能数到）。
   * 读库带了「是谁在看」才有；没有就不拆
   */
  名单?: "列表" | "公海" | null;
};
/** kind 不给、或不是「充值」，都当消耗（channel-stats.ts 是消耗） */
export type 看板投入 = { channelId: string; amount: number; currency: string; date: Date; kind?: string | null };

/** 一个渠道一段时间的底数；起线索 / 起有效 / 起转商机 / 起有效转商机 只数从线索起步的，给线索→商机用；两个「转」是前两个里到过商机的 */
export type 渠道期数 = {
  线索: number;
  /** 其中已流失的（线索流失，含验证判无效）：总线索照数，卡片小字写「含已流失 M 条」 */
  已流失?: number;
  /** 同批新建项目里，还在线索阶段、没结局的（= 下表「关联线索」）/ 已转商机或订单的（不在线索阶段，含后来丢单的）；三项 + 已流失 = 线索（E-589） */
  关联线索?: number; 已转?: number;
  已判定: number; 有效: number; 商机: number; 订单: number; 成交: 币种合计[]; 投入: 币种合计[];
  /** 成交里金额待核的单数（已含在成交里）；没有 = 不给 */
  成交待核?: number;
  起线索: number; 起有效: number; 起转商机: number; 起有效转商机: number;
  /** 这一档的线索 / 商机 / 订单里各有几个是补建的（已判定 / 有效 = 补建线索里判过的 / 判有效的）：个数照数，
   * 算商机→订单、判够一半、低效预警时减掉；减掉后线索不满 预警线索下限 的不报低效；没有不给 */
  补建线索?: number; 补建商机?: number; 补建订单?: number; 补建已判定?: number; 补建有效?: number;
  /** 市场判定（E-951）：这一档新建的线索里市场判过的 / 其中判合格的；没有这两项 = 当 0 */
  市场判过?: number; 市场判合格?: number;
  /** 项目带了 名单 才有：线索（同期新建）里项目列表 / 公海页各几条；商机、订单里在公海页的几条（只写字，不链） */
  名单?: 期名单;
};
export type 期名单 = { 列表: number; 公海: number; 商机公海: number; 订单公海: number; 商机看不到?: number; 订单看不到?: number };
/** 自定义 只在网址带了区间时有 */
export type 看板底数 = Record<周期, Record<string, 渠道期数>> & { 自定义?: Record<string, 渠道期数>;
  /** 市场判定开关开着（E-951）：界面据此多摆「MQL 合格率（市场判定）」、把「有效率」叫成「SQL 有效率（销售验证）」；关着 / 没给 = 界面和原来一样 */
  市场判定开?: boolean };

/** 算到达时间只要这三样（看板项目、列表的 统计用项目 都能给） */
type 到达用 = Pick<看板项目, "phase" | "createdAt" | "节点们" | "signDate">;

/** 头一回到商机（或直接到订单）的时间；没到过 = null。算法在 review/metrics.ts */
export const 商机时间: (p: 到达用) => Date | null = 层商机时间;

/** 头一回进订单的时间；现在不在订单 = null。算法在 review/metrics.ts */
export const 订单时间: (p: 到达用) => Date | null = 层订单时间;

/** 落定了的判定才算「已判定」（列表、详情同一个，channel-stats.ts 判定落定） */
export const 已判定 = 判定落定;

/** 各档的 [起, 止]（两头都含）：预设档没有上限；自定义 = 地址栏那一段。算法在 review/metrics.ts */
export const 看板各档: (今: Date, 区间?: 看板区间 | null) => [档, number, number][] = 层看板各档;

/**
 * 渠道列表统计跟看板时间段（员工反馈第 2 批 2D）：列表那一排数按看板同一档再算一份，界面切档直接换、不回服务端（自定义除外，同看板）。
 * 列表各同名列合起来 = 看板同一档的数（本月 / 本季 / 自定义）：
 * - 关联项目：创建时间落在这一档的 = 看板「总线索」；关联线索、有效线索、两个转化率也按这批（这一档新建的）算。
 * - 关联商机 / 关联订单 / 累计成交：和看板同一个算法——头一回到商机（或直接到订单）/ 头一回进订单的时间落在这一档（商机时间 / 订单时间），
 *   成交 = 其中 算成交 的金额。不看是不是这一档新建的、也不看眼下停在哪。
 * - 投入：投入日期落在这一档的消耗（算渠道统计 里过 消耗投入）；产出比 = 这一档的成交 ÷ 这一档的消耗（同看板 ROI）。
 * - 累计运营天数不分档（渠道自己的创建到结束）。
 * - 「全部」不动：就是原来的列表（关联商机 / 订单 = 眼下在这个阶段的），和看板「全部」的商机 / 订单（到过的）本来就是两个口径。
 * - 没给创建时间 / 投入日期的（单测、老调用）只进「全部」。
 * - 补建的项目（老客户补的潜客培育）不算哪一档新建的：分档的关联项目不带它，「全部」照算；商机 / 订单按到达时间照算。
 */
export type 分期统计 = Record<周期, Record<string, 渠道统计>> & { 自定义?: Record<string, 渠道统计> };
export const 算分期统计: (渠道们: 统计用渠道[], 项目们: 统计用项目[], 投入们: 统计用投入[], 今?: Date, 字典?: 阶段字典, 区间?: 看板区间 | null) => 分期统计 = 渠道分期数;

/** 每个渠道 × 每个周期的底数，一次算好交给界面；界面把要算的那些渠道合起来。带了区间多算一份 自定义 */
export const 算看板底数: (渠道ids: string[], 项目们: 看板项目[], 投入们: 看板投入[], 今?: Date, 区间?: 看板区间 | null, 市场判定开?: boolean) => 看板底数 = 层看板底数;

export type 渠道筛选 = { kw: string; attr: string; ownerId: string; active: string; creator?: string };
/** 主停用：挂着的主渠道停用了（P-渠道-13）。状态筛选按 渠道启用（channel-main-core.ts），和列表、详情上的「已停用」同一个函数 */
type 可筛 = { name: string; platform: string | null; attr: string | null; remark: string | null; channelOwnerId: string; active: boolean; 主停用?: boolean; createdByName?: string | null };

/** 渠道列表的筛选（列表和看板都用它，所以两边一定是同一批渠道）：关键词搜全称、名称、属性、备注；属性、负责人精确；状态 on / off */
export function 筛渠道<T extends 可筛>(行: T[], f: 渠道筛选): T[] {
  const k = f.kw.trim().toLowerCase();
  return 行.filter(
    (r) =>
      (!k || [r.name, r.platform, r.attr, r.remark].some((x) => (x ?? "").toLowerCase().includes(k))) &&
      (!f.attr || r.attr === f.attr) &&
      (!f.ownerId || r.channelOwnerId === f.ownerId) &&
      (!f.creator || r.createdByName === f.creator) &&
      (!f.active || (f.active === "on") === 渠道启用(r)),
  );
}

export type 看板渠道 = { id: string; name: string; attr: string | null; channelOwnerName: string; 投入数?: number };
export type 环形 = { 按: "属性" | "负责人"; 段: { 名: string; 数: number }[] };
export type 预警项 = { 指标: string; 值: string };
export type 预警 = { id: string; name: string; 线索: number; 项: 预警项[] };
export type 看板 = {
  渠道数: number;
  线索: number;
  /** 总线索里已流失的（线索流失）：小字写「含已流失 M 条」，0 条不写 */
  已流失: number;
  /** 总线索 = 关联线索 + 已流失 + 已转商机/订单（E-589，三个数都写在卡片小字上） */
  关联线索: number;
  已转: number;
  已判定: number;
  有效: number;
  商机: number;
  订单: number;
  成交: 币种合计[];
  /** 成交里金额待核的单数，界面注「含待核 N 单」；没有 = 不给 */
  成交待核?: number;
  投入: 币种合计[];
  /** 有效 ÷ 已判定；一条没判 = null */
  有效率: number | null;
  /** 市场判定（E-951）：判合格 / 判过 / 合格 ÷ 判过（一条没判 = null）；这一档新建的线索 */
  市场合格: number;
  市场判过: number;
  市场合格率: number | null;
  /** 线索→商机，分母见文件头 */
  转商机: { 比例: number | null; 分母: "总线索" | "有效线索" };
  /** 订单 ÷ 商机（两头都减掉补建的） */
  转订单: number | null;
  产出比: number | null;
  产出比说明: string | null;
  /** null = 这一格收起 */
  环: 环形 | null;
  预警: 预警[];
  /**
   * 线索榜：这批渠道里这一档有新线索的全部渠道，按线索数从多到少（同数按列表顺序）；界面收起时只摆前 榜最多 个。
   * 名单：这一行的线索点进去，项目列表里几条、公海页几条（带了名单才有）
   */
  榜: { id: string; name: string; 线索: number; 名单?: { 列表: number; 公海: number } }[];
  /** 这批渠道合起来、在公海页的几条（总线索 / 商机 / 订单卡上「其中 M 条在公海」）；没带名单 = undefined */
  公海?: { 线索: number; 商机: number; 订单: number };
  /** 这批渠道里一笔投入都没录过的个数（不分周期），和第一个的 id */
  未录投入: number;
  首个未录: string | null;
};

const 比 = (a: number, b: number) => (b > 0 ? a / b : null);

/**
 * 环形图摆什么：筛了负责人 → 收起；这批渠道有两种以上属性 → 按属性；只剩一种属性（属性单选）→ 同一格换成按负责人
 * （只有一个负责人也照样摆一整圈，格子不跳）。段 = 各自的同期线索，多的在前，超过 环最多 的并成「其他」
 */
export const 环形of: (渠道们: 看板渠道[], 底: Record<string, 渠道期数>, 筛了负责人: boolean) => 环形 | null = 层环形;

/** 判够了没有：已判定占同期总线索到 判够占比 */
export function 判够(已判定数: number, 线索: number): boolean {
  return 已判定数 > 0 && 已判定数 >= 线索 * 判够占比;
}

/** 低效渠道预警，规则见文件头。算法在 review/metrics.ts */
export const 低效预警: (渠道们: 看板渠道[], 底: Record<string, 渠道期数>, 全员: { 有效率: number | null; 转商机: number | null }, 分母: "总线索" | "有效线索") => 预警[] = 层低效预警;

/** 看板这一屏的数：渠道们 = 列表筛出来的那批（同顺序），底 = 选中周期那一份 */
export const 算看板: (渠道们: 看板渠道[], 底: Record<string, 渠道期数>, 筛了负责人: boolean, 预警底?: Record<string, 渠道期数>) => 看板 = 看板一屏;

/**
 * 漏斗柱宽类（总第 2 份 2-一-2b / T-0240）：值是 0 的层柱宽严格为 0（不画最小可见的实心胶囊）；
 * 有值的按 数 ÷ 总线索 五档取整、最小 15%（小值仍看得见）。总线索自己是 0 时三层都是 0
 */
export function 漏斗柱宽类(n: number, 总线索: number): string {
  if (!(n > 0) || !(总线索 > 0)) return "chan-w0";
  return `chan-w${Math.min(100, Math.max(15, Math.round((n / 总线索) * 20) * 5))}`;
}

/** 看板渠道再带上归到哪个主渠道要的两项（渠道页的行都有） */
export type 看板子渠道 = 看板渠道 & { mainId?: string | null; platform?: string | null };
export type 主看板 = {
  /** 一个主渠道一行：id = 主渠道 id（没补挂主渠道的老渠道 =「名:主渠道名」，同 按主渠道汇总 的行键） */
  渠道们: 看板渠道[];
  底数: 看板底数;
  /** 只给低效预警用的底数（E-1239 / E-1243）：并成主渠道之前先剔掉「历史（未分店）」子渠道；别的统计都用 底数 */
  预警底数: 看板底数;
  /** 主渠道行键 → 它名下进了看板的子渠道 id（点开漏斗 / 榜链接带这批） */
  子们: Map<string, string[]>;
  /** 主渠道行键 → 名下投入数为 0 的第一个子渠道（「去补录」只能落到具体子渠道上） */
  首个未录: Map<string, string>;
};

function 加可选(a: number | undefined, b: number | undefined): number | undefined {
  return a === undefined && b === undefined ? undefined : (a ?? 0) + (b ?? 0);
}
/** 几个子渠道同一档的底数加成一个主渠道的（数都是互不重叠的项目计数，直接加；钱按币种加） */
export function 合并期数(们: 渠道期数[]): 渠道期数 {
  const 和 = (f: (x: 渠道期数) => number) => 们.reduce((s, x) => s + f(x), 0);
  const 可选 = (f: (x: 渠道期数) => number | undefined) => 们.reduce<number | undefined>((s, x) => 加可选(s, f(x)), undefined);
  const 有名单 = 们.some((x) => x.名单);
  return {
    线索: 和((x) => x.线索), 已流失: 可选((x) => x.已流失), 关联线索: 可选((x) => x.关联线索), 已转: 可选((x) => x.已转),
    已判定: 和((x) => x.已判定), 有效: 和((x) => x.有效), 商机: 和((x) => x.商机), 订单: 和((x) => x.订单),
    成交: 合并合计(...们.map((x) => x.成交)), 投入: 合并合计(...们.map((x) => x.投入)),
    ...(们.some((x) => x.成交待核) ? { 成交待核: 和((x) => x.成交待核 ?? 0) } : {}),
    起线索: 和((x) => x.起线索), 起有效: 和((x) => x.起有效), 起转商机: 和((x) => x.起转商机), 起有效转商机: 和((x) => x.起有效转商机),
    补建线索: 可选((x) => x.补建线索), 补建商机: 可选((x) => x.补建商机), 补建订单: 可选((x) => x.补建订单),
    补建已判定: 可选((x) => x.补建已判定), 补建有效: 可选((x) => x.补建有效),
    市场判过: 可选((x) => x.市场判过), 市场判合格: 可选((x) => x.市场判合格),
    ...(有名单 ? { 名单: { 列表: 和((x) => x.名单?.列表 ?? 0), 公海: 和((x) => x.名单?.公海 ?? 0), 商机公海: 和((x) => x.名单?.商机公海 ?? 0), 订单公海: 和((x) => x.名单?.订单公海 ?? 0) } } : {}),
  };
}

/**
 * 看板按主渠道算（总第 2 份 2-一-1）：把（已按可见范围、筛选筛过的）子渠道并成主渠道，再交给 算看板，
 * TOP5、低效预警、「按全部 N 个渠道」、环形图、KPI 都跟着按主渠道聚合。只并传进来的行，没传的子渠道不会被补进来（可见范围不扩大）。
 * 分组同 channel-main-core 的 按主渠道汇总：挂了主渠道的按主渠道 id，没补挂的按名字归一组。
 */
export function 按主渠道算看板(渠道们: readonly 看板子渠道[], 底数: 看板底数, 主渠道们: readonly 主渠道行[]): 主看板 {
  const 主表 = new Map(主渠道们.map((m) => [m.id, m]));
  const 历史子 = new Set(渠道们.filter((r) => 是历史未分店(r.name)).map((r) => r.id));
  const 组 = new Map<string, { 名: string; 属性: string | null; 负责人: string; 投入数: number; 子: string[]; 首个未录?: string }>();
  for (const r of 渠道们) {
    const m = r.mainId ? 主表.get(r.mainId) : undefined;
    const 名 = m?.name ?? 主渠道显示名(r.name, r.platform);
    const 键 = m ? m.id : `名:${名}`;
    const g = 组.get(键) ?? 组.set(键, { 名, 属性: m ? (m.attr?.trim() || null) : r.attr, 负责人: m ? (m.ownerId ? m.ownerName ?? "—" : "—") : r.channelOwnerName, 投入数: 0, 子: [] }).get(键)!;
    g.子.push(r.id);
    g.投入数 += r.投入数 ?? 0;
    if (!(r.投入数 ?? 0) && !g.首个未录) g.首个未录 = r.id;
  }
  const 主渠道们出 = [...组.entries()].map(([键, g]): 看板渠道 => ({ id: 键, name: g.名, attr: g.属性, channelOwnerName: g.负责人, 投入数: g.投入数 }));
  const 并 = (底: Record<string, 渠道期数> | undefined): Record<string, 渠道期数> => {
    const 出: Record<string, 渠道期数> = {};
    for (const [键, g] of 组) 出[键] = 合并期数(g.子.map((id) => 底?.[id]).filter((x): x is 渠道期数 => Boolean(x)));
    return 出;
  };
  const 并预警 = (底: Record<string, 渠道期数> | undefined): Record<string, 渠道期数> => {
    const 出: Record<string, 渠道期数> = {};
    for (const [键, g] of 组) 出[键] = 合并期数(g.子.filter((id) => !历史子.has(id)).map((id) => 底?.[id]).filter((x): x is 渠道期数 => Boolean(x)));
    return 出;
  };
  const 预警底数: 看板底数 = { 本月: 并预警(底数.本月), 本季: 并预警(底数.本季), 全部: 并预警(底数.全部), ...(底数.自定义 ? { 自定义: 并预警(底数.自定义) } : {}), ...(底数.市场判定开 !== undefined ? { 市场判定开: 底数.市场判定开 } : {}) };
  const 新: 看板底数 = { 本月: 并(底数.本月), 本季: 并(底数.本季), 全部: 并(底数.全部), ...(底数.自定义 ? { 自定义: 并(底数.自定义) } : {}), ...(底数.市场判定开 !== undefined ? { 市场判定开: 底数.市场判定开 } : {}) };
  return {
    渠道们: 主渠道们出, 底数: 新, 预警底数,
    子们: new Map([...组].map(([k, g]) => [k, g.子])),
    首个未录: new Map([...组].flatMap(([k, g]) => (g.首个未录 ? [[k, g.首个未录] as [string, string]] : []))),
  };
}

/**
 * TOP5 一行点进去（11-11）：这个渠道 + 同一段创建时间。线索 = 这段时间新建的项目、不分阶段，所以不带阶段。
 * 时间段写成北京日 createdFrom / createdTo（项目列表、公海页同名同读法，custom-date-range.ts 创建时间段）：
 * 本月 / 本季 = 从第一天起、不写止（看板这两档也没有上限，写成「今天」的话页面开过零点就差几条），自定义 = 那一段，全部 = 不带
 */
export type 时段参数 = { createdFrom: string; createdTo?: string };
export function 看板时段(期: 档, 今: Date, 段?: { from: string; to: string } | null): 时段参数 | null {
  if (期 === 自定义) return 段 ? { createdFrom: 段.from, createdTo: 段.to } : null;
  const 起 = 周期起点(期, 今);
  return 起 ? { createdFrom: beijingDay(起) } : null;
}

/** TOP5 的两个去处：项目列表（channelId）/ 公海页渠道名单（projChannel），都带同一段创建时间 */
export function 榜链接(channelId: string, 时段: 时段参数 | null, 去: "列表" | "公海"): string {
  const q = new URLSearchParams(去 === "列表" ? { channelId } : { projChannel: channelId });
  if (去 === "列表") q.set("stat", "1");
  if (时段?.createdFrom) q.set("createdFrom", 时段.createdFrom);
  if (时段?.createdTo) q.set("createdTo", 时段.createdTo);
  // 看板的「线索」不含补建项目（分档口径），带了时段就带 onlyNew=1，落地名单同样排掉补建，条数对得上
  if (时段?.createdFrom || 时段?.createdTo) q.set("onlyNew", "1");
  return `${去 === "列表" ? "/projects" : "/pool"}?${q}`;
}

/*
 * 进公海（11-04 P-界面-09，只给市场成员 / 市场管理）：每个渠道多一段，读完就懂、不用点进任何一条。
 * - 数什么：项目（= 线索）的进公海留痕（pool-release），一条项目一个档里只算一次，方式和原因认这一档里最近那条。
 *   只数现在还在公海的（客户 11-05（X-10）：被领走、分走、捞回去的不再算）；
 *   导入时没负责人直接落进公海的不算（不是「进」的，是导进来就在）。
 * - 另两种不进公海、也数在这一段里（客户 11-05（X-10）），同样一条项目只算一次：
 *   回收站 = 现在还在回收站里的项目（删的那一刻落档）；验证判无效 = 线索验证最终判了无效、现在还是线索流失的
 *   （终判那一刻落档，没走到终判那段的按复核 / 初判时间）。判无效（还在公海、客户被标无效）和验证判无效分两格，各列各的原因。
 * - 归谁：项目的创建人。市场成员数自己创建的，市场管理数本人 + 实线下属创建的，可按创建人筛（界面上筛，底数按人分好）。
 * - 时间：进公海那一刻落在档里（同看板别的事件按事件时间）；占比 = 进公海条数 ÷ 同档同一批创建人在这个渠道新建的线索，
 *   两边各按各的时间，所以早建晚进的能让占比过 100%，照实写。
 * - 方式：离职交接（成员停用带进来的）/ 超时回收（系统收的）/ 判无效（还在公海、客户被标了无效的，认最近一回进公海）/
 *   其余都是被退回（退回原因 = 留痕里的「回收原因：X」）。判无效、验证判无效的原因取线索验证里写的无效原因，没写不列。
 * - 一条项目同一档里落了好几种（进过公海又删了），认时间最近的那种。
 */
export const 入池方式们 = ["超时回收", "被退回", "回收站", "判无效", "验证判无效", "离职交接"] as const;
export type 入池方式 = (typeof 入池方式们)[number];
/** 原因列几个 */
export const 原因最多 = 3;

export type 看板入池 = { projectId: string; channelId: string | null; creatorId: string; at: Date; 方式: 入池方式; 原因: string | null };
export type 看板线索 = { channelId: string | null; creatorId: string; createdAt: Date };
export type 公海格 = {
  线索: number; 进: number; 方式: Record<入池方式, number>;
  退回因: Record<string, number>; 无效因: Record<string, number>;
  /** 验证判无效的原因（客户 11-05（X-10）：和判无效的分开列） */
  验证无效因: Record<string, number>;
};
/** 档 → 渠道 → 创建人 → 格 */
export type 公海底数 = Partial<Record<档, Record<string, Record<string, 公海格>>>>;

const 空公海格 = (): 公海格 => ({
  线索: 0, 进: 0, 方式: { 超时回收: 0, 被退回: 0, 回收站: 0, 判无效: 0, 验证判无效: 0, 离职交接: 0 }, 退回因: {}, 无效因: {}, 验证无效因: {},
});
/** 哪几种方式列原因、列在哪一格 */
const 因格: Partial<Record<入池方式, "退回因" | "无效因" | "验证无效因">> = { 被退回: "退回因", 判无效: "无效因", 验证判无效: "验证无效因" };

export function 算公海底数(渠道ids: string[], 入池们: 看板入池[], 线索们: 看板线索[], 今: Date = new Date(), 区间?: 看板区间 | null): 公海底数 {
  const 有 = new Set(渠道ids);
  const out: 公海底数 = {};
  for (const [期, 起, 止] of 看板各档(今, 区间)) {
    const 在 = (t: Date) => t.getTime() >= 起 && t.getTime() <= 止;
    const 表: Record<string, Record<string, 公海格>> = {};
    const 格of = (ch: string, who: string) => ((表[ch] ??= {})[who] ??= 空公海格());
    for (const l of 线索们) if (l.channelId && 有.has(l.channelId) && 在(l.createdAt)) 格of(l.channelId, l.creatorId).线索++;
    const 最近 = new Map<string, 看板入池>();
    for (const x of 入池们) {
      if (!x.channelId || !有.has(x.channelId) || !在(x.at)) continue;
      const 旧 = 最近.get(x.projectId);
      if (!旧 || x.at.getTime() > 旧.at.getTime()) 最近.set(x.projectId, x);
    }
    for (const x of 最近.values()) {
      const g = 格of(x.channelId!, x.creatorId);
      g.进++;
      g.方式[x.方式]++;
      const 格 = 因格[x.方式];
      if (格 && x.原因) g[格][x.原因] = (g[格][x.原因] ?? 0) + 1;
    }
    out[期] = 表;
  }
  return out;
}

/** 交给界面的那一包：底数 + 谁在看（市场管理多一个创建人筛选，创建人们 = 本人 + 实线下属） */
export type 看板公海 = { 底: 公海底数; 视角: "市场成员" | "市场管理"; 创建人们: { id: string; name: string }[] };

export type 进公海段 = { 方式: 入池方式; 数: number; 因: { 名: string; 数: number }[] };
export type 进公海行 = { id: string; name: string; 进: number; 线索: number; 占: number | null; 段: 进公海段[] };

const 前几 = (m: Record<string, number>) =>
  Object.entries(m).map(([名, 数]) => ({ 名, 数 })).sort((a, b) => b.数 - a.数 || a.名.localeCompare(b.名, "zh")).slice(0, 原因最多);

/** 看板上的进公海那一段：渠道们 = 列表筛出来的那批；创建人 = 市场管理筛的那位（空 = 圈里全部）。只列进过公海的，多的在前 */
export function 算进公海(渠道们: { id: string; name: string }[], 底: Record<string, Record<string, 公海格>> | undefined, 创建人 = ""): 进公海行[] {
  const out: 进公海行[] = [];
  for (const c of 渠道们) {
    const 合 = 空公海格();
    for (const [who, g] of Object.entries(底?.[c.id] ?? {})) {
      if (创建人 && who !== 创建人) continue;
      合.线索 += g.线索;
      合.进 += g.进;
      for (const k of 入池方式们) 合.方式[k] += g.方式[k] ?? 0;
      for (const 格 of ["退回因", "无效因", "验证无效因"] as const) {
        for (const [n, v] of Object.entries(g[格] ?? {})) 合[格][n] = (合[格][n] ?? 0) + v;
      }
    }
    if (!合.进) continue;
    out.push({
      id: c.id, name: c.name, 进: 合.进, 线索: 合.线索, 占: 比(合.进, 合.线索),
      段: 入池方式们.filter((k) => 合.方式[k] > 0).map((k) => ({
        方式: k, 数: 合.方式[k], 因: 因格[k] ? 前几(合[因格[k]!]) : [],
      })),
    });
  }
  return out.sort((a, b) => b.进 - a.进);
}

/** 一行的明细文字：「超时回收 3；被退回 8：预算不足 5 · 联系不上 3；回收站 1；判无效 1；验证判无效 2：空号 2；离职交接 2」 */
export function 进公海明细(r: Pick<进公海行, "段">): string {
  return r.段.map((d) => `${d.方式} ${d.数}${d.因.length ? `：${d.因.map((x) => `${x.名} ${x.数}`).join(" · ")}` : ""}`).join("；");
}
