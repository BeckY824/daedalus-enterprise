/**
 * 操作日志里的结算底价，读取时遮（T-0696）：「隐藏结算底价」开着、看的人不该看底价时，凡是动作或文字里带底价的，数字换成「已隐藏」，其余照给；库里的日志不动，旧日志一样遮。
 *   - 谁不该看：同一个共用判断（commission-db.ts 底价对我隐藏们），按日志对应的项目判本人；对应不到项目的（设置、客户合并、彻底删了的项目）从严，只给财务、系统管理员
 *   - 遮的数：底价、溢价、底价比例、溢价比例、按算式填底价的算式；结算金额比例只给负责人本人（同提成卡）。提成合计不遮（提成卡也给合计）
 *   - 「补上赢单日汇率，…提成已固定」去掉前半句（T-0698）：只有成交高于底价才等汇率，说了等于说出高于底价
 *   - 先按范围取好行、再在这里换字，不按底价筛行：有没有这一行、排第几都和底价多少无关
 *   - 不逐行查库：这一批涉及的项目一句、负责人一句、口径一句；开关关着、或这批没有带底价的行，一句不查、原样返回
 */
import { 提成负责人 } from "@/packs/finance/lib/commission";
import { 包库 } from "@/lib/pack-db";
import { 看全部 } from "@/lib/team-scope";
import { 看已删 } from "@/lib/enterprise/soft-delete-core";
import { 分段查 } from "@/lib/sql-chunk";
import type { 组织 } from "@/lib/project-core/org-core";
import type { 谁 } from "@/lib/enterprise/permissions";
import { 快照话, type 快照 } from "@/lib/enterprise/merge-request";
import { 一律看得到底价, 能看提成, 底价对我隐藏们 } from "@/packs/finance/lib/commission-db";
import { 隐底价开着 } from "@/lib/project-core/settle-pick-switch";
import { 补固定动作, 补汇率固定头, 退回已更正提成动作 } from "@/lib/project-core/settle-words";

const prisma = 包库("财务");

export const 已隐藏 = "已隐藏";
type 遮 = { 底价: boolean; 结算比例: boolean };
type 日志 = { action?: string; entity: string; entityId: string | null; summary: string; detail: string | null };

const 底价词 = "底价|溢价|basePrice|fixedBase|fixedRateBase|fixedRatePremium|fixedPremiumTiers|提成键|fixedFormula|entCommissionFormula";
const 比例词 = "结算金额比例|结算金额提成比例|fixedRateAmount";
const 带底价 = new RegExp(`${底价词}|${比例词}`);
// 全角数字也算：按算式填底价时明细照存原文，「=７５０００×1」换不掉就漏了
const 数 = /[-−－]?[\d０-９](?:[,，]?[\d０-９])*(?:[.．][\d０-９]+)?(?:e[+-]?\d+)?\s*[%％万亿]?/gi;
const 换数 = (s: string) => s.replace(数, 已隐藏);
const 词of = (遮: 遮) => [...(遮.底价 ? [底价词] : []), ...(遮.结算比例 ? [比例词] : [])].join("|");

/** 一句话：从「底价」这类词起，到这一小句结束（中文标点、括号、引号）为止的数字都换掉；别的小句（结算金额、合计）不动 */
export function 遮底价文字(s: string, 遮: 遮): string {
  const 词 = 词of(遮);
  return 词 ? s.replace(new RegExp(`(?:${词})[^，。；;、\\n「」（）]*`, "g"), 换数) : s;
}

