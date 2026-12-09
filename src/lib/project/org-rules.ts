/**
 * 企业版的组织规则（2026-10-24）：项目公海持有上限、超时回收、节点必填等。每条规则都是开关，默认全关——
 * 通用的 20–30 人 B2B 团队不开也照旧用；要的团队老板在「设置 → 项目模式」里自己打开。
 * 存在 Setting 的 orgRules 一个 key 里（业务配置 getBusiness 会丢掉不认识的 key，不混进去）。
 * 这里只管规整，界面也引（不能碰 prisma）；读写库在 org-rules-store.ts，规矩在 lib/project/db.ts 里用
 */
import { 阶段们 } from "./nodes";
import { 出口叫法上限, 团队版字典, 企业版字典, 企业版旧名换新名, 按本套名, type 出口叫法改动, type 阶段字典 } from "./stage-dict";
import { 必填项名们, 能配必填的节点 } from "./required";

/** 持有上限最多填多少：防手滑多打几个 0。填满 999 = 不限（10-26 用户定）：分配、领取、指派都不再卡这个人 */
export const 上限最大 = 999;
/** 这个数算不算「不限」 */
export const 是不限 = (n: number | null | undefined): boolean => typeof n === "number" && n >= 上限最大;
/** 培育计划、无效原因字数上限最多填多少（M-节点-03）：防手滑多打几个 0；不设 = null = 不限 */
export const 字数上限最大 = 2000;
/** 节点处理时长最多填多少天 */
export const 时长最大 = 365;
/** 能设处理时长的节点：线索、商机阶段的；订单阶段永远不回收。两套字典的并集（企业版 10-31 改了名，两套的名字都认） */
export const 能设时长的节点: readonly string[] = [
  ...new Set([...团队版字典.节点们.线索, ...团队版字典.节点们.商机, ...企业版字典.节点们.线索, ...企业版字典.节点们.商机]),
];
/** 再加改名表里的旧名（库里存过的 key，如当天上线版本存的 方案确认）：读配置时别被丢掉，读出来再按本套名换新名 */
const 时长旧名们 = Object.keys(企业版旧名换新名).filter((k) => 能设时长的节点.includes(企业版旧名换新名[k]) && !能设时长的节点.includes(k));
const 认得的时长节点: readonly string[] = [...能设时长的节点, ...时长旧名们];
/** 两套字典里的全部节点 */
const 全部节点们: readonly string[] = [团队版字典, 企业版字典].flatMap((d) => [...d.节点们.线索, ...d.节点们.商机, ...d.节点们.订单]);


/**
 * 往前推节点谁能推（企业版，10-26 决定 #18）：
 *   - 负责人可推（默认）：负责人本人往前推（11-01 C2：上级只看、只转让，不改内容）
 *   - 仅上级推：负责人有直属上级时本人推不动，只给直属上级往前推这一步（11-01 闭环，不然谁都推不动）
 * 往后退、点结局不归这条管；跨阶段单向、出口有限照旧。跟「按组织架构看客户」开关走（lib/project/db.ts 直属才推）
 */
export const 推进权限们 = ["负责人可推", "仅上级推"] as const;
export type 推进权限 = (typeof 推进权限们)[number];

/**
 * 客户名下有多个项目时，两级公海怎么走（企业版，10-27 对方批注 p8 两条路线；10-27 晚会议定固定路线 2，不再二选一）：
 *   - 项目可转让（路线 1）：只有这个项目进出项目公海，客户留在原负责人名下；只有单项目客户才跟着项目进出客户公海
 *   - 客户可转让（路线 2）：客户是一个整体，项目进项目公海 → 客户连同名下别的项目一起进客户公海；
 *     领这个项目 → 客户和别的项目一起领过来。客户名下有订单阶段、还没结束的项目时不跟着进（订单不进公海）
 * 单项目客户两条路线一样。规矩在 lib/enterprise/pool-link.ts。
 * 路线 1 只留着认旧数据：存着项目可转让的读出来也是客户可转让，改成项目可转让报错
 */
export const 不能单独转项目 = "项目随客户整体转让，不能单独转让一个项目";
export const 多项目客户走法们 = ["项目可转让", "客户可转让"] as const;
export type 多项目客户走法 = (typeof 多项目客户走法们)[number];

/** 按业务线设持有上限能设的线（同 assign-line 的 线；这里不引它，避免循环引用） */
export const 持有上限业务线们 = ["内贸", "外贸"] as const;
export type 持有上限业务线 = (typeof 持有上限业务线们)[number];

