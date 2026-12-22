/**
 * 企业版提成（2026-10-26，迁移 051）：算法和取值规整。纯函数，不碰库，界面也能引。
 *
 * 规矩（用户和总控 10-26 定）：
 *   - 底价提成 = 项目底价 × A（默认 2%）；溢价提成 = (成交金额 − 项目底价) × B（默认 30%）。
 *     成交金额低于底价时溢价算 0，不出负数。A、B 是百分数，存 Setting（entCommissionRates），管理员在设置里改
 *   - 成交金额低于底价时按比例折算：底价提成 = 成交金额 × A（11-01 定，不另设值）；金额还没填时照底价预估
 *   - A、B 分内贸、外贸、不限三套（10-27 会议），按项目负责人的业务线（EntMember.line）取；两边都做 / 没设 = 不限。
 *     Setting 里旧的一套平铺值当「不限」，内贸、外贸没存过的跟「不限」一样
 *   - 管理员还能给某个人单设一套（10-28，entCommissionRatesByUser），比业务线那一套优先（取提成比例）
 *   - 成交金额 = 项目的订单展示金额（lib/project/order-amount.ts：订单阶段取合同金额 + 合同币种，合同金额空才用 Project.amount，12-01 客户定；商机、线索阶段的预估仍用 amount）；项目底价由项目负责人在项目的提成表里填（EntCommission.basePrice；10-26 定，老板也不代填）
 *   - 组长（项目负责人）按百分比分给已进组（JOINED）的组员，合计 ≤ 100%，剩下的归组长
 *   - 赢单（商机 → 订单）那一刻按当时的比例把实际提成固定下来；之前只显示预估
 *
 * 叫法照对方表里的原文：项目底价、成交金额、项目溢价、提成比例；预估提成、实际提成是我们这边的说法。
 * 读写在 commission-db.ts
 */
import { 结算底价名, 原底价名 } from "./settle-names";

export type 提成比例 = { 底价比例: number; 溢价比例: number };

/** Setting 里的键 */
export const 提成比例键 = "entCommissionRates";
export const 默认提成比例: 提成比例 = { 底价比例: 2, 溢价比例: 30 };

/** 三套比例：内贸、外贸按负责人的业务线取，其余（两边都做、没设）用不限 */
export const 提成范围们 = ["内贸", "外贸", "不限"] as const;
export type 提成范围 = (typeof 提成范围们)[number];
export type 三套提成比例 = Record<提成范围, 提成比例>;

export function 提成范围of(line: string | null | undefined): 提成范围 {
  return line === "内贸" || line === "外贸" ? line : "不限";
}

