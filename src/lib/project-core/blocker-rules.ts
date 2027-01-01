/**
 * 企业版卡点的取值规矩（2026-10-26 起，11-01 按定稿改版）：类型、影响、阻碍原因、状态、编号、认领会签、角色开关、
 * 老数据怎么改过来、沟通记录的时限提醒。只管规整，界面也引（不能碰 prisma）；读写库、谁能动在 lib/project/blocker.ts。
 *
 * 11-01 定稿：
 * - 状态三值：待接受 → 处理中 → 已解决。没有指认 / 转让 / 退回，也不设解决时限（库里的 dueDays / dueAt 照写，界面不显示）
 * - 多人认领：每人一行，各自点「我已完成」；x/y 全齐才整体变已解决并锁定，锁定后不能再认领
 * - 阻碍原因多选，字典在后台可增删改、停用、合并；用过的只能停用；前台新加的进「待审核」
 * - 卡点类型「暂无卡点」不生成记录
 * - 11-19：选了类型，阻碍原因必填；标题、卡在哪儿（描述）界面上去掉，显示名用 卡点显示名（类型 + 原因）
 * 管理员的默认（默认类型 / 影响）存 Setting 的 entBlockerDefaults；角色开关存 entBlockerRoles
 */
import { dayjs } from "@/lib/utils";
import { 文字里有号码 } from "@/lib/pool-phone-mask";
import { 业务角色 as 业务角色们, 是只读角色们, type 业务角色 } from "@/lib/role-policy";

export const 卡点类型们 = ["暂无卡点", "轻度卡点", "中度卡点", "重要卡点"] as const;
export const 影响等级们 = ["短期不影响", "项目暂停", "项目终止", "可能丢单"] as const;
/** 待接受 = 还没人认领；处理中 = 有人认领、没全部完成；已解决 = 认领的人全点了「我已完成」，锁定 */
export const 卡点状态们 = ["待接受", "处理中", "已解决"] as const;
export type 卡点类型 = (typeof 卡点类型们)[number];
export type 影响等级 = (typeof 影响等级们)[number];
export type 卡点状态 = (typeof 卡点状态们)[number];

export const 描述上限 = 500;
export const 标题上限 = 50;
/** 老数据没有标题时取描述前几个字 */
export const 老标题字数 = 20;
export const 原因名上限 = 20;
/** 一个卡点最多挂几个阻碍原因 */
export const 原因最多 = 11;

/** 写库用的解决时限（天）：11-01 起界面和设置里都没有时限了，dueDays / dueAt 两列照旧写，按类型给个固定值 */
export const 写库时限天数: Record<卡点类型, number> = { 暂无卡点: 7, 轻度卡点: 7, 中度卡点: 3, 重要卡点: 1 };

export type 卡点默认 = { 默认类型: 卡点类型; 默认影响: 影响等级 };
export const 默认卡点默认: 卡点默认 = { 默认类型: "中度卡点", 默认影响: "短期不影响" };

const 是类型 = (v: unknown): v is 卡点类型 => (卡点类型们 as readonly unknown[]).includes(v);
const 是影响 = (v: unknown): v is 影响等级 => (影响等级们 as readonly unknown[]).includes(v);
const 文字 = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** 存着的规整成完整的一份：缺的、坏的退回默认（老的 时限天数 / 阻碍主体们 键直接不认） */
export function 规整卡点默认(raw: unknown): 卡点默认 {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    默认类型: 是类型(r.默认类型) ? r.默认类型 : 默认卡点默认.默认类型,
    默认影响: 是影响(r.默认影响) ? r.默认影响 : 默认卡点默认.默认影响,
  };
}

/** 管理员改默认：坏的报错（不悄悄退回默认），好的合上旧的 */
export function 合上卡点默认(旧: 卡点默认, patch: unknown): 卡点默认 | { error: string } {
  if (!patch || typeof patch !== "object") return { error: "要改什么？" };
  const p = patch as Record<string, unknown>;
  const 新 = { ...旧 };
  if (p.时限天数 !== undefined) return { error: "卡点不设解决时限了" };
  if (p.默认类型 !== undefined) {
    if (!是类型(p.默认类型)) return { error: "默认卡点类型不对" };
    新.默认类型 = p.默认类型;
  }
  if (p.默认影响 !== undefined) {
    if (!是影响(p.默认影响)) return { error: "默认影响等级不对" };
    新.默认影响 = p.默认影响;
  }
  return 新;
}