export type 组织规则 = {
  公海: {
    /** 开了才算持有上限；关着时谁都能领、能指派，不限个数 */
    持有上限开: boolean;
    /** 没单独设的人用这个 */
    默认上限: number;
    /** 按人单独设（userId → 个数），0 = 这个人不能再多拿 */
    每人上限: Record<string, number>;
    /** 客户名下有多个项目时公海怎么走，见 多项目客户走法们 */
    多项目客户: 多项目客户走法;
    /**
     * 按业务线设上限（留的口子，设置页没有入口、默认不启用）：启用 = true 且这条线设了值时，查这条线的持有上限取线上的值；
     * 没启用、没设这条线、或查的时候没给业务线，都取上面「每人上限 / 默认上限」的值（行为和没有这个字段一样）。
     * 没存过 = 不带这个字段（规整组织规则 只在存过时才带），所以老规则对象、整份比较的老用例都不受影响
     */
    按线上限?: { 启用: boolean; 上限: Partial<Record<持有上限业务线, number>> };
  };
  超时回收: {
    /** 开了才回收；关着时节点时长存着不用，项目沟通也不强制填下一步时间 */
    开: boolean;
    /** 节点名 → 最长处理天数；没设的节点不回收。企业版这一套 = 内贸（「暂不分配」、老数据没填业务线的也按它，C7） */
    节点天数: Record<string, number>;
    /**
     * 外贸项目的节点天数（企业版，11-01 清单 C7）：项目业务线（lib/enterprise/assign-line.ts 项目业务线）是外贸时先看这一套；
     * 这一套里没设的节点 = 跟内贸一样（上线前只有一套时长，外贸默认取同样的值，行为不变）。
     * 规整组织规则 读出来总有（没存过 = {}）；可选只为了老的手写规则对象不用改
     */
    外贸节点天数?: Record<string, number>;
    /**
     * 计时起算日（YYYY-MM-DD，10-31）：所有项目从这天起才开始计超时，之前的日子不算。
     * 实际起点 = max(原来的起点, 起算日)；null = 不设，照原来的起点算
     */
    起算日: string | null;
    /**
     * 「仅记录用」的项目也超时回收（X-147，默认关）：关着时来源仅记录用、还停在潜客培育的项目不收（timeout.ts 超时回收日）；
     * 开着照普通项目收。规整组织规则 读出来总有；可选只为了老的手写规则对象不用改
     */
    仅记录用也回收?: boolean;
  };
  节点推进: {
    /** 开了、节点配了必填才按必填自动推进（lib/project/required.ts）；关着时配的清单存着不用 */
    开: boolean;
    /** 节点名 → 必填哪几样（required.ts 的 必填项们）；没配的节点照原来手动推 */
    必填: Record<string, string[]>;
    /**
     * 生效时刻（ISO 瞬间，11-19 客户第 25 题）：开关第一次从关变开时记下，只管这之后新建的项目（required.ts 节点推进管）；
     * 之前建的存量照关着时一样手动推、不拦、不自动推。关了再开不刷新（不然关开一次就把中间新建的放掉）。
     * null = 没记过：关着从没开过，或这次改动前就开着的老数据（老数据照原来全管，现网行为不变）。
     * 规整组织规则 读出来总有；可选只为了老的手写规则对象不用改。
     * 客户 11-19 改口（「不论是存量项目还是新增项目都需要按这一规则执行」）之后只在 范围 =「新建」时才看它
     */
    生效于?: string | null;
    /**
     * 管哪些项目（客户 11-19：「不论是存量项目还是新增项目都需要按这一规则执行」；我们的理解：存量、新建都管（待客户确认））：「全部」= 存量、新建一起按必填走（默认）；
     * 「新建」= 只管 生效于 之后新建的（第 25 题那版，留作设置项，要回去时在设置里改一下就行）。
     * 规整组织规则 读出来总有；没存过 / 存坏了 = 全部。可选只为了老的手写规则对象不用改，没写 = 全部
     */
    范围?: 节点推进范围;
  };
  阶段: {
    /** 往前推节点谁能推，见 推进权限们 */
    推进权限: 推进权限;
    /** 每个阶段两个出口的叫法 [走成, 没走成]，null = 用字典里的（stage-dict.ts 字典of 合上）；只换说法，存的结局不变 */
    出口叫法: 出口叫法改动;
    /** 开了：线索、商机两个阶段的前两个节点，各要在这个节点上记过至少一条沟通才能往后推（10-27，默认关） */
    前两节点要沟通: boolean;
    /**
     * 「仅记录用」（X-147，客户 11-17 提、11-18 选 A，默认关）：开着时，记沟通没项目时点「新建项目 / 去建项目」建的项目默认勾「仅记录用」，
     * 停在潜客培育、来源记仅记录用，不算在推、不进统计（system-created.ts 仅记录用来源）。关着 = 这两处建的照旧是普通项目（c2 现有行为）。
     * 可选只为了老的手写规则对象不用改；规整组织规则 读出来总有
     */
    仅记录用?: boolean;
    /**
     * 隐藏潜客培育（Even E-789 四、M-节点-12，默认关；正式库默认不打开）：开着时市场「暂不分配 / 待认领」的项目停在线索验证、潜客培育的必填并到线索验证（默认选填）、
     * 销售初判去掉「还需培育」、统计「潜客培育」并进线索验证。已停在潜客培育的在推项目不随开关自动挪：设置里先出清单、确认后才挪（nurture-hide-move.ts）。
     * 关回只恢复显示，不回挪。可选只为老的手写规则对象不用改
     */
    隐藏潜客培育?: boolean;
    /**
     * 需求状态补全期（M-权限-07，默认关）：导入的老项目需求状态几乎全空，给负责人一段时间自己补。
     * 开着时只有经理（主管）、老板、总管理员能往前推进程，负责人本人、直属上级都不行；填齐必填也不自动推。
     * 记沟通、改字段、往后退、终止照旧（lib/project/db.ts 补全期不给）
     */
    需求补全期: boolean;
    /**
     * 字数上限（M-节点-03，客户更新版 B2：数据交接期不设上限，正式使用后由管理员设；覆盖原来写死的各 200）：
     * 培育计划 = MQL 不合格 / 还需培育时写的下一步计划内容（lib/project/mql.ts），无效原因 = 线索验证判无效、字典空着自由写的那句（lead-verify.ts）。
     * null = 不设（默认），设了 1–字数上限最大
     */
    培育计划上限: number | null;
    无效原因上限: number | null;
  };
  /** 客户三态（M-公海-16 起），见 三态规则 */
  三态: 三态规则;
};