/** 钱、百分数都留两位小数 */
export function 两位(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/** 0–100、最多两位小数的百分数；不合规矩返回一句人话 */
export function 百分数问题(v: unknown, 叫法: string): string | null {
  if (typeof v !== "number" || !Number.isFinite(v)) return `${叫法}要填一个数`;
  if (v < 0 || v > 100) return `${叫法}要在 0% 到 100% 之间`;
  if (Math.abs(v * 100 - Math.round(v * 100)) > 1e-6) return `${叫法}最多两位小数`;
  return null;
}

/** Setting 里存的 → 能用的比例；缺的、坏的用默认值补（迁移不写数据，默认值在代码里） */
export function 规整提成比例(v: unknown): 提成比例 {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const 取 = (k: keyof 提成比例) => (百分数问题(o[k], k) ? 默认提成比例[k] : (o[k] as number));
  return { 底价比例: 取("底价比例"), 溢价比例: 取("溢价比例") };
}

/** Setting 里存的 → 三套。新结构逐套规整；旧的平铺一套当「不限」；内贸、外贸缺了跟「不限」一样 */
export function 规整三套提成比例(v: unknown): 三套提成比例 {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const 新结构 = 提成范围们.some((k) => o[k] && typeof o[k] === "object");
  const 不限 = 规整提成比例(新结构 ? o.不限 : o);
  const 取 = (k: "内贸" | "外贸") => (o[k] && typeof o[k] === "object" ? 规整提成比例({ ...不限, ...(o[k] as object) }) : 不限);
  return { 内贸: 取("内贸"), 外贸: 取("外贸"), 不限 };
}

/** 交上来的业务线比例：只带改过的格（T-0749），没带 = 不动库里的；业务线的格不能清空，null 不收 */
export type 三套提成提交 = Partial<Record<提成范围, Partial<提成比例>>>;

export function 三套提成比例问题(v: unknown): string | null {
  const 格式不对 = "提成比例的格式不对，刷新再试";
  const 是对象 = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
  if (!是对象(v) || Object.keys(v).some((k) => !(提成范围们 as readonly string[]).includes(k))) return 格式不对;
  for (const k of 提成范围们) {
    const x = v[k];
    if (x === undefined) continue;
    if (!是对象(x) || Object.keys(x).some((格) => 格 !== "底价比例" && 格 !== "溢价比例")) return `${k}：${格式不对}`;
    for (const [格, 叫法] of [["底价比例", "底价提成比例"], ["溢价比例", "溢价提成比例"]] as const) {
      const 错 = x[格] === undefined ? null : 百分数问题(x[格], 叫法);
      if (错) return `${k}：${错}`;
    }
  }
  return null;
}

/**
 * 按人单设（10-28 用户「以销售个人为单位」）：管理员给某个人单独定 A / B，存 Setting（entCommissionRatesByUser），
 * userId → 单设的那几项。取比例的顺序：负责人单设的 → 负责人业务线那一套 → 默认 2% / 30%；
 * 只设了一项的，另一项跟业务线那一套。离职（不在组织里）的人的条目留在库里，读的时候不算
 */
export const 按人提成比例键 = "entCommissionRatesByUser";
/**
 * 每人选结算口径（T-0497，E-1149 b）：除了底价比例、溢价比例，每人还可存「口径」和「结算金额比例」。
 * 口径只有两种：底价（默认 = 现状，没存 = 底价）、结算金额（整单一个比例：成交金额 × 结算金额比例）。「底价」不存，存的只有「结算金额」
 */
export const 结算口径们 = ["底价", "结算金额"] as const;
export type 结算口径 = (typeof 结算口径们)[number];
export type 单设比例 = Partial<提成比例> & { 口径?: "结算金额"; 结算金额比例?: number };
export type 按人提成比例 = Record<string, 单设比例>;

/** 和三套一样的规整规矩：坏的那项不要（跟业务线走），一项都没剩的人整条不要；给了 在职 就把不在职的人去掉 */
export function 规整按人提成比例(v: unknown, 在职?: (userId: string) => boolean): 按人提成比例 {
  const 出: 按人提成比例 = {};
  if (!v || typeof v !== "object" || Array.isArray(v)) return 出;
  for (const [uid, x] of Object.entries(v as Record<string, unknown>)) {
    if (!uid || !x || typeof x !== "object" || Array.isArray(x)) continue;
    if (在职 && !在职(uid)) continue;
    const o = x as Record<string, unknown>;
    const 一人: 单设比例 = {};
    for (const k of ["底价比例", "溢价比例", "结算金额比例"] as const) if (!百分数问题(o[k], k)) 一人[k] = o[k] as number;
    if (o.口径 === "结算金额") 一人.口径 = "结算金额";
    if (一人.底价比例 != null || 一人.溢价比例 != null || 一人.结算金额比例 != null || 一人.口径) 出[uid] = 一人;
  }
  return 出;
}

/** 交上来的按人设置：只带改过的那几项（没带 = 不动库里的），null = 清空、跟业务线；不是 null 的要是 0–100、最多两位小数 */
export type 按人提成提交 = Record<string, { 底价比例?: number | null; 溢价比例?: number | null; 口径?: 结算口径 | null; 结算金额比例?: number | null }>;

export function 按人提成比例问题(v: unknown, 叫: (userId: string) => string = () => "有一个人"): string | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return "按人设置的格式不对，刷新再试";
  for (const [uid, x] of Object.entries(v as Record<string, unknown>)) {
    if (!uid || !x || typeof x !== "object" || Array.isArray(x)) return "按人设置的格式不对，刷新再试";
    const o = x as Record<string, unknown>;
    if (o.口径 != null && !结算口径们.includes(o.口径 as 结算口径)) return `${叫(uid)}：结算口径只能选「底价」或「结算金额」`;
    for (const [k, 叫法] of [["底价比例", "底价提成比例"], ["溢价比例", "溢价提成比例"], ["结算金额比例", "结算金额提成比例"]] as const) {
      if (o[k] == null) continue;
      const 错 = 百分数问题(o[k], 叫法);
      if (错) return `${叫(uid)}：${错}`;
    }
  }
  return null;
}