/* ───────────── 阻碍原因字典 ───────────── */

/** 11 个种子值（11-01 定稿），id 固定，第一次读字典时补上（迁移不许 INSERT） */
export const 原因种子们 = [
  "决策链未打通", "客户内部推进慢", "对接人无决策权不配合", "价格预算分歧", "采购时机周期不对",
  "技术方案不匹配", "需求变更", "内部交付资源不足", "合同条款争议", "竞品介入占优", "其他",
] as const;
export const 种子原因id = (i: number) => `blkr-${i}`;
export const 原因状态们 = ["启用", "停用", "待审核"] as const;
export type 原因状态 = (typeof 原因状态们)[number];
export const 兜底原因 = "其他";

/**
 * 老卡点的「阻碍主体」不归类（11-01 定稿 B9）：改版不给老卡点挂原因、不从老值生成待审核原因；
 * 详情显示「原阻碍主体：X」，统计放进这个桶。看板筛选用 未分类原因id 筛没挂原因的卡点
 */
export const 未分类原因id = "__未分类";
export const 未分类原因名 = "未分类（老数据）";

/**
 * 按原因的排序（T-0311：卡点页「按原因」和数据页「卡点前三」共用这一处，两边不会再各排各的）：
 * 数多的在前、一样多按名字（"zh"）；「没填」放倒数第二、「未分类（老数据）」放最后。
 * 只排不滤——调用方先去掉已解决的卡点再数（两页都只数未解决）。
 */
export const 没填原因名 = "没填";
/** 保留字：统计里这两个名字是系统垫底的桶，原因字典（新建 / 改名 / 发布时新加）不许用，免得和统计桶混在一起 */
export const 保留原因名们: readonly string[] = [没填原因名, 未分类原因名];
/** 比较用的归一：去全部空白、全角半角归一（NFKC）。只用来比较，不改存的名字 */
const 比对名 = (n: string): string => n.normalize("NFKC").replace(/[\s\u3000]+/g, "");
const 保留比对们 = new Set(保留原因名们.map(比对名));
/** 是不是保留字（「没 填」「未分类(老数据)」也算）。只在要新建名字时判；字典里已有的同名老行不受影响 */
export const 是保留原因名 = (n: string): boolean => 保留比对们.has(比对名(n));
export const 保留原因名报错 = `「${没填原因名}」「${未分类原因名}」是统计里的固定名字，换一个原因名`;
export const 原因带号码报错 = "原因是大家共用的，号码请写在沟通内容里";
/** 设置页新建、改名用：那里没有沟通内容可写 */
export const 原因名带号码报错 = "原因是大家共用的，不能写电话号码，请换一个原因名";
/** 数字之间的中点、各种长短横当普通横线看，不然「138·0013·8000」漏过去、「2020–01–02」又被当成号码；逗号、顿号不算。「5000-8000」和 4+4 位的座机分不开，照拦 */
const 号码横线归一 = (n: string): string => n.normalize("NFKC").replace(/(?<=\d)\s*[·•・‐‑‒–—―−]\s*(?=\d)/g, "-");
/** 要新进字典的原因名行不行（新建、改名、发布时新加、AI 出卡同一处判）：保留字、带电话号码的不行（T-0802）。字典里已有的不受影响。行 = null；设置页传 在设置 */
export const 新原因名报错 = (n: string, 在设置 = false): string | null => (是保留原因名(n) ? 保留原因名报错 : 文字里有号码(号码横线归一(n)) ? (在设置 ? 原因名带号码报错 : 原因带号码报错) : null);
/** AI 出卡时告诉模型：这几个字典里没有的原因，哪些存不了、哪些确认后进待审核 */
export function 新原因说明(新的: readonly string[]): string {
  const 收的 = 新的.filter((x) => !新原因名报错(x));
  return 新的.filter((x) => !收的.includes(x)).map((x) => `「${x}」存不了：${新原因名报错(x)}。请让人在卡上换一个原因，回答里说一句。`).join("")
    + (收的.length ? `「${收的.join("」「")}」不在里面，确认后会作为新原因等总管理员审核，回答里说一句。` : "");
}
const 垫底序 = (名: string) => (名 === 未分类原因名 ? 2 : 名 === 没填原因名 ? 1 : 0);
export function 排原因行<T extends { 名: string; 数: number }>(行们: readonly T[]): T[] {
  return [...行们].sort((a, b) => (垫底序(a.名) || 垫底序(b.名) ? 垫底序(a.名) - 垫底序(b.名) : b.数 - a.数 || a.名.localeCompare(b.名, "zh")));
}

