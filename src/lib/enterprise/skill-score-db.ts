/**
 * 五项能力打分（二阶段 6.3 第四块，第一段）：设置读写 + 空矩阵取数。规则与校验在 skill-score-rules.ts（纯函数）。
 *
 * 存哪（Setting 表，不加迁移）：
 *   enterprise.cap.skill-score   整块功能开关 = 能力 key「skill-score」（capability-data.ts：新增类、现状放行、默认关）。
 *                                读 新功能开着()，写 写能力开关()；理由：新功能一律走 能力()，不自己包装企业版()（capability-guard）；
 *                                与主管工作台（coach-desk）、话术库各自一把开关，互不牵连。
 *   coach.skill.weights.v1       { 版本, 公司: 五项权重, 按人: { 用户id: 五项权重 } }
 *   coach.skill.parties.v1       { 上级评, 自评, 上级比例 }
 * 开关关着：矩阵取数 null（页面 404）、左栏入口不出现、所有写动作拒（读设置概况仍给「关」的状态，设置页要显示开关本身）。
 * 谁能改：能改后台设置的人（系统管理员；勾了「不管设置」的不行；切换视图中只读）。每次改写一条审计（前后值）；没变化不写不留痕。
 * 矩阵能看谁：完全复用主管工作台的 能看教练台 / 我带的人（coach-desk.ts），这里只调用、不复制范围逻辑。
 * 第二段（12-13）：存分表 EntSkillScore、打分录入在 skill-score-entry.ts，谁能给谁打在 skill-score-who.ts（同样复用上面的范围）；这里的矩阵取数读真分。
 *   改权重不回改旧月份：某人某月第一次有分时把当月用的那套权重（来源 + 版本 + 权重本身）存进分记录，之后合成综合分只认这份快照。
 *   本人看不到上级给的分、也看不到会泄露它的综合分（E-1203 / E-1205 没写清，先按保守；见交回的待问口径）。
 */
import { recordAudit, type Actor } from "@/lib/audit";
import { 新功能开着, 授权允许, 能力表 } from "@/lib/capability";
import { 写能力开关, 载入能力开关, 能力键前缀 } from "@/lib/capability-store";
import { getSetting, setSetting, invalidateSettingsCache } from "@/lib/settings";
import { defaultClient, prisma } from "@/lib/prisma";
import { 分段查 } from "@/lib/sql-chunk";
import { 权限组织, 读组织 } from "./org";
import { 能给他打 } from "./skill-score-who";
import type { 组织 } from "./org-core";
import { 能看教练台, 我带的人, type 带人来源 } from "./coach-desk";
import { 能改后台设置, 能当负责人, 是销售角色 } from "./permissions";
import { 正在切换视图 } from "./view-as";
import {
  开关键, 权重键, 参与键, 能力们, 能力键们, 权重串, 校验权重, 校验参与方, 解读权重存档, 解读参与方, 选用权重, 月份标签, 生效比例, 做月快照, 月份格式, 合成综合,
  type 参与方, type 月快照, type 权重, type 权重存档, type 选用套, type 五项分, type 打分方,
} from "./skill-score-rules";

type 人 = Actor & { role: string };

const 可用 = () => 授权允许(能力表.能力打分); // 新增类 key 不许经 能力() 读（capability-new-key-guard）；授权允许 = 企业版 + 授权层，不看开关

export async function 能力打分开着(): Promise<boolean> {
  if (!可用()) return false;
  await 载入能力开关().catch(() => {}); // 进程缓存最多滞后 3 秒：先刷到最新，页面 / 动作 / 左栏才不读到旧开关
  return 新功能开着(能力表.能力打分);
}

