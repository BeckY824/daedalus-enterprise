/**
 * 企业版渠道两层（2026-11-08）：主渠道 + 子渠道。纯函数，客户端组件也 import；读写库在 channel-main.ts。
 *
 * - 主渠道一张表（EntChannelMain）：名字、可设子渠道、支持自拓、分类、启用。两个开关互不相关。
 *   分类存的就是中文大类名（11-08 主渠道清单的大类，如「三方平台」「自有阵地」「转介绍」），主渠道表里只显示、不在页面上改。
 * - 原来的每个渠道（Channel）算一个子渠道，挂在主渠道下（Channel.mainId）。Channel.platform 存主渠道名，
 *   Channel.name 仍是全称「主渠道|子渠道」；子渠道留空（单一入口）时全称就是主渠道名。
 *   客户、项目、统计、导入照旧认 Channel，不用改。
 * - 子渠道命名：平台账号类写账号名，展会写「年份+展会名」，单一入口留空（表单里的提示）。
 * - 运营策略（Channel.strategies）：字典 channelStrategy 里多选，存 JSON 数组。
 */
import { 拆来源 } from "@/lib/enterprise/channel-name";
import { 合并统计, type 渠道统计 } from "@/lib/enterprise/channel-stats";

/** 主渠道名最多几个字（全称上限 80 里要给子渠道留地方） */
export const 主渠道名上限 = 40;

/** 子渠道名的写法提示，表单和导入都用这一句 */
export const 子渠道提示 = "平台账号写账号名；展会写「年份+展会名」，如 2026广交会；单一入口留空";

/** 老渠道名拆主 / 子：按第一个「|」或全角「｜」拆，拆不开整段当主渠道 */
export function 拆主子(全称: string): { 主: string; 子: string } {
  const s = (全称 ?? "").trim();
  const m = s.match(/^(.*?)\s*[|｜]\s*(.*)$/);
  if (!m || !m[1].trim()) return { 主: s, 子: "" };
  return { 主: m[1].trim(), 子: m[2].trim() };
}

/** 从全称和主渠道名取子渠道名：全称就是主渠道名 = 没有子渠道（留空） */
export function 子渠道名(全称: string, 主渠道: string | null | undefined): string {
  const a = (主渠道 ?? "").trim();
  if (!a) return 拆主子(全称).子;
  const 全 = (全称 ?? "").trim();
  if (全 === a) return "";
  for (const 分 of ["|", "｜"]) if (全.startsWith(a + 分)) return 全.slice(a.length + 1).trim();
  return 拆来源(全, a);
}

/** 库里的运营策略（JSON 数组文字）读成数组；坏的、空的给 [] */
export function 读策略(json: string | null | undefined): string[] {
  if (!json) return [];
  try {
    const v: unknown = JSON.parse(json);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.trim() !== "") : [];
  } catch {
    return [];
  }
}

/** 运营策略数组写回库：去空、去重；空数组存 null */
export function 写策略(们: readonly string[] | null | undefined): string | null {
  const 净 = [...new Set((们 ?? []).map((x) => (typeof x === "string" ? x.trim() : "")).filter(Boolean))];
  return 净.length ? JSON.stringify(净) : null;
}

export type 主渠道行 = {
  id: string;
  name: string;
  allowSub: boolean;
  selfDev: boolean;
  category: string | null;
  active: boolean;
  sort: number;
  /** 主渠道负责人（迁移 118，P-渠道-10）：User.id；空 = 还没指定。改它不回写子渠道和已有客户 */
  ownerId?: string | null;
  /** 负责人名字（读主渠道们 带出来，只显示用）；人已经不在了给 null */
  ownerName?: string | null;
  /** 主渠道的渠道属性 = 获客方式（迁移 118，P-渠道-11）：字典 channelAttr 的名字 */
  attr?: string | null;
};

/** 主渠道表「分类」那一格：存的就是中文大类名，原样显示；没分类写「—」 */
export function 分类文字(category: string | null | undefined): string {
  return category?.trim() || "—";
}

/**
 * 「历史渠道」组（P-渠道-06，11-10）：主渠道的分类写成这四个字 = 已启用、只承载历史客户，新数据不得选。
 * 不另加字段：分类本来就存中文大类名，主渠道表「分类」列照样显示「历史渠道」。
 * 历史渠道照常启用（老客户、老项目照样显示、筛选），只是新建表单、AI 新线索、导入模板的可选清单里不列，服务端新建线索也拒。
 * 统计（E-1186）：按渠道分组 / 排名的统计里不出现（渠道页统计与看板、总览按渠道、报表按渠道 / 来源维度，都调 渠道不进分组统计）；
 * 不按渠道分组的总数（客户总数、项目总数）照常计入。渠道页列表仍列出并标「历史专用」，统计列显示「—」。
 */
export const 历史渠道分类 = "历史渠道";