/** 某个负责人此刻该用的比例。按人 要先按在职规整过（规整按人提成比例 给 在职） */
export function 取提成比例(
  三套: 三套提成比例, 按人: 按人提成比例, userId: string, line: string | null | undefined,
): { 比例: 提成比例; 范围: 提成范围; 单设: "全部" | "部分" | null } {
  const 范围 = 提成范围of(line);
  const 线 = 三套[范围];
  const 人 = Object.hasOwn(按人, userId) ? 按人[userId] : undefined;
  const 底 = 人?.底价比例, 溢 = 人?.溢价比例;
  const 比例 = { 底价比例: 底 ?? 线.底价比例, 溢价比例: 溢 ?? 线.溢价比例 };
  return { 比例, 范围, 单设: 底 != null && 溢 != null ? "全部" : 底 != null || 溢 != null ? "部分" : null };
}

/** 两个开关此刻的状态（调用方用 结算口径开关() 取；纯函数里只收布尔，好测） */
export type 口径开关 = { 每人选: boolean; 隐底价: boolean };

/**
 * 某个负责人此刻按哪个口径结算（T-0497；T-0696 起隐藏结算底价不再强制口径）。顺序：
 *   - 「每人选结算口径」没开 = 底价（现状，不管库里存了什么）
 *   - 开着 = 他自己选的，没选过 = 底价；「隐藏结算底价」不改口径（E-1486 第一步、E-1508 03：只管销售看不到，不强制单比例，每人仍可选两段算法或结算金额 × 比例）
 * 隐藏结算底价是「每人选」的子项：父没开时子不生效（和多合同、汇率同一规矩）
 */
export function 取结算口径(按人: 按人提成比例, userId: string, 开关: 口径开关): { 口径: 结算口径; 结算金额比例: number | null; 缘由: "没开" | "按人" | "默认" } {
  if (!开关.每人选) return { 口径: "底价", 结算金额比例: null, 缘由: "没开" };
  const 人 = Object.hasOwn(按人, userId) ? 按人[userId] : undefined;
  const 比例 = 人?.结算金额比例 ?? null;
  return 人?.口径 === "结算金额" ? { 口径: "结算金额", 结算金额比例: 比例, 缘由: "按人" } : { 口径: "底价", 结算金额比例: null, 缘由: "默认" };
}

/**
 * 底价对这位看的人藏不藏（T-0696，E-1508 01 / 03、E-1509 二-2、E-1513 2）：只有「隐藏结算底价」开着才藏。
 * 开着时看得到的只有：财务（名单内）、系统管理员（一律看，调用方判好传布尔），和按底价提成的负责人本人；别的人（销售、销售管理、已进组的组员不论什么角色）都藏
 */
export function 底价对我隐藏(隐底价开: boolean, 我: { 一律看: boolean; 是负责人: boolean }, 负责人口径: 结算口径): boolean {
  if (!隐底价开 || 我.一律看) return false;
  return !(我.是负责人 && 负责人口径 === "底价");
}