export async function 读权重存档(): Promise<权重存档> {
  const { 存档, 坏 } = 解读权重存档(await getSetting<unknown>(权重键));
  if (坏.length) console.error(`[能力打分] ${权重键} 里有存的值不合法（${坏.length} 处），已按公司默认用`);
  return 存档;
}
/** 权重存档的库里原文（不走缓存）：改的时候拿它当「读到的版本」，写时比对，别人刚改过就写不进去 */
export async function 读权重原文(): Promise<string | null> {
  return (await prisma.setting.findUnique({ where: { key: 权重键 } }))?.value ?? null;
}
function 解读原文(原文: string | null): 权重存档 {
  let 存: unknown = null;
  try { 存 = 原文 == null ? null : JSON.parse(原文); } catch { 存 = "坏"; }
  return 解读权重存档(存).存档;
}
/**
 * 比对后写：只有库里还是读到的那份原文才写成（没有这个 key 时靠主键撞来判断别人刚建过）。
 * 12-12 修：原先 读存档 → 改 → setSetting 是读改写，两位同时改会丢一份、还会出两个同样的「第 N 版」；这里一句 SQL 判定，不会。
 */
export async function 写权重存档CAS(原文: string | null, 后: 权重存档): Promise<boolean> {
  const 新文 = JSON.stringify(后);
  const 成 = 原文 == null
    ? await prisma.setting.create({ data: { key: 权重键, value: 新文 } }).then(() => true, (e: { code?: string }) => { if (e?.code === "P2002") return false; throw e; }) // 只认撞主键＝别人刚存；锁超时等库错误照常抛
    : (await prisma.setting.updateMany({ where: { key: 权重键, value: 原文 }, data: { value: 新文 } })).count === 1;
  invalidateSettingsCache();
  return 成;
}
const 别人刚改 = { ok: false as const, error: "别人刚改过，请刷新页面再改" };

export async function 读参与方(): Promise<参与方> {
  const { 参与方, 坏 } = 解读参与方(await getSetting<unknown>(参与键));
  if (坏) console.error(`[能力打分] ${参与键} 存的值不合法，已按默认用`);
  return 参与方;
}

export type 打分候选 = { id: string; 名: string; 单独一套: boolean };
export type 打分设置概况 = {
  能改: boolean; 只读原因?: "视图" | "权限";
  开: boolean; 存档: 权重存档; 参与方: 参与方; 比例: { 上级: number; 自评: number };
  /** 能单独设权重的人：企业里能当负责人的销售类成员 */
  候选: 打分候选[];
};
type 结果 = { ok: true; 概况: 打分设置概况 } | { ok: false; error: string };

async function 概况of(me: 人): Promise<打分设置概况> {
  const 有权 = 能改后台设置(me, await 权限组织());
  const 视图中 = 有权 && (await 正在切换视图());
  const org = await 读组织();
  const 存档 = await 读权重存档();
  const ids = org ? [...org.成员.keys()].filter((id) => 能当负责人(org, id) && 是销售角色(org, id)) : [];
  const 名 = new Map((await 分段查(ids, (段) => defaultClient.user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } }))).map((u) => [u.id, u.name]));
  const 参 = await 读参与方();
  return {
    能改: 有权 && !视图中, ...(有权 && !视图中 ? {} : { 只读原因: 视图中 ? ("视图" as const) : ("权限" as const) }),
    开: await 能力打分开着(), 存档, 参与方: 参, 比例: 生效比例(参),
    候选: ids.map((id) => ({ id, 名: 名.get(id) ?? "已不在的成员", 单独一套: !!存档.按人[id] })).sort((a, b) => a.名.localeCompare(b.名, "zh")),
  };
}

/** 设置页上的卡：不可用（不是企业版 / 授权层没放行）回 null；不是能改后台设置的人也回 null（里面有全体销售名单和每人单独权重，页面藏了接口也要拦） */
export async function 读打分设置(me: 人): Promise<打分设置概况 | null> {
  if (!可用()) return null;
  if (!能改后台设置(me, await 权限组织())) return null;
  return 概况of(me);
}

async function 能改(me: 人, 要开着: boolean): Promise<string | null> {
  if (!可用()) return "这个功能没有开通";
  if (!能改后台设置(me, await 权限组织())) return "只有系统管理员能改";
  if (await 正在切换视图()) return "切换视图中不能改";
  if (要开着 && !(await 能力打分开着())) return "能力打分没有打开";
  return null;
}