/**
 * 一套三态天数（M-公海-16、M-公海-17），都从计时基准日数起：
 *   - 沉睡：第几天进沉睡（示例 90）
 *   - 待回收：第几天进待回收（示例 180），要比沉睡大
 *   - 进公海：进待回收以后再满几天自动进客户公海（示例 30，即第 210 天）
 */
export type 三态天数 = { 沉睡: number; 待回收: number; 进公海: number };

/**
 * 客户三态的设置（M-公海-16～M-公海-31）：钟挂在客户身上，活跃 / 沉睡 / 待回收，唯一的自动动作是待回收满期进客户公海。
 * 这里只有设置项；算法、夜扫、提醒在别处。每个数后台可改、不发版，改前改后的值记在操作日志里（三态改动摘要，M-公海-31）
 */
export type 三态规则 = {
  /** 开了才按客户计三态；默认关 */
  开: boolean;
  /** 内贸、外贸各一套；同一客户两种项目都有时取较长的一套（M-公海-25），没项目 / 暂不分配按内贸 */
  内贸: 三态天数;
  外贸: 三态天数;
  /**
   * 成交过的客户（M-公海-21）只换活跃段：第几天进沉睡（默认 365）。后两段不单存，
   * 从这个客户适用的内贸 / 外贸那套推：待回收 = 活跃段 + 那套的（待回收 − 沉睡），进公海再 + 那套的进公海天数，
   * 默认即 365 / 455 / 485；提醒链也用同一条（客户 11-12「一套函数、只换活跃段天数入参，不要写两套」）
   */
  成交: { 活跃段: number };
  /** 「我还在跟」/「写理由继续持有」（M-公海-19）：每次只把提醒推后几天、同一客户累计最多几次、合计最多顺延几天 */
  继续持有: { 每次天数: number; 累计次数: number; 累计天数: number };
  /** 换负责人归零的上限（M-公海-20）：窗口月数之内已经转让满这么多次，再转就不归零；改了只对之后的转让生效 */
  转让归零: { 次数: number; 窗口月数: number };
  /**
   * 冷项目（M-公海-22），四个数都是「项目没动静的天数」：满几天标冷、满几天起抄直属上级、满几天给负责人三选一、满几天推条线总管理。
   * 口径原话是「标冷后第 30 天起抄上级」，这里换算成没动静第 120 天，和客户那条线对齐
   */
  冷项目: { 标冷: number; 抄上级: number; 三选一: number; 推总管理: number };
};
/** 三态里装数字的那几块 */
export type 三态数块名 = Exclude<keyof 三态规则, "开">;

// 超时计时起算日没有默认值（12-05 起代码里不写死日期）：只认组织规则里存的；没存过 = 不设，照原来的起点算