/** 已固定的按结算金额口径的提成（比例 null = 老的底价行在隐藏结算底价时只给合计） */
export type 结算金额实际 = { 成交金额: number; 结算金额比例: number | null; 合计: number; 固定于: string; 按算式?: number; /** 按结算金额固定、比例对这位看的人藏（T-0696） */ 比例隐?: true };

export type 结算金额算式 = { 成交金额: number; 结算金额比例: number; 合计: number };

/** 结算金额口径：整单 成交金额 × 结算金额比例。没配比例、成交金额没填（≤ 0）都不出数 */
export function 算结算金额提成(成交金额: number | null | undefined, 比例: number | null | undefined): 结算金额算式 | null {
  if (比例 == null || !Number.isFinite(比例)) return null;
  if (成交金额 == null || !Number.isFinite(成交金额) || 成交金额 <= 0) return null;
  return { 成交金额, 结算金额比例: 比例, 合计: 两位((成交金额 * 比例) / 100) };
}

export type 提成算式 = { 成交金额: number; 项目底价: number; 项目溢价: number; 底价提成: number; 溢价提成: number; 合计: number };

/** 成交金额填了且低于项目底价：底价提成按成交金额折算 */
export function 低于底价(成交金额: number, 项目底价: number): boolean {
  return 成交金额 > 0 && 成交金额 < 项目底价;
}

/** 按比例算一次提成。底价没填 → null（不出数） */
export function 算提成(成交金额: number | null | undefined, 项目底价: number | null | undefined, 比例: 提成比例): 提成算式 | null {
  if (项目底价 == null || !Number.isFinite(项目底价)) return null;
  const 成交 = Number.isFinite(成交金额) ? (成交金额 as number) : 0;
  const 溢价 = Math.max(0, 两位(成交 - 项目底价));
  const 底价提成 = 两位(((低于底价(成交, 项目底价) ? 成交 : 项目底价) * 比例.底价比例) / 100);
  const 溢价提成 = 两位((溢价 * 比例.溢价比例) / 100);
  return { 成交金额: 成交, 项目底价, 项目溢价: 溢价, 底价提成, 溢价提成, 合计: 两位(底价提成 + 溢价提成) };
}

/** 项目底价：空 = 清掉；要 ≥ 0、最多两位小数 */
/** 更正已固定提成的原因：必填，最多这么多字 */
export const 更正原因上限 = 200;

/** 更正已固定的实际提成：新金额和底价一样的规矩（不能空），原因必填 */
export function 更正问题(金额: unknown, 原因: unknown): string | null {
  if (金额 === null || 金额 === undefined) return "要填更正后的实际提成";
  const 金额问题 = 底价问题(金额);
  if (金额问题) return 金额问题.replace("项目底价", "实际提成");
  const 说 = typeof 原因 === "string" ? 原因.trim() : "";
  if (!说) return "要写更正原因";
  if (说.length > 更正原因上限) return `更正原因最多 ${更正原因上限} 个字`;
  return null;
}

/** 底价填没填只认这一处（T-0785，Even E-1540 第 4 条「必须大于 0」）：大于 0 才算填了；库里以前存的 0 当没填，不改库 */
export const 有效底价 = (v: number | null | undefined): number | null => (v != null && v > 0 ? v : null);
/** 页面上显示的底价：旧的 0 按没填显示；提成已经固定的照旧显示固定时的数 */
export const 显示底价 = (c: { basePrice: number | null; fixedAt?: Date | null } | null | undefined): number | null => (c?.fixedAt ? c.basePrice : 有效底价(c?.basePrice));

/** 名：「财务管理」开着且订单阶段叫「结算底价」，其余叫「项目底价」 */
export function 底价问题(v: unknown, 名: typeof 结算底价名 | typeof 原底价名 = 原底价名): string | null {
  if (v === null) return null;
  if (typeof v !== "number" || !Number.isFinite(v)) return `${名}要填一个数`;
  if (v < 0) return `${名}不能是负数`;
  if (v > 1e12) return `${名}太大了`;
  if (Math.abs(v * 100 - Math.round(v * 100)) > 1e-6) return `${名}最多两位小数`;
  return null;
}