/**
 * 清一个原因名：去零宽字符（\u200b–\u200d、\u2060、\ufeff，同 lib/import/parse.ts 的 清）、方向标记（\u200e \u200f）、软连字符（\u00ad）——
 * 都看不见、搜不到——再去首尾空白。
 * 不清的话「\u200b」能当一个原因发出去（显示名成了「轻度卡点 · 」），「需求变更\u200b」会新建一条看着一样的待审核原因。
 * 前端（多选框）、AI 卡、服务端都用这一个
 */
export function 清原因名(v: unknown): string {
  return typeof v === "string" ? v.replace(/[\u200b-\u200f\u00ad\u2060\ufeff]/g, "").trim() : "";
}
/** 多选框里的原因们：逐个清、限长、去空、去重（前端 onChange、AI 卡共用；超长截断不报错，人还能改） */
export function 清原因们(v: readonly unknown[]): string[] {
  return [...new Set(v.map((x) => 清原因名(x).slice(0, 原因名上限)).filter(Boolean))];
}

/** 原因名：去零宽字符和空格、限长；空 = null */
export function 规整原因名(v: unknown): string | null {
  const s = 清原因名(v);
  return s && s.length <= 原因名上限 ? s : null;
}

/** 发布时选的原因（名字）：去重、去空、限个数；坏的报错 */
export function 规整原因们(v: unknown): string[] | { error: string } {
  if (v === undefined || v === null || v === "") return [];
  const 原 = Array.isArray(v) ? v : [v];
  const 们: string[] = [];
  for (const x of 原) {
    const s = 清原因名(x);
    if (!s) continue;
    if (s.length > 原因名上限) return { error: `阻碍原因每个不超过 ${原因名上限} 个字` };
    if (!们.includes(s)) 们.push(s);
  }
  if (们.length > 原因最多) return { error: `阻碍原因最多选 ${原因最多} 个` };
  return 们;
}

/* ───────────── 发布 ───────────── */

export type 发布输入 = {
  type?: unknown; impact?: unknown; title?: unknown; reasons?: unknown; description?: unknown; resourceRequest?: unknown;
};
export type 好的发布 = {
  type: Exclude<卡点类型, "暂无卡点">; impact: 影响等级; title: string; reasons: string[]; description: string; resourceRequest: string | null;
};

/** 标题：填了用填的；没填取描述前 20 字（只给 11-01 改版迁移老卡点用；11-19 起新卡点不写标题，显示名见 卡点显示名） */
export function 标题of(title: string | null | undefined, description: string | null | undefined): string {
  const t = 文字(title);
  return t || 文字(description).slice(0, 老标题字数);
}

/** 显示名里最多列几个阻碍原因，多的写「等 N 个」 */
export const 显示名原因数 = 3;
/**
 * 卡点的显示名（11-19 起界面不再填标题、卡在哪儿）：卡点列表、详情、复盘看板、通知、AI 候选都用它。
 * - 存着标题的（老卡点）照旧用标题
 * - 新卡点：「类型 · 原因1、原因2、原因3」，原因超过 3 个写「… 等 N 个」
 * - 都没有（极老的数据）：退回描述前 20 字，再没有就是类型
 */
export function 卡点显示名(b: { title?: string | null; type: string; 原因们?: readonly (string | null | undefined)[]; description?: string | null }): string {
  const t = 文字(b.title);
  if (t) return t;
  const 们 = (b.原因们 ?? []).map(文字).filter(Boolean);
  if (们.length) {
    const 多 = 们.length > 显示名原因数 ? ` 等 ${们.length} 个` : "";
    return `${b.type} · ${们.slice(0, 显示名原因数).join("、")}${多}`;
  }
  return 文字(b.description).slice(0, 老标题字数) || b.type;
}

/** 选了卡点类型、阻碍原因一个没选：前端提示、服务端报错都用这句 */
export const 缺原因话 = "请选阻碍原因";

/**
 * 发布卡点填的（11-19 起）：类型、影响没填按默认；「暂无卡点」不生成（返回 null）；
 * 阻碍原因必填（至少选一个或打一个，空白不算）；标题、描述（卡在哪儿）界面不再填，服务端不要求，传了照存。
 * 原因在不在字典里、新名字进待审核，读写库那边管
 */