/** 改整块功能开关；没变化不留痕 */
export async function 设打分开关(me: 人, 开: unknown): Promise<结果> {
  const 不能 = await 能改(me, false);
  if (不能) return { ok: false, error: 不能 };
  if (typeof 开 !== "boolean") return { ok: false, error: "开关只能是开或关" };
  const 旧 = await 能力打分开着();
  if (旧 !== 开) {
    await 写能力开关(能力表.能力打分, 开);
    await recordAudit({ user: me, action: "update", entity: "Setting", entityId: 能力键前缀 + 开关键, summary: `能力打分${开 ? "打开" : "关闭"}`, detail: { 前: 旧, 后: 开 } });
  }
  return { ok: true, 概况: await 概况of(me) };
}

const 差话 = (a: 权重, b: 权重) => 能力们.filter(({ 键 }) => a[键] !== b[键]).map(({ 键, 名 }) => `${名} ${a[键]}→${b[键]}`).join("；");

/** 改公司默认那一套；整套校验（合计 100）；页面带打开时的版本号，与库里不一致就拒；没变化不涨版本、不留痕 */
export async function 设公司权重(me: 人, 交来: unknown, 页面版本: unknown): Promise<结果> {
  const 不能 = await 能改(me, true);
  if (不能) return { ok: false, error: 不能 };
  const 新 = 校验权重(交来);
  if (!新.ok) return 新;
  const 原文 = await 读权重原文();
  const 旧 = 解读原文(原文);
  if (页面版本 !== 旧.版本) return 别人刚改; // 旧页面（别人在你打开后改过）：同一次比对里核版本，不写库不留痕
  if (能力键们.every((k) => 旧.公司[k] === 新.权重[k])) return { ok: true, 概况: await 概况of(me) };
  const 后: 权重存档 = { ...旧, 版本: 旧.版本 + 1, 公司: 新.权重 };
  if (!(await 写权重存档CAS(原文, 后))) return 别人刚改;
  await recordAudit({ user: me, action: "update", entity: "Setting", entityId: 权重键, summary: `能力打分公司默认权重改了（第 ${后.版本} 版）：${差话(旧.公司, 新.权重)}`, detail: { 前: 旧.公司, 后: 新.权重, 版本: 后.版本 } });
  return { ok: true, 概况: await 概况of(me) };
}

/** 给某个人单独设一套（权重 = null：撤掉、回公司默认）；对象必须是能当负责人的销售类成员；没变化不留痕 */
export async function 设个人权重(me: 人, userId: unknown, 交来: unknown, 页面版本: unknown): Promise<结果> {
  const 不能 = await 能改(me, true);
  if (不能) return { ok: false, error: 不能 };
  const org = await 读组织();
  if (typeof userId !== "string" || !org || !org.成员.has(userId) || !能当负责人(org, userId) || !是销售角色(org, userId)) return { ok: false, error: "这个人不能单独设权重" };
  const 原文 = await 读权重原文();
  const 旧 = 解读原文(原文);
  if (页面版本 !== 旧.版本) return 别人刚改;
  const 按人 = { ...旧.按人 };
  let 说: string;
  if (交来 === null) {
    if (!按人[userId]) return { ok: true, 概况: await 概况of(me) };
    说 = "改回公司默认";
    delete 按人[userId];
  } else {
    const 新 = 校验权重(交来);
    if (!新.ok) return 新;
    if (按人[userId] && 能力键们.every((k) => 按人[userId][k] === 新.权重[k])) return { ok: true, 概况: await 概况of(me) };
    说 = 按人[userId] ? `单独一套改了：${差话(按人[userId], 新.权重)}` : `设了单独一套：${权重串(新.权重)}`;
    按人[userId] = 新.权重;
  }
  const 后: 权重存档 = { ...旧, 版本: 旧.版本 + 1, 按人 };
  const 名 = (await defaultClient.user.findUnique({ where: { id: userId }, select: { name: true } }))?.name ?? userId;
  if (!(await 写权重存档CAS(原文, 后))) return 别人刚改;
  await recordAudit({ user: me, action: "update", entity: "Setting", entityId: 权重键, summary: `能力打分「${名}」${说}（第 ${后.版本} 版）`, detail: { 对象: userId, 前: 旧.按人[userId] ?? null, 后: 按人[userId] ?? null, 版本: 后.版本 } });
  return { ok: true, 概况: await 概况of(me) };
}