/** 起算日只认 YYYY-MM-DD 且是真日子 */
export function 是起算日(v: unknown): v is string {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [y, m, d] = v.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

/** 三态各个天数最多填多少（十年）：防手滑多打几个 0 */
export const 三态天数最大 = 3650;

/** 默认值取口径里的数：普通客户 90 / 180 / 30，成交客户 365，继续持有 30 天 × 3 次 = 90 天，12 个月内转让满 2 次不再归零，冷项目 90 / 120 / 180 / 210 */
export const 默认三态规则: 三态规则 = {
  开: false,
  内贸: { 沉睡: 90, 待回收: 180, 进公海: 30 },
  外贸: { 沉睡: 90, 待回收: 180, 进公海: 30 },
  成交: { 活跃段: 365 },
  继续持有: { 每次天数: 30, 累计次数: 3, 累计天数: 90 },
  转让归零: { 次数: 2, 窗口月数: 12 },
  冷项目: { 标冷: 90, 抄上级: 120, 三选一: 180, 推总管理: 210 },
};

type 三态数项 = readonly [键: string, 最小: number, 最大: number, 叫法: string];
/**
 * 进公海下限 1（客户可自定义，原来 21）：待回收提醒日随天数排（tri-state.ts 待回收提醒日：≥21 天三次按 N/3、3–20 天三次按天数均分、1–2 天每天一次），
 * 该发的提醒都发过且到第 N 天才进公海（M-公海-17）
 */
export const 进公海最小 = 1;
const 三态天数项: readonly 三态数项[] = [["沉睡", 1, 三态天数最大, "进入沉睡待定的天数"], ["待回收", 2, 三态天数最大, "进入即将回收的天数"], ["进公海", 进公海最小, 365, "进入即将回收后进公海的天数"]];
/** 每块有哪几个数、各自的范围和界面上的叫法（规整、校验、操作日志摘要共用） */
const 三态数块: { readonly [K in 三态数块名]: { 叫法: string; 项: readonly 三态数项[] } } = {
  内贸: { 叫法: "内贸客户", 项: 三态天数项 },
  外贸: { 叫法: "外贸客户", 项: 三态天数项 },
  成交: { 叫法: "成交客户", 项: [["活跃段", 1, 三态天数最大, "正常跟进段天数"]] },
  继续持有: { 叫法: "继续持有", 项: [["每次天数", 1, 365, "每次推后天数"], ["累计次数", 1, 99, "累计次数"], ["累计天数", 1, 三态天数最大, "累计天数"]] },
  转让归零: { 叫法: "转让归零上限", 项: [["次数", 1, 99, "次数"], ["窗口月数", 1, 120, "窗口月数"]] },
  冷项目: { 叫法: "冷项目", 项: [["标冷", 1, 三态天数最大, "标冷天数"], ["抄上级", 1, 三态天数最大, "抄上级天数"], ["三选一", 1, 三态天数最大, "三选一天数"], ["推总管理", 2, 三态天数最大, "推总管理天数"]] },
};
export const 三态数块名们 = Object.keys(三态数块) as 三态数块名[];

/** 一块里几个数互相对不对得上；对不上给一句话（改的时候报出来，读的时候整块退默认） */
function 三态块不通(块: 三态数块名, v: Record<string, number>): string | null {
  const 叫 = 三态数块[块].叫法;
  if (块 === "继续持有") return v.累计天数 < v.每次天数 ? `${叫}的累计天数不能小于每次推后天数` : null;
  if (块 === "转让归零" || 块 === "成交") return null;
  if (块 === "冷项目") return v.标冷 <= v.抄上级 && v.抄上级 <= v.三选一 && v.三选一 < v.推总管理 ? null : `${叫}的四个天数要从小到大：标冷 ≤ 抄上级 ≤ 三选一 < 推总管理`;
  return v.待回收 > v.沉睡 ? null : `${叫}进入即将回收的天数要大于进入沉睡待定的天数`;
}

/** 读存着的三态块：没有这块（旧存档）= 全默认、开关关；单个数坏了退那个数的默认，一块里对不上整块退默认 */
function 规整三态块(raw: unknown): 三态规则 {
  const a = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const 出 = { 开: a.开 === true } as Record<string, unknown>;
  for (const 块 of 三态数块名们) {
    const 默认 = 默认三态规则[块] as Record<string, number>;
    const 存 = { ...(a[块] && typeof a[块] === "object" ? a[块] : {}) } as Record<string, unknown>;
    // 11-12 之前的成交块存的是三个数（沉睡 / 待回收 / 进公海）：只取沉睡那个当活跃段，后两段改成从内外贸那套推
    if (块 === "成交" && 存.活跃段 === undefined && 存.沉睡 !== undefined) 存.活跃段 = 存.沉睡;
    const v: Record<string, number> = {};
    for (const [k, 最小, 最大] of 三态数块[块].项) v[k] = 整数(存[k], 最小, 最大) ?? 默认[k];
    出[块] = 三态块不通(块, v) ? { ...默认 } : v;
  }
  return 出 as 三态规则;
}

/**
 * 改三态设置的操作日志摘要：每个改了的数都带改前 → 改后（M-公海-31「改过的历史值保留」，事后查得到哪天是按几天算的）。
 * 一个都没变也留一句，看得出有人存过
 */
export function 三态改动摘要(旧: 三态规则, 新: 三态规则): string {
  const 变: string[] = [];
  if (旧.开 !== 新.开) 变.push(`开关 ${旧.开 ? "开" : "关"} → ${新.开 ? "开" : "关"}`);
  for (const 块 of 三态数块名们) {
    const a = 旧[块] as Record<string, number>, b = 新[块] as Record<string, number>;
    for (const [k, , , 叫] of 三态数块[块].项) if (a[k] !== b[k]) 变.push(`${三态数块[块].叫法}${叫} ${a[k]} → ${b[k]}`);
  }
  return `组织规则：客户三态${新.开 ? "开" : "关"}，${变.length ? 变.join("，") : "没有改动"}`;
}

/** 节点推进管哪些项目：全部（默认）/ 只管开启之后新建的 */
export const 节点推进范围们 = ["全部", "新建"] as const;
export type 节点推进范围 = (typeof 节点推进范围们)[number];

export const 默认组织规则: 组织规则 = {
  公海: { 持有上限开: false, 默认上限: 30, 每人上限: {}, 多项目客户: "客户可转让" },
  超时回收: { 开: false, 节点天数: {}, 外贸节点天数: {}, 起算日: null, 仅记录用也回收: false },
  节点推进: { 开: false, 必填: {}, 生效于: null, 范围: "全部" },
  阶段: { 推进权限: "负责人可推", 出口叫法: {}, 前两节点要沟通: false, 仅记录用: false, 隐藏潜客培育: false, 需求补全期: false, 培育计划上限: null, 无效原因上限: null },
  三态: 默认三态规则,
};

/** 规整一个出口叫法：去空格，空的 = null；太长 / 不是字串返回 undefined（读的时候丢掉，改的时候报错） */
function 一个叫法(v: unknown): string | null | undefined {
  if (v === null || v === undefined) return null;
  if (typeof v !== "string") return undefined;
  const t = v.trim();
  if (!t) return null;
  return t.length > 出口叫法上限 ? undefined : t;
}

/** 出口叫法整份规整：每个阶段两个都空就不留；坏的 → error（读的时候忽略那个阶段） */
function 规整出口叫法(raw: unknown): 出口叫法改动 | { error: string } {
  if (!raw || typeof raw !== "object") return { error: "结束状态叫法格式不对，刷新再试" };
  const 出: Record<string, [string | null, string | null]> = {};
  for (const [s, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!(阶段们 as readonly string[]).includes(s)) return { error: `没有「${s}」这个阶段` };
    if (v === null || v === undefined) continue;
    if (!Array.isArray(v) || v.length !== 2) return { error: "结束状态叫法格式不对，刷新再试" };
    const 成 = 一个叫法(v[0]), 没成 = 一个叫法(v[1]);
    if (成 === undefined || 没成 === undefined) return { error: `${s}阶段的结束状态叫法请填 1–${出口叫法上限} 个字` };
    if (成 && 成 === 没成) return { error: `${s}阶段两个结束状态不能叫一样的名字` };
    if (成 || 没成) 出[s] = [成, 没成];
  }
  return 出;
}

/** 存着的节点推进生效时刻：认得出的 ISO 瞬间才算（坏的当没记过） */
function 是瞬间(v: unknown): v is string {
  return typeof v === "string" && /^\d{4}-\d{2}-\d{2}T/.test(v) && Number.isFinite(Date.parse(v));
}

function 整数(v: unknown, 最小: number, 最大: number): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  if (!Number.isInteger(n) || n < 最小 || n > 最大) return null;
  return n;
}