export function 规整发布(input: 发布输入, 默认: 卡点默认): 好的发布 | null | { error: string } {
  if (!input || typeof input !== "object") return { error: "要发布什么卡点？" };
  const type = input.type === undefined || input.type === "" ? 默认.默认类型 : input.type;
  if (!是类型(type)) return { error: "卡点类型不对" };
  if (type === "暂无卡点") return null;
  const impact = input.impact === undefined || input.impact === "" ? 默认.默认影响 : input.impact;
  if (!是影响(impact)) return { error: "影响等级不对" };
  const description = 文字(input.description);
  if (description.length > 描述上限) return { error: `描述不超过 ${描述上限} 个字` };
  const 标 = 文字(input.title);
  if (标.length > 标题上限) return { error: `标题不超过 ${标题上限} 个字` };
  const reasons = 规整原因们(input.reasons);
  if ("error" in reasons) return reasons;
  if (!reasons.length) return { error: 缺原因话 };
  const 资源 = 文字(input.resourceRequest);
  if (资源.length > 描述上限) return { error: `资源申请不超过 ${描述上限} 个字` };
  return { type, impact, title: 标, reasons, description, resourceRequest: 资源 || null };
}

/**
 * 记沟通时顺手标的卡点（2026-10-31 F-跟进-08，11-19 改）：卡点类型、影响、阻碍原因。
 * - 类型没选或选「暂无卡点」→ null，不生成卡点（11-01：「暂无卡点」不生成记录）
 * - 选了别的类型才生成一个：影响没选按默认；阻碍原因必填（规整发布 报「请选阻碍原因」）；标题、描述不再要
 * 返回的直接喂给 发布卡点；先过一遍 规整发布，坏的在建沟通之前就报（沟通也不记）
 */
export type 沟通卡点输入 = { type?: unknown; impact?: unknown; description?: unknown; reasons?: unknown; title?: unknown } | null | undefined;
export function 沟通卡点(input: 沟通卡点输入, 默认: 卡点默认): 发布输入 | null | { error: string } {
  if (input == null) return null;
  if (typeof input !== "object") return { error: "卡点信息格式不正确" };
  const 类 = 文字(input.type);
  if (!类 || 类 === "暂无卡点") return null;
  const 发: 发布输入 = {
    type: 类, impact: 文字(input.impact) || 默认.默认影响, title: input.title, reasons: input.reasons, description: input.description,
  };
  const 好 = 规整发布(发, 默认);
  return 好 && "error" in 好 ? 好 : 发;
}

/** 一段可选的文字（处理说明、解决方案…）：空 = null，超长报错 */
export function 规整文字(v: unknown, 叫法: string, 必填 = false): string | null | { error: string } {
  const s = 文字(v);
  if (!s) return 必填 ? { error: `${叫法}要填` } : null;
  if (s.length > 描述上限) return { error: `${叫法}不超过 ${描述上限} 个字` };
  return s;
}

/* ───────────── 编号 ───────────── */

/** 沟通记录编号：FUL + yyyyMMdd + 6 位流水（不变） */
export const 卡点编号前缀 = "BLK";
export const 沟通编号前缀 = "FUL";
export function 编号日(now: Date): string {
  return dayjs(now).format("YYYYMMDD");
}
export function 拼编号(前缀: string, now: Date, 流水: number, 位数: number): string {
  return `${前缀}${编号日(now)}${String(流水).padStart(位数, "0")}`;
}
/** 当天最大的编号 → 下一个流水；没有 = 1 */
export function 下一个流水(当天最大: string | null | undefined, 前缀: string, now: Date): number {
  const 头 = `${前缀}${编号日(now)}`;
  if (!当天最大 || !当天最大.startsWith(头)) return 1;
  const n = Number(当天最大.slice(头.length));
  return Number.isInteger(n) ? n + 1 : 1;
}

/** 卡点编号（11-01 定稿）：BLK-yyyyMMdd-3 位流水，北京日。老卡点的 BLKyyyyMMdd### 不改 */
export const 卡点编号头 = (now: Date) => `${卡点编号前缀}-${编号日(now)}-`;
export function 拼卡点编号(now: Date, 流水: number): string {
  return `${卡点编号头(now)}${String(流水).padStart(3, "0")}`;
}
export function 下一个卡点流水(当天最大: string | null | undefined, now: Date): number {
  const 头 = 卡点编号头(now);
  if (!当天最大 || !当天最大.startsWith(头)) return 1;
  const n = Number(当天最大.slice(头.length));
  return Number.isInteger(n) ? n + 1 : 1;
}