/** 这个主渠道分类是不是「历史渠道」组（前后空格不算） */
export function 是历史渠道(category: string | null | undefined): boolean {
  return (category ?? "").trim() === 历史渠道分类;
}

/**
 * 这个渠道要不要从「按渠道分组 / 排名」的统计里拿掉（E-1186）：挂在「历史渠道」主渠道下的就拿掉。
 * 所有按渠道分组的统计（渠道页、看板、总览、报表）只调这一个；渠道没挂主渠道、查不到 = 不拿掉
 */
export function 渠道不进分组统计(c: { main?: { category: string | null } | null } | null | undefined): boolean {
  return 是历史渠道(c?.main?.category);
}

/**
 * 子渠道名「历史（未分店）」（E-1239 / E-1243）：库里形如「淘宝|历史（未分店）」，只在低效渠道预警里排除（名单和「全员平均」两边都去掉），
 * 总数、漏斗、TOP5、首页 AI 照算。判定只认拆出来的子渠道名（括号全 / 半角都认），主渠道名叫这个不算。和「历史渠道」主渠道分类是两回事
 */
export const 历史未分店子渠道名 = "历史（未分店）";
export function 是历史未分店(全称: string | null | undefined): boolean {
  return 拆主子(全称 ?? "").子.replace(/\(/g, "（").replace(/\)/g, "）").replace(/\s+/g, "") === 历史未分店子渠道名;
}

/** 新数据选了历史渠道时的报错（表单、导入、服务端同一句） */
export function 历史渠道报错(全称: string): string {
  return `「${全称}」是历史渠道，只承载历史客户，新数据不能选`;
}

/**
 * 来源列只显示主渠道（P-渠道-01，11-10）：有 platform（两层后 = 主渠道名）用它，老数据没有就按竖线拆全称取前半段。
 * 不带「|」「｜」；全称为空给空串
 */
export function 主渠道显示名(全称: string | null | undefined, platform?: string | null): string {
  return platform?.trim() || 拆主子(全称 ?? "").主;
}

/**
 * 全称显示规整（P-渠道-01）：没子渠道、或子渠道和主渠道同名时只显示主渠道，不留尾巴上的「|」；
 * 有子渠道的统一显示成「主|子」（半角，和库里拼的一样）
 */
export function 渠道显示名(全称: string | null | undefined): string {
  const { 主, 子 } = 拆主子(全称 ?? "");
  return !子 || 子 === 主 ? 主 : `${主}|${子}`;
}

/**
 * 渠道「启用」的派生口径（P-渠道-13，11-17 复盘第 7 类）：自己开着、且挂的主渠道没停用；没挂主渠道的只看自己。
 * 列表、详情、状态筛选、来源下拉、服务端校验（新数据渠道不行、存客户 / 项目来源）都调这一个，不各算各的。
 * 两种行都认：库里读出来带 main（{ active }）的，和渠道页上已经算好「主停用」标的（ChannelsView 的行）。
 * 库里查询的同口径条件是 channel-main.ts 的 启用渠道条件（tests/ent-channel-derived.test.ts 对拍）
 */
export type 启用依据 = { active: boolean; main?: { active: boolean } | null; 主停用?: boolean };
export function 渠道启用(c: 启用依据): boolean {
  return c.active && c.main?.active !== false && !c.主停用;
}

/** 详情里「渠道状态」那一格：停用写清是自己停的还是主渠道停的 */
export function 渠道状态文字(c: 启用依据): "启用" | "停用" | "停用（主渠道已停用）" {
  return 渠道启用(c) ? "启用" : c.active ? "停用（主渠道已停用）" : "停用";
}

/** 渠道页「按主渠道」看时的一行（P-渠道-01 附.5 统计按两层） */
export type 主渠道汇总 = {
  /** 行键：挂了主渠道的是主渠道 id，还没补挂的老渠道按主渠道名归一组 */
  id: string;
  name: string;
  mainId: string | null;
  子渠道数: number;
  /** 主渠道启用着（没补挂的：底下有一个启用的子渠道就算） */
  active: boolean;
  历史: boolean;
  /** 主渠道自己的负责人、渠道属性（迁移 118）；没填、或这一行是还没补挂主渠道的老渠道 = null */
  负责人id: string | null;
  负责人: string | null;
  属性: string | null;
  统计: 渠道统计;
};

/**
 * 把（已经筛过的）子渠道行按主渠道并成一行：统计用 合并统计；没补挂主渠道的老渠道按全称前半段归组。
 * 顺序跟着行里第一次出现的顺序走
 */