/** 一份分配：组员 id → 百分数。组长自己不占一行 */
export type 分配 = Record<string, number>;

/** 每个人的比例要 0–100，合计（按分算成整数比，免得 0.1 + 0.2 的小数尾巴）不能超过 100% */
export function 分配问题(分: 分配): string | null {
  let 合 = 0;
  for (const v of Object.values(分)) {
    const 错 = 百分数问题(v, "提成比例");
    if (错) return 错;
    合 += Math.round(v * 100);
  }
  return 合 > 10000 ? `合计超过 100%（现在是 ${两位(合 / 100)}%），剩下的才归项目负责人` : null;
}

export type 每人一份 = { userId: string; 比例: number; 金额: number | null; 组长: boolean };

/**
 * 合计按比例分到人：组员各拿自己那份（两位小数），剩下的（含零头）都归组长。
 * 只算还在组里（JOINED）的人：退组、没同意的那份回到组长。合计 null（底价没填）时金额都是 null
 */
export function 分到每人(合计: number | null, 组长: string, 分: { userId: string; percent: number }[], 在组: ReadonlySet<string>): 每人一份[] {
  const 组员 = 分.filter((s) => s.userId !== 组长 && 在组.has(s.userId) && s.percent > 0);
  const 他们 = 组员.map((s) => ({ userId: s.userId, 比例: s.percent, 金额: 合计 == null ? null : 两位((合计 * s.percent) / 100), 组长: false }));
  const 剩比例 = 两位(100 - 组员.reduce((a, s) => a + Math.round(s.percent * 100), 0) / 100);
  const 剩金额 = 合计 == null ? null : 两位(合计 - 他们.reduce((a, s) => a + (s.金额 ?? 0), 0));
  return [{ userId: 组长, 比例: Math.max(0, 剩比例), 金额: 剩金额, 组长: true }, ...他们];
}