/**
 * 把存着的（或界面传来的）规整成完整的一份：缺的、坏的、超出范围的都退回默认，不认识的 key 丢掉。
 * 读的时候用它兜底，写之前用 规整改动 报错。
 * 字典 = 这套（读、存时传 字典of(企业版())）：节点天数、必填的旧节点名 key 换成这套的新名
 */
export function 规整组织规则(raw: unknown, 字典: 阶段字典 = 团队版字典): 组织规则 {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const 公海 = (r.公海 && typeof r.公海 === "object" ? r.公海 : {}) as Record<string, unknown>;
  const 每人: Record<string, number> = {};
  if (公海.每人上限 && typeof 公海.每人上限 === "object") {
    for (const [uid, v] of Object.entries(公海.每人上限 as Record<string, unknown>)) {
      const n = 整数(v, 0, 上限最大);
      if (uid && n !== null) 每人[uid] = n;
    }
  }
  const 线上限: Partial<Record<持有上限业务线, number>> = {};
  const 线原 = (公海.按线上限 && typeof 公海.按线上限 === "object" ? 公海.按线上限 : {}) as Record<string, unknown>;
  if (线原.上限 && typeof 线原.上限 === "object") {
    for (const 线 of 持有上限业务线们) {
      const n = 整数((线原.上限 as Record<string, unknown>)[线], 0, 上限最大);
      if (n !== null) 线上限[线] = n;
    }
  }
  const 超时 = (r.超时回收 && typeof r.超时回收 === "object" ? r.超时回收 : {}) as Record<string, unknown>;
  const 读天数 = (raw: unknown): Record<string, number> => {
    const 出: Record<string, number> = {};
    if (raw && typeof raw === "object") {
      for (const [node, v] of Object.entries(raw as Record<string, unknown>)) {
        const n = 整数(v, 1, 时长最大);
        if (认得的时长节点.includes(node) && n !== null) 出[node] = n;
      }
    }
    return 出;
  };
  const 天数 = 读天数(超时.节点天数);
  const 外贸天数 = 读天数(超时.外贸节点天数);
  const 推进 = (r.节点推进 && typeof r.节点推进 === "object" ? r.节点推进 : {}) as Record<string, unknown>;
  const 必填: Record<string, string[]> = {};
  if (推进.必填 && typeof 推进.必填 === "object") {
    for (const [node, v] of Object.entries(推进.必填 as Record<string, unknown>)) {
      if (!能配必填的节点.includes(node) || !Array.isArray(v)) continue;
      const 项 = [...new Set(v.filter((x): x is string => typeof x === "string" && 必填项名们.includes(x)))];
      if (项.length) 必填[node] = 项;
    }
  }
  return {
    公海: {
      持有上限开: 公海.持有上限开 === true,
      默认上限: 整数(公海.默认上限, 1, 上限最大) ?? 默认组织规则.公海.默认上限,
      每人上限: 每人,
      // 固定路线 2：存着的旧值不认
      多项目客户: 默认组织规则.公海.多项目客户,
      ...(线原.启用 === true || Object.keys(线上限).length ? { 按线上限: { 启用: 线原.启用 === true, 上限: 线上限 } } : {}),
    },
    超时回收: {
      开: 超时.开 === true,
      节点天数: 按本套名(天数, 字典),
      外贸节点天数: 按本套名(外贸天数, 字典),
      // 存着合法日期就用它；没存过 / 存坏了 / 存 null / "" = 不设
      起算日: 是起算日(超时.起算日) ? 超时.起算日 : null,
      仅记录用也回收: 超时.仅记录用也回收 === true,
    },
    节点推进: { 开: 推进.开 === true, 必填: 按本套名(必填, 字典), 生效于: 是瞬间(推进.生效于) ? 推进.生效于 : null, 范围: 推进.范围 === "新建" ? "新建" : "全部" },
    阶段: 规整阶段块(r.阶段),
    三态: 规整三态块(r.三态),
  };
}