function 全遮(v: unknown): unknown {
  if (typeof v === "number") return 已隐藏;
  if (typeof v === "string") return 换数(v);
  if (Array.isArray(v)) return v.map(全遮);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, 全遮(x)]));
  return v;
}
function 遮明细值(v: unknown, 遮: 遮, 词: RegExp): unknown {
  if (typeof v === "string") return 遮底价文字(v, 遮);
  if (Array.isArray(v)) return v.map((x) => 遮明细值(x, 遮, 词));
  if (!v || typeof v !== "object") return v;
  const 项 = Object.entries(v);
  // 存底价的明细里「算式」和「项目底价」并排：算式算得出底价，一起遮（填结算的算式是按格分开的对象，按键名遮）
  const 有底价 = 遮.底价 && 项.some(([k]) => k.includes("底价"));
  return Object.fromEntries(项.map(([k, x]) => [k, 词.test(k) || (有底价 && k === "算式" && typeof x === "string") ? 全遮(x) : 遮明细值(x, 遮, 词)]));
}
function 遮明细(s: string | null, 遮: 遮): string | null {
  if (!s || !带底价.test(s)) return s;
  try { return JSON.stringify(遮明细值(JSON.parse(s), 遮, new RegExp(词of(遮)))); } catch { return 换数(s); } // 明细坏了认不出哪个是底价：数字全换
}

/** 带提成金额、分配比例的日志：补固定、清掉已固定、撤销确认时退回更正过的提成，和提成卡上那几样（底价、更正、分配） */
const 提成金额动作: ReadonlySet<string> = new Set([补固定动作, "clear-commission", 退回已更正提成动作]);
/**
 * 看不到这单提成的人（同提成卡 能看提成），日志里的提成金额换成「已隐藏」，不看「隐藏结算底价」开没开（T-0699）：
 * 日志范围按「谁做的」给，组员改费用触发的补固定记在组员名下，组员的上级不一定看得到这张提成卡。
 * 项目彻底删了、判不出的：上面三种动作从严遮；提成卡那几样照旧
 * 客户合并通过的那条挂在客户上（T-0830）：明细里有合并前每个项目的快照，按里面的项目逐单判，只遮看不到的那几单
 */
async function 遮别人的提成<T extends 日志>(me: 谁 & { role: string }, org: 组织 | null, 行们: T[]): Promise<T[]> {
  const 中 = 行们.filter((r) => r.entity === "EntCommission" || 提成金额动作.has(r.action ?? ""));
  const 合并 = new Map<日志, 快照 | null>(行们.filter((r) => r.action === 合并通过动作).map((r) => [r, 合并前of(r.detail)]));
  if (!中.length && !合并.size) return 行们;
  const ids = [...new Set([...中.map((r) => r.entityId), ...[...合并.values()].flatMap((s) => Object.keys(s?.项目 ?? {}))].filter((x): x is string => !!x))];
  // 不走读取口：没装财务的部署，旧日志里的底价也要照样遮（读取口没装时会抛）
  const 项目 = new Map((await 看全部(() => 看已删(() => 分段查(ids, (段) => prisma.project.findMany({ where: { id: { in: 段 } }, select: { id: true, ownerId: true, pooledAt: true, entCommission: { select: { fixedAt: true, fixedOwnerId: true } }, members: { where: { userId: me.id, inviteStatus: "JOINED" }, select: { userId: true } } } }))))).map((p) => [p.id, p]));
  /** 看不到 = true；项目没了、判不出 = undefined */
  const 看不到 = (id: string | null) => { const p = 项目.get(id ?? ""); return p && !能看提成(me, p, new Set(p.members.map((m) => m.userId)), org, 提成负责人(p.ownerId, p.entCommission)); };
  const 遮这些 = new Set<日志>(中.filter((r) => 看不到(r.entityId) ?? r.entity !== "EntCommission"));
  // 项目名在「」里，不动；别的数字都换掉
  return 行们.map((r) => (合并.has(r) ? 遮合并日志(r, 合并.get(r)!, (id) => 看不到(id) ?? true) : 遮这些.has(r) ? { ...r, summary: r.summary.replace(/「[^」]*」|[^「]+/g, (x) => (x.startsWith("「") ? x : 换数(x))), detail: 全遮明细(r.detail) } : r));
}