/* ───────────── 认领会签 ───────────── */

/** x/y：完成了几个 / 认领了几个 */
export function 会签进度(claims: readonly { done: boolean }[]): { 完成: number; 共: number; 齐了: boolean } {
  const 共 = claims.length;
  const 完成 = claims.filter((c) => c.done).length;
  return { 完成, 共, 齐了: 共 > 0 && 完成 === 共 };
}

/**
 * 老数据改过来（11-01 改版一次性任务用）：
 * 看板 → 待接受；待接受（指认了等接受）→ 待接受、清掉指认；处理中 → 处理中、原经手人记成第一位认领人（没经手人退回待接受）；
 * 已解决 → 已解决、原经手人记成一位已完成的认领人
 */
export function 改版后(status: string, assigneeId: string | null | undefined): { status: 卡点状态; 认领: { userId: string; done: boolean } | null } {
  const 人 = assigneeId || null;
  if (status === "已解决") return { status: "已解决", 认领: 人 ? { userId: 人, done: true } : null };
  if (status === "处理中") return 人 ? { status: "处理中", 认领: { userId: 人, done: false } } : { status: "待接受", 认领: null };
  return { status: "待接受", 认领: null };
}

/* ───────────── 角色开关（B6 / B7） ───────────── */

export type 卡点范围 = "自己" | "全部";
export type 卡点角色开关 = { 启用: Record<业务角色, boolean>; 范围: Record<业务角色, 卡点范围> };
export const 卡点角色键 = "entBlockerRoles";
/** 卡点默认「可看全部」：总管理、管理员、销售教练（11-17，看全部的只读角色） */
const 全部默认角色 = new Set<业务角色>(["director", "admin", "coach"]);
export const 默认卡点角色开关: 卡点角色开关 = {
  启用: Object.fromEntries(业务角色们.map((r) => [r, true])) as Record<业务角色, boolean>,
  范围: Object.fromEntries(业务角色们.map((r) => [r, 全部默认角色.has(r) ? "全部" : "自己"])) as Record<业务角色, 卡点范围>,
};

export function 规整卡点角色开关(raw: unknown): 卡点角色开关 {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const 启 = (r.启用 && typeof r.启用 === "object" ? r.启用 : {}) as Record<string, unknown>;
  const 范 = (r.范围 && typeof r.范围 === "object" ? r.范围 : {}) as Record<string, unknown>;
  const 出: 卡点角色开关 = { 启用: { ...默认卡点角色开关.启用 }, 范围: { ...默认卡点角色开关.范围 } };
  for (const k of 业务角色们) {
    if (typeof 启[k] === "boolean") 出.启用[k] = 启[k] as boolean;
    if (范[k] === "自己" || 范[k] === "全部") 出.范围[k] = 范[k] as 卡点范围;
  }
  return 出;
}

export function 合上卡点角色开关(旧: 卡点角色开关, patch: unknown): 卡点角色开关 | { error: string } {
  if (!patch || typeof patch !== "object") return { error: "要改什么？" };
  const p = patch as Record<string, unknown>;
  const 新: 卡点角色开关 = { 启用: { ...旧.启用 }, 范围: { ...旧.范围 } };
  const 是角色 = (k: string): k is 业务角色 => (业务角色们 as readonly string[]).includes(k);
  if (p.启用 !== undefined) {
    if (!p.启用 || typeof p.启用 !== "object") return { error: "启用要按业务角色填" };
    for (const [k, v] of Object.entries(p.启用 as Record<string, unknown>)) {
      if (!是角色(k)) return { error: `没有「${k}」这个业务角色` };
      if (typeof v !== "boolean") return { error: "启用只能是开或关" };
      新.启用[k] = v;
    }
  }
  if (p.范围 !== undefined) {
    if (!p.范围 || typeof p.范围 !== "object") return { error: "数据范围要按业务角色填" };
    for (const [k, v] of Object.entries(p.范围 as Record<string, unknown>)) {
      if (!是角色(k)) return { error: `没有「${k}」这个业务角色` };
      if (v !== "自己" && v !== "全部") return { error: "数据范围只能是「只看自己」或「可看全部」" };
      新.范围[k] = v;
    }
  }
  return 新;
}