function 规整阶段块(raw: unknown): 组织规则["阶段"] {
  const a = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const 叫法: Record<string, readonly [string | null, string | null]> = {};
  if (a.出口叫法 && typeof a.出口叫法 === "object") {
    // 一个阶段一个阶段过：坏了的那个阶段丢掉，别的照留
    for (const [s, v] of Object.entries(a.出口叫法 as Record<string, unknown>)) {
      const r = 规整出口叫法({ [s]: v });
      if (!("error" in r) && r[s as keyof 出口叫法改动]) 叫法[s] = r[s as keyof 出口叫法改动]!;
    }
  }
  return {
    推进权限: (推进权限们 as readonly unknown[]).includes(a.推进权限) ? (a.推进权限 as 推进权限) : 默认组织规则.阶段.推进权限,
    出口叫法: 叫法,
    前两节点要沟通: a.前两节点要沟通 === true,
    仅记录用: a.仅记录用 === true,
    隐藏潜客培育: a.隐藏潜客培育 === true,
    需求补全期: a.需求补全期 === true,
    培育计划上限: 整数(a.培育计划上限, 1, 字数上限最大),
    无效原因上限: 整数(a.无效原因上限, 1, 字数上限最大),
  };
}

export type 规则改动 = {
  /** 每人上限里传 null = 这个人不单独设了 */
  公海?: Partial<Omit<组织规则["公海"], "每人上限">> & { 每人上限?: Record<string, number | null> };
  /** 节点天数整份替换（界面每次带全），传 null / 空的节点 = 不设、不回收；外贸节点天数同样整份替换，空的节点 = 跟内贸一样（C7） */
  超时回收?: { 开?: boolean; 节点天数?: Record<string, number | string | null>; 外贸节点天数?: Record<string, number | string | null>; 起算日?: string | null; 仅记录用也回收?: boolean };
  /** 必填整份替换（界面每次带全），传 null / 空的节点 = 不配、照原来手动推 */
  节点推进?: { 开?: boolean; 必填?: Record<string, string[] | null>; 范围?: 节点推进范围 };
  /** 出口叫法整份替换（界面每次带全） */
  阶段?: { 推进权限?: 推进权限; 出口叫法?: Record<string, readonly [string | null, string | null] | null>; 前两节点要沟通?: boolean; 仅记录用?: boolean; 隐藏潜客培育?: boolean; 需求补全期?: boolean; 培育计划上限?: number | null; 无效原因上限?: number | null };
  /** 三态：只改传了的那几个数；每个数都必填，传空 / 越界报错 */
  三态?: { 开?: boolean } & { [K in 三态数块名]?: Partial<Record<keyof 三态规则[K], number | string>> };
};

/**
 * 老板在界面上改了一部分：先挑出填错的报出来（不偷偷改成默认），再合到现在的那份上。
 * 每人上限整份替换（界面每次带全），传 null 的人 = 删掉单独设置、回到默认
 */