/** 改参与方（上级评 / 自评开关 + 两边都开时的上级比例）；没变化不留痕 */
export async function 设参与方(me: 人, 交来: unknown): Promise<结果> {
  const 不能 = await 能改(me, true);
  if (不能) return { ok: false, error: 不能 };
  const 新 = 校验参与方(交来);
  if (!新.ok) return 新;
  const 旧 = await 读参与方();
  // 只开一方时比例没有意义：不当作「改了」，也不把它存成新值
  const 同 = 旧.上级评 === 新.参与方.上级评 && 旧.自评 === 新.参与方.自评 && (旧.上级比例 === 新.参与方.上级比例 || !(新.参与方.上级评 && 新.参与方.自评));
  if (!同) {
    await setSetting(参与键, 新.参与方);
    await recordAudit({
      user: me, action: "update", entity: "Setting", entityId: 参与键,
      summary: `能力打分参与方改了：上级评${旧.上级评 ? "开" : "关"}、自评${旧.自评 ? "开" : "关"}、上级比例 ${旧.上级比例} → 上级评${新.参与方.上级评 ? "开" : "关"}、自评${新.参与方.自评 ? "开" : "关"}、上级比例 ${新.参与方.上级比例}`,
      detail: { 前: 旧, 后: 新.参与方 },
    });
  }
  return { ok: true, 概况: await 概况of(me) };
}

/** 左栏要不要出「能力矩阵」：开关开着、且这个人有资格看（同主管工作台）；出错当没有，不拖垮整个壳 */
export async function 能力矩阵入口of(me: { id: string; role?: string | null }): Promise<boolean> {
  try {
    if (!(await 能力打分开着())) return false;
    return 矩阵范围(me, await 读组织()) !== null;
  } catch (e) {
    console.error("[能力打分] 判左栏入口出错，按没有：", e instanceof Error ? e.message : e);
    return false;
  }
}

/**
 * 矩阵给谁看什么：有资格看教练台的人（同主管工作台）看「我带的人」；销售（能当负责人的销售类、又不在上面那些里）只看自己一行
 * （方案第 3 节角色表「五项能力矩阵查看」：销售 = 只看自己一行）；其他人（市场管理、项目组员、没角色）没有。
 */
export type 矩阵来源 = 带人来源 | "本人";
export function 矩阵范围(me: { id: string; role?: string | null }, org: 组织 | null): { id: string; 来源: 矩阵来源 }[] | null {
  if (!org || !org.成员.has(me.id)) return null;
  if (能看教练台(me, org)) return 我带的人(me, org);
  return 能当负责人(org, me.id) && 是销售角色(org, me.id) ? [{ id: me.id, 来源: "本人" }] : null;
}

