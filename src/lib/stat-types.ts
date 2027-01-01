/** 统计里几处共用的小类型（T-1706）。只放类型，不引任何东西 */
export type 转化 = { 分子: number; 分母: number; 比例: number | null };
export type 分布条 = { 名: string; 数: number };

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
  /** 多合同开着、订单取合同合计时：合计里别的币种各一份（主币种在 amount / currency）；累计成交各进各的币种。关着不给 */
  别币?: { 币种: string; 数: number }[];
  /** 线索验证的判定（EntLeadVerify.verdict）；没有那一行 = null / 不给（当没判）。有效线索 只认「有效线索」 */
  判定?: string | null;
  /** 市场判定（E-951，起算后最近一次）：合格 / 不合格；没判 = null；开关关着不给（不给 = 列表不带这两个数、界面不变） */
  市场判?: "合格" | "不合格" | null;
  /** 项目创建时间：按时间段（本月 / 本季 / 自定义）算列表统计时用（2D），不给只进「全部」 */
  createdAt?: Date;
  /** 补建的（老客户补的潜客培育，project-core/system-created.ts）：不是这段时间新建的，分档的「关联项目」不算它，「全部」照算、只是不进两个转化率 */
  补建?: boolean;
  /** 待认领（project-core/pending-claim.ts，E-564）：11-17 补建批次里没人接手的。不进任何一格统计，只在 渠道统计.待认领 里单列个数 */
  待认领?: boolean;
  /** 建项目时落在哪个阶段（建项目那条节点日志的 toPhase）；不给当「线索」——手动建、线索转项目、向导都从线索起 */
  起步阶段?: string;
  /** 节点日志里到过的阶段（每条 toPhase）；不给就只看眼下的 phase */
  到过阶段们?: string[];
  /** 节点日志的到哪、何时（2D）：按时间段算商机、订单、成交时取「头一回到」的时间，同看板 channel-dash.ts 商机时间 / 订单时间 */
  节点们?: { toPhase: string; at: Date }[];
  /** 签约日期（188）：填了订单时间 / 成交额落段就取它 */
  signDate?: Date | null;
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
  /** 市场判定（E-951）：这批里市场判过的（合格 + 不合格）/ 其中判合格的；开关关着不给；MQL 合格率 = 合格 ÷ 判过，见 市场合格率() */
  市场判过?: number;
  市场判合格?: number;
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
/** 能点开看名单的那几个数（落到哪个阶段见 channel-stats.ts 名单键们） */
export type 名单键 = "关联线索" | "有效线索" | "关联商机" | "关联订单" | "关联项目";

/* 渠道看板（口径见 packs/channels/lib/channel-dash.ts 文件头） */
export type 周期 = "本月" | "本季" | "全部";
/** 三个预设之外多一个「自定义」（channel-dash.ts 自定义） */
export type 档 = 周期 | "自定义";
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
  /** 补建的（老客户补的潜客培育，project-core/system-created.ts）：不是这段时间新建的，分档（本月 / 本季 / 自定义）的「总线索」不算它，「全部」照算、只是不进两个转化率 */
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

/** 一笔已确认的退款（项目页用；没确认、已撤回的不传进来） */
export type 已退款 = { paymentId: string; currency: string; amount: number };