export function 合上改动(现在: 组织规则, 改: 规则改动, 此刻: Date = new Date()): 组织规则 | { error: string } {
  if (!改 || typeof 改 !== "object") return { error: "要改什么？" };
  const 公海 = { ...现在.公海 };
  if (改.公海 !== undefined) {
    const g = 改.公海;
    if (!g || typeof g !== "object") return { error: "要改什么？" };
    if (g.持有上限开 !== undefined) {
      if (typeof g.持有上限开 !== "boolean") return { error: "持有上限开关只能开或关" };
      公海.持有上限开 = g.持有上限开;
    }
    if (g.默认上限 !== undefined) {
      const n = 整数(g.默认上限, 1, 上限最大);
      if (n === null) return { error: `默认持有上限请填 1–${上限最大} 的整数` };
      公海.默认上限 = n;
    }
    if (g.每人上限 !== undefined) {
      if (!g.每人上限 || typeof g.每人上限 !== "object") return { error: "单独设的上限格式不对，刷新再试" };
      const 每人: Record<string, number> = {};
      for (const [uid, v] of Object.entries(g.每人上限 as Record<string, unknown>)) {
        if (v === null || v === undefined || v === "") continue;
        const n = 整数(v, 0, 上限最大);
        if (n === null) return { error: `单独设的上限请填 0–${上限最大} 的整数` };
        每人[uid] = n;
      }
      公海.每人上限 = 每人;
    }
    if (g.多项目客户 !== undefined) {
      if (g.多项目客户 !== 默认组织规则.公海.多项目客户) return { error: 不能单独转项目 };
    }
    if (g.按线上限 !== undefined) {
      const x = g.按线上限;
      if (!x || typeof x !== "object" || typeof x.启用 !== "boolean" || !x.上限 || typeof x.上限 !== "object") return { error: "按业务线设的上限格式不对，刷新再试" };
      const 上限: Partial<Record<持有上限业务线, number>> = {};
      for (const 线 of 持有上限业务线们) {
        const v = (x.上限 as Record<string, unknown>)[线];
        if (v === null || v === undefined || v === "") continue;
        const n = 整数(v, 0, 上限最大);
        if (n === null) return { error: `按业务线设的上限请填 0–${上限最大} 的整数` };
        上限[线] = n;
      }
      公海.按线上限 = { 启用: x.启用, 上限 };
    }
  }
  const 超时回收 = { ...现在.超时回收 };
  if (改.超时回收 !== undefined) {
    const t = 改.超时回收;
    if (!t || typeof t !== "object") return { error: "要改什么？" };
    if (t.开 !== undefined) {
      if (typeof t.开 !== "boolean") return { error: "超时回收开关只能开或关" };
      超时回收.开 = t.开;
    }
    const 认天数 = (raw: unknown, 哪套: string): { 天数: Record<string, number> } | { error: string } => {
      if (!raw || typeof raw !== "object") return { error: "进程时长格式不对，刷新再试" };
      const 天数: Record<string, number> = {};
      for (const [node, v] of Object.entries(raw as Record<string, unknown>)) {
        if (!能设时长的节点.includes(node)) return { error: `「${node}」不是线索、商机阶段的进程，不能设处理时长` };
        if (v === null || v === undefined || v === "") continue;
        const n = 整数(v, 1, 时长最大);
        if (n === null) return { error: `${哪套}「${node}」的处理时长请填 1–${时长最大} 的整数（天）` };
        天数[node] = n;
      }
      return { 天数 };
    };
    if (t.节点天数 !== undefined) {
      const 认 = 认天数(t.节点天数, "");
      if ("error" in 认) return { error: 认.error };
      超时回收.节点天数 = 认.天数;
    }
    if (t.外贸节点天数 !== undefined) {
      const 认 = 认天数(t.外贸节点天数, "外贸");
      if ("error" in 认) return { error: 认.error };
      超时回收.外贸节点天数 = 认.天数;
    }
    if (t.起算日 !== undefined) {
      if (t.起算日 === null || t.起算日 === "") 超时回收.起算日 = null;
      else if (!是起算日(t.起算日)) return { error: "起算日请填 YYYY-MM-DD 的日期" };
      else 超时回收.起算日 = t.起算日;
    }
    if (t.仅记录用也回收 !== undefined) {
      if (typeof t.仅记录用也回收 !== "boolean") return { error: "「仅记录用也回收」的开关只能开或关" };
      超时回收.仅记录用也回收 = t.仅记录用也回收;
    }
  }
  const 节点推进 = { ...现在.节点推进 };
  if (改.节点推进 !== undefined) {
    const t = 改.节点推进;
    if (!t || typeof t !== "object") return { error: "要改什么？" };
    if (t.开 !== undefined) {
      if (typeof t.开 !== "boolean") return { error: "节点推进开关只能开或关" };
      // 从关变开、以前没记过生效时刻：记下此刻（只管这之后新建的项目）；关了再开保留第一次的，不刷新
      if (t.开 && !现在.节点推进.开 && !现在.节点推进.生效于) 节点推进.生效于 = 此刻.toISOString();
      节点推进.开 = t.开;
    }
    if (t.范围 !== undefined) {
      if (!(节点推进范围们 as readonly unknown[]).includes(t.范围)) return { error: "节点推进管哪些项目只能选全部项目或开启之后新建的" };
      节点推进.范围 = t.范围;
      // 开着时改成「只管新建的」、以前没记过生效时刻（这次改动前就开着的老数据）：从此刻算，不然判不出谁是新建的
      if (t.范围 === "新建" && 节点推进.开 && !节点推进.生效于) 节点推进.生效于 = 此刻.toISOString();
    }
    if (t.必填 !== undefined) {
      if (!t.必填 || typeof t.必填 !== "object") return { error: "必填清单格式不对，刷新再试" };
      const 必填: Record<string, string[]> = {};
      for (const [node, v] of Object.entries(t.必填 as Record<string, unknown>)) {
        if (!能配必填的节点.includes(node)) {
          return { error: 全部节点们.includes(node) ? `「${node}」不能配必填（最后一个进程由人点成功交付）` : `「${node}」不是项目的进程，刷新再试` };
        }
        if (v === null || v === undefined) continue;
        if (!Array.isArray(v)) return { error: "必填清单格式不对，刷新再试" };
        const 坏 = v.find((x) => typeof x !== "string" || !必填项名们.includes(x));
        if (坏 !== undefined) return { error: `「${String(坏)}」不是能选的必填项，刷新再试` };
        const 项 = [...new Set(v as string[])];
        if (项.length) 必填[node] = 项;
      }
      节点推进.必填 = 必填;
    }
  }
  const 阶段 = { ...现在.阶段 };
  if (改.阶段 !== undefined) {
    const a = 改.阶段;
    if (!a || typeof a !== "object") return { error: "要改什么？" };
    if (a.推进权限 !== undefined) {
      if (!(推进权限们 as readonly unknown[]).includes(a.推进权限)) return { error: `往前推权限只能选${推进权限们.join("或")}` };
      阶段.推进权限 = a.推进权限;
    }
    if (a.出口叫法 !== undefined) {
      const r = 规整出口叫法(a.出口叫法);
      if ("error" in r) return r;
      阶段.出口叫法 = r;
    }
    if (a.前两节点要沟通 !== undefined) {
      if (typeof a.前两节点要沟通 !== "boolean") return { error: "前两个进程要沟通的开关只能开或关" };
      阶段.前两节点要沟通 = a.前两节点要沟通;
    }
    if (a.仅记录用 !== undefined) {
      if (typeof a.仅记录用 !== "boolean") return { error: "「仅记录用」的开关只能开或关" };
      阶段.仅记录用 = a.仅记录用;
    }
    if (a.隐藏潜客培育 !== undefined) {
      if (typeof a.隐藏潜客培育 !== "boolean") return { error: "「隐藏潜客培育」的开关只能开或关" };
      阶段.隐藏潜客培育 = a.隐藏潜客培育;
    }
    if (a.需求补全期 !== undefined) {
      if (typeof a.需求补全期 !== "boolean") return { error: "需求状态补全期的开关只能开或关" };
      阶段.需求补全期 = a.需求补全期;
    }
    for (const [k, 叫] of [["培育计划上限", "培育计划"], ["无效原因上限", "无效原因"]] as const) {
      const v = a[k] as unknown;
      if (v === undefined) continue;
      if (v === null || v === "") { 阶段[k] = null; continue; }
      const n = 整数(v, 1, 字数上限最大);
      if (n === null) return { error: `${叫}字数上限请填 1–${字数上限最大} 的整数（空着 = 不设）` };
      阶段[k] = n;
    }
  }
  const 三态 = { ...现在.三态 } as 三态规则;
  if (改.三态 !== undefined) {
    const t = 改.三态 as Record<string, unknown>;
    if (!t || typeof t !== "object") return { error: "要改什么？" };
    if (t.开 !== undefined) {
      if (typeof t.开 !== "boolean") return { error: "客户三态开关只能开或关" };
      三态.开 = t.开;
    }
    for (const 块 of 三态数块名们) {
      if (t[块] === undefined) continue;
      const g = t[块] as Record<string, unknown>;
      if (!g || typeof g !== "object") return { error: "客户三态的设置格式不对，刷新再试" };
      const { 叫法, 项 } = 三态数块[块];
      const 坏 = Object.keys(g).find((k) => !项.some(([键]) => 键 === k));
      if (坏 !== undefined) return { error: `客户三态的${叫法}里没有「${坏}」这一项，刷新再试` };
      const v = { ...(现在.三态[块] as Record<string, number>) };
      for (const [k, 最小, 最大, 叫] of 项) {
        if (g[k] === undefined) continue;
        const n = 整数(g[k], 最小, 最大);
        if (n === null) return { error: `${叫法}的${叫}请填 ${最小}–${最大} 的整数` };
        v[k] = n;
      }
      const 不通 = 三态块不通(块, v);
      if (不通) return { error: 不通 };
      (三态 as Record<string, unknown>)[块] = v;
    }
  }
  return { ...现在, 公海, 超时回收, 节点推进, 阶段, 三态 };
}