/** 一个打分方在这一格上的记录（给页面用；分数已按「谁能看」过滤过） */
export type 打分单元 = {
  分: 五项分; 打分人: string; 于: string; 次: number;
  /** 这一方在本月锁定的参与方设置里没有份额（后打的、当月第一次有分时没开这一方）：分存着，但不进综合分 */
  不计入: boolean;
};
export type 矩阵行 = {
  id: string; 名: string; 来源: 矩阵来源;
  /** 本月用哪套权重（公司默认 / 单独一套 + 五项数 + 版本）；这个月已有分的人 = 第一次打分那一刻锁定的那套，没有分 = 现行 */
  套: 选用套;
  /** 套能不能给人看：当月一定能（没分 = 现行）；看旧月时没分的人没有当时那套，false，页面标「—」，不拿现行的冒充 */
  套可显示: boolean;
  /** 这一行本月的快照（权重本身 + 版本 + 参与方）：存分时原样存进每月分记录 */
  月快照: 月快照;
  /** 五项合成分（保留 1 位小数）；没有分 = null，页面画「—」 */
  格子: Record<(typeof 能力键们)[number], number | null>;
  /** 这个人本月按哪种算（月内锁定的参与方；这月还没有分 = 现行设置）：如「仅自评」「仅上级评」「上级评 70% + 自评 30%」。本人行只看自己自评那一行的锁定，不显示上级那份有没有 */
  本月按: string;
  /** 百分制综合分（按当月快照合成）；没有分、或本人看了会泄露上级分 = null */
  合计: number | null;
  /** 两边都参与、只有一方打了：标是哪一方 */
  仅: 打分方 | null;
  /** 上级的分：本人看自己这一行时一律 null（保守：看不到上级给的分） */
  上级: 打分单元 | null;
  自评: 打分单元 | null;
  /** 页面能不能给这一行打：上级评 / 自评（当月、开关开着、非切换视图、在范围里才 true） */
  能: { 上级: boolean; 自评: boolean };
};
export type 矩阵数据 = { 月: string; /** 注入时钟算出的「现在这个月」 */ 现月: string; 当月: boolean; 只看自己: boolean; 视图中: boolean; 行们: 矩阵行[]; 参与方: 参与方; 比例: { 上级: number; 自评: number } };

type 分行 = { id: string; subjectId: string; party: string; raterId: string; cognition: number; expertise: number; relationship: number; negotiation: number; execution: number; revision: number; ratedAt: Date; weightSource: string; weightVersion: number; weights: string; parties: string; createdAt: Date; updatedAt: Date };
const 按文 = (p: 参与方): string => {
  const 比 = 生效比例(p);
  return p.上级评 && p.自评 ? `上级评 ${比.上级}% + 自评 ${比.自评}%` : p.上级评 ? "仅上级评" : "仅自评";
};
const 五项of = (r: 分行): 五项分 => ({ cognition: r.cognition, expertise: r.expertise, relationship: r.relationship, negotiation: r.negotiation, execution: r.execution });
function 读快照权重(r: 分行): 选用套 | null {
  try {
    const w = 校验权重(JSON.parse(r.weights));
    if (w.ok && (r.weightSource === "公司默认" || r.weightSource === "单独一套")) return { 来源: r.weightSource, 版本: r.weightVersion, 权重: w.权重 };
  } catch { /* 坏了回现行 */ }
  return null;
}
function 读快照参与方(r: 分行): 参与方 | null {
  try { const p = 校验参与方(JSON.parse(r.parties)); return p.ok ? p.参与方 : null; } catch { return null; }
}

/** 这个月这些人的分记录（按人分组；分段查，名单长也不爆） */
export async function 读月分们(月: string, ids: string[]): Promise<Map<string, 分行[]>> {
  const 行们 = await 分段查(ids, (段) => prisma.entSkillScore.findMany({ where: { month: 月, subjectId: { in: 段 } } })) as 分行[];
  const 出 = new Map<string, 分行[]>();
  for (const r of 行们) 出.set(r.subjectId, [...(出.get(r.subjectId) ?? []), r]);
  return 出;
}

/**
 * 矩阵：我带的人 × 五项能力（销售只看自己一行；开着自评时有资格看教练台、自己又是销售类的人，多一行自己用来自评）。
 * 开关关着 / 没资格 / 不可用 = null（页面回 404）；时钟由调用方注入；月 = 要看的月份（非法 / 比当月晚都当当月）
 */