/**
 * 我（按业务角色，可多选）在卡点上的权限：任一角色启用 = 开；启用的角色里任一是「可看全部」= 全部。
 * 没有业务角色 = 什么都没有（不兜底，账号角色不算数）
 */
export function 卡点权限of(角色们: readonly 业务角色[], 开关: 卡点角色开关): { 开: boolean; 全部: boolean } {
  const 启用的 = 角色们.filter((r) => 开关.启用[r]);
  return { 开: 启用的.length > 0, 全部: 启用的.some((r) => 开关.范围[r] === "全部") };
}

/**
 * 管理员（admin）只读（11-01 定）：「可以看所有，但不能做任何编辑」。业务角色里有 admin、又没有 director → 卡点上什么都不能写
 * （发布、认领、我已完成、改设置、管字典、删）。和全局权限的「只读角色」一个口径
 */
export function 卡点只读(角色们: readonly 业务角色[]): boolean {
  // 销售教练（11-17）同管理员：名单在 dept-policy.ts 只读业务角色
  return 是只读角色们(角色们);
}
/** 改卡点设置、管阻碍原因字典、删原因、删卡点：只有总管理（director） */
export function 能管卡点(角色们: readonly 业务角色[]): boolean {
  return 角色们.includes("director");
}

/**
 * 一条卡点「只看自己」时谁看得到（11-01 定稿 B6，同日改成上级链）：创建人、项目负责人（项目不在公海时）、点了同意的组员、认领人，
 * 再加上这些人的上级链——实线整条链 + 虚线（虚线下属和他的实线下属），和项目列表、组织范围of 的「读」同一套，
 * 隔一级的上级在项目列表看得到的项目，卡点也看得到。我的下属们 由调用方按组织算好传进来（不含我自己）。
 * 项目在公海期间，原负责人和他的上级都不凭负责人身份看。
 * 回避人（B5 / C-01）：项目在公海、且公海规则不让历史负责人看公海项目时，历史负责人整条看不到——
 * 认领行、创建人、组员都不算（项目本身他都看不到）；业务角色「可看全部」的照看。调用方按 pool-owner 算好传进来，不回避给 null
 */
export type 卡点相关人 = {
  creatorId: string; ownerId: string; 在公海: boolean; 组员们: readonly string[]; 认领人们: readonly string[];
  回避人?: string | null;
};
export function 看得到卡点(我: string, 权: { 开: boolean; 全部: boolean }, b: 卡点相关人, 我的下属们: ReadonlySet<string> = new Set()): boolean {
  if (!权.开) return false;
  if (权.全部) return true;
  if (b.回避人 && b.回避人 === 我) return false;
  // 上级凭下属看卡点只按项目负责人（同项目列表的负责人范围，11-01 PR-D）；下属在别人项目上发的，上级不跟着看
  if (b.creatorId === 我) return true;
  if (!b.在公海 && (b.ownerId === 我 || 我的下属们.has(b.ownerId))) return true;
  return b.组员们.includes(我) || b.认领人们.includes(我);
}

/* ───────────── 沟通记录时限提醒（沟通的下一步时间，和卡点时限无关） ───────────── */

/**
 * 沟通记录的时限提醒（按下一步时间）：没填、或还没到 → 步步为营；过了 3 天以内 → 卡点大师；再久 → 超出时限
 */
export type 时限提醒 = { 级别: "稳" | "拿捏" | "超时"; 文字: string };
export function 时限提醒of(nextAt: Date | null | undefined, now: Date = new Date()): 时限提醒 {
  if (!nextAt || now.getTime() <= nextAt.getTime()) return { 级别: "稳", 文字: "步步为营 指定能赢" };
  if (now.getTime() - nextAt.getTime() <= 3 * 24 * 3600_000) return { 级别: "拿捏", 文字: "卡点大师 节奏拿捏" };
  return { 级别: "超时", 文字: "超出时限 必须调整" };
}

/** 卡点流转那一行给人看的叫法（老动作留着，老卡点的流转照样看得懂） */
export const 动作叫法: Record<string, string> = {
  publish: "发布", claim: "认领", done: "我已完成", resolve: "已解决", handover: "离职交接", takeover: "项目换人接手", migrate: "改版迁移",
  assign: "指认", accept: "接受", transfer: "转让", return: "返回看板", progress: "改进度",
};