/** 负责人本人能不能往前推（推进权限，lib/project/db.ts 往前推不给 用） */
export function 负责人可推(规则: 组织规则): boolean {
  return 规则.阶段.推进权限 === "负责人可推";
}

/** 这个人的持有上限；没开上限、或者他的上限填的 999 = null（不限）。业务线：口子，现有调用都不传 */
export function 持有上限of(规则: 组织规则, userId: string, 业务线?: 持有上限业务线 | null): number | null {
  if (!规则.公海.持有上限开) return null;
  // 按业务线设（默认不启用）：启用且这条线设了值才取线上的；其余一律取按人设的值（下面两行）
  const 线 = 业务线 && 规则.公海.按线上限?.启用 ? 规则.公海.按线上限.上限[业务线] : undefined;
  if (线 !== undefined) return 是不限(线) ? null : 线;
  const n = 规则.公海.每人上限[userId] ?? 规则.公海.默认上限;
  return 是不限(n) ? null : n;
}

/**
 * 开持有上限之前的预览（设置页开关，10-30）：照现在存的默认 / 每人上限算，已经到了上限的有几位（到了就领不了公海、不能再被指派，同 超上限）。
 * 持有 = 每人手上线索 / 商机阶段、还在跟的项目数（设置页给的那份）
 */
export function 到上限的人数(公海: 组织规则["公海"], 持有: Record<string, number>, 人们: readonly string[]): number {
  return 人们.filter((id) => {
    const n = 公海.每人上限[id] ?? 公海.默认上限;
    return !是不限(n) && (持有[id] ?? 0) >= n;
  }).length;
}