const 合并通过动作 = "merge-request-done";
/** 合并日志明细里的合并前快照；没有、坏了、样子不对 = null */
function 合并前of(detail: string | null): 快照 | null {
  try {
    const s = (JSON.parse(detail ?? "null") as { 合并前?: 快照 } | null)?.合并前;
    return s?.客户 && s.项目 && Object.values(s.项目).every((p) => typeof p?.提成 === "string") ? s : null;
  } catch { return null; }
}
/** 只换看不到的那几单的提成；摘要的尾巴就是 快照话(合并前)，用遮过的快照重拼，客户名、项目名里有什么字都不会认错。快照认不出、对不上 = 从严，提成后面的数全换 */
function 遮合并日志<T extends 日志>(r: T, 前: 快照 | null, 藏: (项目Id: string) => boolean): T {
  const 全换 = r.summary.replace(/提成 [^；。「」]*/g, 换数);
  if (!前) return { ...r, summary: 全换, detail: 全遮明细(r.detail) };
  if (!Object.keys(前.项目).some(藏)) return r;
  const 后: 快照 = { ...前, 项目: Object.fromEntries(Object.entries(前.项目).map(([id, p]) => [id, 藏(id) ? { ...p, 提成: 换数(p.提成), 提成键: p.提成键 ? 已隐藏 : p.提成键 } : p])) };
  const 尾 = 快照话(前);
  return { ...r, summary: r.summary.endsWith(尾) ? r.summary.slice(0, -尾.length) + 快照话(后) : 全换, detail: JSON.stringify({ ...(JSON.parse(r.detail!) as object), 合并前: 后 }) };
}
function 全遮明细(s: string | null): string | null {
  if (!s) return s;
  try { return JSON.stringify(全遮(JSON.parse(s))); } catch { return 换数(s); }
}

/** 给人看操作日志的每个入口，取好行后都过这里（走 项目口）。org 不传 = 真要遮时自己读。一律遮 = 没装财务：不看是谁、不看开关，全遮 */
export async function 遮日志底价<T extends 日志>(看的人: 谁, org: 组织 | null, 行们: T[], 一律遮 = false): Promise<T[]> {
  const me = 一律遮 ? { id: "", role: "" } : { ...看的人, role: 看的人.role ?? "" }; // 没有角色当什么都不是，照遮
  if (!一律遮 && 一律看得到底价(me, org)) return 行们;
  行们 = await 遮别人的提成(me, org, 行们);
  if (!一律遮 && !隐底价开着()) return 行们;
  const 带 = (r: 日志) => r.summary.startsWith(补汇率固定头) || 带底价.test(r.summary) || (!!r.detail && 带底价.test(r.detail));
  const 项目of = (r: 日志) => (r.entity === "Project" || r.entity === "EntCommission" ? r.entityId : null);
  const 中 = 行们.filter(带);
  if (!中.length) return 行们;
  const ids = [...new Set(中.map(项目of).filter((x): x is string => !!x))];
  const 项目们 = ids.length ? await 看全部(() => 看已删(() => 分段查(ids, (段) => prisma.project.findMany({ where: { id: { in: 段 } }, select: { id: true, ownerId: true, entCommission: { select: { fixedAt: true, fixedOwnerId: true } } } })))) : [];
  const 负责人 = new Map(项目们.map((p) => [p.id, 提成负责人(p.ownerId, p.entCommission)]));
  const 藏 = await 看全部(() => 底价对我隐藏们(me, [...负责人.values()], org, 包库("财务")));
  return 行们.map((r) => {
    if (!带(r)) return r;
    const owner = 负责人.get(项目of(r) ?? "");
    const 遮: 遮 = 一律遮 ? { 底价: true, 结算比例: true } : { 底价: owner === undefined || (藏.get(owner) ?? true), 结算比例: owner !== me.id };
    return 遮.底价 || 遮.结算比例 ? { ...r, summary: 遮底价文字(遮.底价 && r.summary.startsWith(补汇率固定头) ? r.summary.slice(补汇率固定头.length) : r.summary, 遮), detail: 遮明细(r.detail, 遮) } : r;
  });
}