/** 项目详情上的提成卡（服务端算好给界面；没开企业版、看不了的人拿到 null） */
export type 提成卡 = {
  币种: string;
  /** 现在的成交币种（和 成交金额 配对，「现在项目金额」一格用它；币种 是提成自己的币种，开着且已固定时 = 固定时的底价币种，可能不同） */
  成交币种: string;
  /** 现在项目上的金额；固定了以后看 实际.成交金额 */
  成交金额: number;
  /** 成交金额从哪来（结算 / 合同 / 预计）；只在「财务管理」开着时给，关着不带 */
  成交来源?: "结算" | "合同" | "预计";
  项目底价: number | null;
  /** 现在设置里的比例（预估按它算）：按负责人业务线取的那一套；隐底价时不给（配合合计、成交金额能反推底价） */
  比例: 提成比例 | null;
  /** 用的哪一套（单设了的话，没设的那项按这一套） */
  范围: 提成范围;
  /** 负责人有没有单设的比例（10-28）：全部 = 两项都单设，部分 = 只设了一项；没有 = null */
  单设?: "全部" | "部分" | null;
  预估: 提成算式 | null;
  /** 合同币种与金额币种不同且底价已填：预估不算、不固定，卡上显示这句 */
  提示?: string;
  /** 赢单时固定下来的；没赢单 = null */
  实际: (提成算式 & { 比例: 提成比例; 固定于: string; 按算式?: number }) | null;
  /** 按实际（固定了）或预估分到每个人；组长排第一 */
  每人: (每人一份 & { name: string })[];
  /** 标了「提成已线下结清」（E-564）：不在系统计提，预估 / 实际 / 每人都是空；没标 = null */
  线下结清: { 时刻: string } | null;
  /** 订单结局是「异常状态」（E-789）：不算业绩、不算提成，预估 / 实际 / 每人都是空；改回进程恢复。不是异常 = 没有这一项 */
  异常不计?: true;
  /** 系统管理员：没标且没固定时能标，标了能撤销 */
  能标线下结清: boolean;
  /** 「待判定」（E-566）：老订单还在推进时打的，不阻断、不算提成；结清时销售管理选线下 / 系统算。没打 = null；预估 / 实际 / 每人同样是空 */
  待判定: { 时刻: string } | null;
  /** 待判定、结局已是交付结清、且是销售管理 / 系统管理员：摆「线下已结清」「系统算」两个按钮 */
  能判待判定: boolean;
  /** 组长、管理员能改分配 */
  能改: boolean;
  /** 这个人此刻能不能写底价（不能写底价话）：负责人本人；订单阶段财务只补空的（T-0696） */
  能填底价: boolean;
  /** 「财务管理」开着的订单阶段由按底价提成的负责人本人填（E-1540 第 5 条）：底价框摆在提成卡上。币 = 现在存会记的币种，看到的 = 存的时候带回去核对的 */
  本人填?: { 币: string; 看到的: { 结算币种: string | null; 底价: number | null; 底价币种: string | null } };
  /** 只有总管理员能更正已固定的实际提成 */
  能更正: boolean;
  /** 能分给的人：已进组的组员（不含组长） */
  组员: { userId: string; name: string }[];
  /** 存着的分配（编辑框的初值） */
  分配: 分配;
  /** 已在订单阶段、底价还没填（M-提成-01：醒目提醒，不拦）；按结算金额口径结算的人、隐藏结算底价开着时不标 */
  待补底价?: boolean;
  /** 负责人此刻的结算口径（T-0497）：每人选结算口径没开 = 底价 */
  口径: 结算口径;
  /** 结算金额口径的比例；null = 待配比例（不出数、不固定） */
  结算金额比例: number | null;
  /** 结算金额口径的预估 / 实际；底价口径都是 null */
  结算金额预估: (Omit<结算金额算式, "结算金额比例"> & { /** null = 比例对这位看的人藏 */ 结算金额比例: number | null }) | null;
  结算金额实际: 结算金额实际 | null;
  /** 隐藏结算底价开着、且这位在藏的范围里（底价对我隐藏）：不给底价、预估明细、比例、单设，不能填底价（T-0696） */
  隐底价?: true;
  /** 结算金额比例配了、但对这位看的人藏（隐底价开着的销售管理、组员）：只给合计，和「待配比例」分开 */
  比例隐?: true;
  /** 只在 隐底价 且负责人按底价提成时给：预估只给合计，算不出来 = null */
  预估合计?: number | null;
};

/**
 * 实际提成那一行括号里的口径说明（T-0497）。已固定的行不随换口径改：换口径后卡上头部是新口径，固定行仍是旧口径，这里标清「换口径前按底价固定」。
 * 底价口径固定的行（实际）：当前口径是结算金额时加注；隐藏结算底价开着时按底价固定过的行（结算金额实际、没比例）只给合计，换过口径的才标换口径前。
 * 已更正的行（按算式）不在这里说，调用方先判
 */
export function 固定行说明(t: Pick<提成卡, "口径" | "实际" | "结算金额实际">): string | null {
  if (t.结算金额实际) {
    if (t.结算金额实际.结算金额比例 != null) return `赢单时按结算金额 × ${t.结算金额实际.结算金额比例}% 固定`;
    if (t.结算金额实际.比例隐) return "赢单时按结算金额固定，已固定的不变；这里只给合计";
    return t.口径 === "结算金额" ? "赢单时按底价固定，这是换口径前固定的，已固定的不变；隐藏底价后只给合计" : "赢单时固定，已固定的不变；这里只给合计";
  }
  if (t.实际) return `赢单时按 底价 ${t.实际.比例.底价比例}% / 溢价 ${t.实际.比例.溢价比例}% 固定${t.口径 === "结算金额" ? "，这是换口径前固定的，已固定的不变" : ""}`;
  return null;
}