export async function 读能力矩阵(me: { id: string; role?: string | null; name?: string }, 现在: Date = new Date(), 要看的月?: string): Promise<矩阵数据 | null> {
  if (!(await 能力打分开着())) return null;
  const org = await 读组织();
  const 范围 = 矩阵范围(me, org);
  if (!org || !范围) return null;
  const 当月 = 月份标签(现在);
  const 月 = 要看的月 && 月份格式.test(要看的月) && 要看的月 <= 当月 ? 要看的月 : 当月;
  const 存档 = await 读权重存档();
  const 参 = await 读参与方();
  const 视图中 = await 正在切换视图();
  const 当月标 = 月 === 当月;
  const 人们 = [...范围];
  if (参.自评 && !人们.some((x) => x.id === me.id) && 能当负责人(org, me.id) && 是销售角色(org, me.id)) 人们.push({ id: me.id, 来源: "本人" });
  const 分们 = await 读月分们(月, 人们.map((x) => x.id));
  const 打分人ids = [...new Set([...分们.values()].flat().map((r) => r.raterId))];
  const 名 = new Map((await 分段查([...new Set([...人们.map((x) => x.id), ...打分人ids])], (段) => defaultClient.user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } }))).map((u) => [u.id, u.name]));
  const 单元 = (r: 分行 | undefined, 不计入: boolean): 打分单元 | null => (r ? { 分: 五项of(r), 打分人: 名.get(r.raterId) ?? "已不在的成员", 于: r.ratedAt.toISOString(), 次: r.revision, 不计入 } : null);
  const 行们: 矩阵行[] = 人们.map(({ id, 来源 }) => {
    const 本月 = (分们.get(id) ?? []).slice().sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id));
    const 本人 = id === me.id;
    const 上记 = 本月.find((r) => r.party === "上级");
    const 自记 = 本月.find((r) => r.party === "自评");
    // 锁定的权重 / 参与方取哪一行的：别人看 = 本月第一行；本人看自己 = 只认自己的自评行（自评行存的是提交那一刻的现行设置，和上级打没打无关）。本人没自评时若还去读第一行（可能是上级打的），
    // 权重版本、旧月有没有「套」、本月按哪种算都会反推出上级打没打过（12-13 审出）。本人自评行存的是他提交那一刻的现行设置（不是拷第一行的），所以可能和上级看到的不同
    const 锁行 = 本人 ? 自记 : 本月[0];
    const 锁 = 锁行 ? 读快照权重(锁行) : null;
    const 套 = 锁 ?? 选用权重(存档, id);
    const 行参 = (锁行 && 读快照参与方(锁行)) || 参; // 参与方设置和权重一起在当月第一次有分时锁定，之后改设置不回改这个月
    const 套可显示 = 当月标 || !!锁; // 看旧月时没分的人没有「当时那套」，不拿现行的冒充
    const 比 = 生效比例(行参);
    // 旧月没有任何分（本人看 = 没有自己的自评行）：没有「当时的设置」可说，写「—」，不拿现行的冒充
    const 本月按文 = 当月标 || 锁行 ? 按文(行参) : "—";
    // 保守：本人看不到上级给的分；本人这一行只按自评合成（锁定里自评没份额则不计入），综合分只在「这月只有自评参与」时才给（否则综合分里混着上级分）
    const 合 = 本人
      ? 合成综合(套.权重, { 上级: 0, 自评: 行参.自评 ? 100 : 0 }, null, 自记 ? 五项of(自记) : null)
      : 合成综合(套.权重, 比, 上记 ? 五项of(上记) : null, 自记 ? 五项of(自记) : null);
    const 可打 = 月 === 当月 && !视图中;
    return {
      id, 名: 名.get(id) ?? "已不在的成员", 来源, 套, 套可显示, 月快照: 做月快照(月, 套, 行参), 本月按: 本月按文, 格子: 合.单项,
      合计: 本人 && 行参.上级评 ? null : 合.综合,
      仅: 本人 ? null : 合.仅,
      上级: 本人 ? null : 单元(上记, 比.上级 === 0), 自评: 单元(自记, 比.自评 === 0),
      能: { 上级: 可打 && 能给他打(me, org, id, "上级", 参).ok, 自评: 可打 && 能给他打(me, org, id, "自评", 参).ok },
    };
  }).sort((a, b) => a.名.localeCompare(b.名, "zh"));
  return { 月, 现月: 当月, 当月: 月 === 当月, 只看自己: 人们.length === 1 && 人们[0].来源 === "本人", 视图中, 行们, 参与方: 参, 比例: 生效比例(参) };
}