export function 按主渠道汇总(
  行们: readonly { name: string; platform: string | null; mainId?: string | null; active: boolean; 统计?: 渠道统计 }[],
  主渠道们: readonly 主渠道行[],
): 主渠道汇总[] {
  const 主表 = new Map(主渠道们.map((m) => [m.id, m]));
  const 组 = new Map<string, { 名: string; mainId: string | null; 启用: boolean; 统计们: 渠道统计[]; 数: number }>();
  for (const r of 行们) {
    const m = r.mainId ? 主表.get(r.mainId) : undefined;
    const 名 = m?.name ?? 主渠道显示名(r.name, r.platform);
    const 键 = m ? m.id : `名:${名}`;
    const g = 组.get(键) ?? 组.set(键, { 名, mainId: m?.id ?? null, 启用: false, 统计们: [], 数: 0 }).get(键)!;
    g.数 += 1;
    if (r.统计) g.统计们.push(r.统计);
    if (!m && r.active) g.启用 = true;
  }
  return [...组.entries()].map(([键, g]) => {
    const m = g.mainId ? 主表.get(g.mainId) : undefined;
    return { id: 键, name: g.名, mainId: g.mainId, 子渠道数: g.数, active: m ? m.active : g.启用, 历史: 是历史渠道(m?.category), ...主归属(m), 统计: 合并统计(g.统计们) };
  });
}

/** 主渠道自己的负责人、属性：有负责人 id 但人查不到名字的，名字给 null（界面写「已不在的成员」） */
function 主归属(m: 主渠道行 | undefined): Pick<主渠道汇总, "负责人id" | "负责人" | "属性"> {
  return { 负责人id: m?.ownerId || null, 负责人: m?.ownerId ? m.ownerName ?? null : null, 属性: m?.attr?.trim() || null };
}

/** 渠道页那几个筛选，加上「主渠道」那一项（都是空串 = 没筛） */
export type 主渠道筛选 = { kw: string; attr: string; ownerId: string; active: string; creator?: string; 主?: string };

/**
 * 一个子渠道都没有的主渠道（迁移 118，P-渠道-10 / P-渠道-11）：按主渠道看时各出一行，子渠道数 0、统计全 0，
 * 不然定了负责人、获客方式的主渠道在渠道页上找不到。按主渠道汇总 只并得出有子渠道的，这里补剩下的，接在它后面。
 * 筛选看主渠道自己的：关键词搜名字和属性，属性、负责人精确，状态 on / off，选了某个主渠道就只剩它；
 * 筛了创建人的一个都不出（主渠道不记创建人）。有子 = 全部子渠道（没筛过的）挂着的主渠道 id
 */
export function 只有主渠道的(主渠道们: readonly 主渠道行[], 有子: ReadonlySet<string>, f: 主渠道筛选): 主渠道汇总[] {
  if (f.creator) return [];
  const k = f.kw.trim().toLowerCase();
  return 主渠道们
    .filter((m) =>
      !有子.has(m.id) &&
      (!f.主 || m.id === f.主) &&
      (!k || [m.name, m.attr].some((x) => (x ?? "").toLowerCase().includes(k))) &&
      (!f.attr || m.attr === f.attr) &&
      (!f.ownerId || m.ownerId === f.ownerId) &&
      (!f.active || (f.active === "on") === m.active))
    .map((m) => ({ id: m.id, name: m.name, mainId: m.id, 子渠道数: 0, active: m.active, 历史: 是历史渠道(m.category), ...主归属(m), 统计: 合并统计([]) }));
}

/**
 * 子渠道自己没填属性的，沿用主渠道的（迁移 118，P-渠道-11）：渠道页读出行之后过一遍，列表、属性筛选、看板「按属性分布」吃的都是沿用后的。
 * 只是读的时候带出来，不回写库；自己填了的不动，主渠道也没填的还是空
 */
export function 沿用主渠道属性<T extends { attr: string | null; mainId?: string | null }>(行们: readonly T[], 主渠道们: readonly 主渠道行[]): T[] {
  const 主属性 = new Map(主渠道们.map((m) => [m.id, m.attr?.trim() || null]));
  return 行们.map((r) => (r.attr?.trim() ? r : { ...r, attr: (r.mainId ? 主属性.get(r.mainId) : null) ?? null }));
}

/**
 * 只有主渠道（一个子渠道都没有）的主渠道在来源选择里怎么选（P-渠道-01「没有子渠道时只有一个子渠道名留空的入口」）：
 * 清单里给它摆一行占位，id =「main:主渠道 id」、名字就是主渠道名（两级选择里落在第一列，不用再点第二级）。
 * 存的时候服务端（channel-main.ts 的 落到渠道）才在它下面建那条子渠道名留空的渠道，客户 / 项目照老样子挂这条渠道。
 * 没人选过的主渠道不建，渠道数不会凭空多出来
 */
export const 主渠道入口前缀 = "main:";

/** 这个 id 是不是「只有主渠道」的占位（还没落成渠道） */
export function 是主渠道入口(id: string | null | undefined): boolean {
  return typeof id === "string" && id.startsWith(主渠道入口前缀);
}
