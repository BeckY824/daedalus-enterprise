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
import { 包库 } from "@/lib/pack-db";
import { 读人员 } from "@/lib/pack-read";
import { 分段查 } from "@/lib/sql-chunk";
import { 权限组织, 读组织 } from "@/lib/enterprise/org";
import { 能给他打, 能被打分, 有能打的直属上级 } from "@/packs/coach/lib/skill-score-who";
import type { 组织 } from "@/lib/project-core/org-core";
import { 能看教练台, 我带的人, type 带人来源 } from "@/packs/coach/lib/coach-desk";
import { 能改后台设置 } from "@/lib/enterprise/permissions";
import { 正在切换视图 } from "@/lib/enterprise/view-as";
import {
  开关键, 权重键, 参与键, 能力们, 能力键们, 权重串, 校验权重, 校验参与方, 解读权重存档, 解读参与方, 选用权重, 月份标签, 生效比例, 做月快照, 月份格式, 合成综合, 生效存档, 折比例, 解读比例待, 挪月, 现行版本of,
  type 比例待, type 待权重, type 参与方, type 月快照, type 权重, type 权重存档, type 选用套, type 五项分, type 打分方,
} from "@/packs/coach/lib/skill-score-rules";

const prisma = 包库("教练");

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
// 设置的读写这里直接查：比对后写要库里没走缓存的原文，底座没有现成函数（参与方那一组同理）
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
// （比对后写：setSetting 没有「原值对得上才写」）
export async function 写权重存档CAS(原文: string | null, 后: 权重存档): Promise<boolean> {
  const 新文 = JSON.stringify(后);
  const 成 = 原文 == null
    ? await prisma.setting.create({ data: { key: 权重键, value: 新文 } }).then(() => true, (e: { code?: string }) => { if (e?.code === "P2002") return false; throw e; }) // 只认撞主键＝别人刚存；锁超时等库错误照常抛
    : (await prisma.setting.updateMany({ where: { key: 权重键, value: 原文 }, data: { value: 新文 } })).count === 1;
  invalidateSettingsCache();
  return 成;
}
const 别人刚改 = { ok: false as const, error: "别人刚改过，请刷新页面再改" };

export async function 读参与方(月?: string): Promise<参与方> {
  const { 参与方, 比例待 } = await 读参与方存档();
  return 折比例(参与方, 比例待, 月);
}
/** 存的原样：已生效的参与方 + 「从某月起改占比」（没有 = null） */
export async function 读参与方存档(): Promise<{ 参与方: 参与方; 比例待: 比例待 | null }> {
  const 存 = await getSetting<unknown>(参与键);
  const { 参与方, 坏 } = 解读参与方(存);
  if (坏) console.error(`[能力打分] ${参与键} 存的值不合法，已按默认用`);
  return { 参与方, 比例待: 坏 ? null : 解读比例待(存) };
}

/** 参与方存档的库里原文（不走缓存）：改参与方时当「读到的版本」，写时比对 */
export async function 读参与原文(): Promise<string | null> {
  return (await prisma.setting.findUnique({ where: { key: 参与键 } }))?.value ?? null;
}
/** 页面打开时看到的「存的原样」（现行参与方 + 比例待）：保存时交回，和库里原文比对，不一致就拒 */
export type 参与基准 = { 参与方: 参与方; 比例待: 比例待 | null };
function 解读参与原文(原文: string | null): 参与基准 {
  let 存: unknown = null;
  try { 存 = 原文 == null ? null : JSON.parse(原文); } catch { 存 = "坏"; }
  const { 参与方, 坏 } = 解读参与方(存);
  return { 参与方, 比例待: 坏 ? null : 解读比例待(存) };
}
/** 库里现在的参与方基准（页面打开时拿到的就是它；测试 / 脚本用它当「刚打开页面」） */
export async function 读参与基准(): Promise<参与基准> {
  return 解读参与原文(await 读参与原文());
}
/** 交回来的基准长什么样才认；格式不对 = null（按旧页面拒） */
function 认基准(x: unknown): 参与基准 | null {
  const o = x as { 参与方?: unknown; 比例待?: unknown } | null;
  if (!o || typeof o !== "object") return null;
  const v = 校验参与方(o.参与方);
  if (!v.ok) return null;
  if (o.比例待 === null) return { 参与方: v.参与方, 比例待: null };
  const t = 解读比例待({ 比例待: o.比例待 });
  return t ? { 参与方: v.参与方, 比例待: t } : null;
}
const 同基准 = (a: 参与基准, b: 参与基准) =>
  a.参与方.上级评 === b.参与方.上级评 && a.参与方.自评 === b.参与方.自评 && a.参与方.上级比例 === b.参与方.上级比例
  && (a.比例待 === null ? b.比例待 === null : b.比例待 !== null && a.比例待.起 === b.比例待.起 && a.比例待.上级比例 === b.比例待.上级比例);
/** 比对后写参与方：只有库里还是读到的那份原文才写成（没有这个 key 时靠主键撞来判别人刚建过），同 写权重存档CAS */
async function 写参与CAS(原文: string | null, 存: unknown): Promise<boolean> {
  const 新文 = JSON.stringify(存);
  const 成 = 原文 == null
    ? await prisma.setting.create({ data: { key: 参与键, value: 新文 } }).then(() => true, (e: { code?: string }) => { if (e?.code === "P2002") return false; throw e; })
    : (await prisma.setting.updateMany({ where: { key: 参与键, value: 原文 }, data: { value: 新文 } })).count === 1;
  invalidateSettingsCache();
  return 成;
}

/** 「开过」键：整块功能打开过一次就写（之后改权重 / 占比一律从次月起；从没打开过之前设的，打开当月就用） */
export const 开过键 = "coach.skill.opened.v1";
/** 整块功能开过没有：现在开着、或写过开过键、或已经有人打过分，都算开过 */
export async function 开过么(): Promise<boolean> {
  if (await 能力打分开着()) return true;
  if (await getSetting<unknown>(开过键)) return true;
  return !!(await prisma.entSkillScore.findFirst({ select: { id: true } }));
}

export type 打分候选 = { id: string; 名: string; 单独一套: boolean };
export type 打分设置概况 = {
  能改: boolean; 只读原因?: "视图" | "权限";
  开: boolean; 存档: 权重存档; 参与方: 参与方; 比例: { 上级: number; 自评: number };
  /** 现在是哪个月（北京时间，注入时钟）；存档 / 参与方 = 这个月已经在用的 */
  现月: string;
  /** 开过没有：没开过之前设的，打开当月就用，页面不写「次月起」 */
  开过: boolean;
  /** 已经改了、还没到起始月的权重（整套）和上级占比：页面写「这个月仍用…，下个月起用…」；没有 = null */
  待权重: 待权重 | null; 待比例: 比例待 | null;
  /** 能单独设权重的人：要被打分的人（角色里含「销售」）。单独一套按「待生效的」算（有待生效的就看待里有没有） */
  候选: 打分候选[];
  /** 参与方存的原样（现行 + 比例待）：保存「谁来打分」时原样交回做版本比对 */
  参与基准: 参与基准;
};
type 结果 = { ok: true; 概况: 打分设置概况 } | { ok: false; error: string };

async function 概况of(me: 人, 现在: Date): Promise<打分设置概况> {
  const 有权 = 能改后台设置(me, await 权限组织());
  const 视图中 = 有权 && (await 正在切换视图());
  const org = await 读组织();
  const 现月 = 月份标签(现在);
  const 原 = await 读权重存档();
  const 已 = 生效存档(原, 现月);
  const 待权重 = 原.待 && 原.待.起 > 现月 ? 原.待 : null;
  const 目标按人 = 待权重 ? 待权重.按人 : 已.按人;
  const ids = org ? [...org.成员.keys()].filter((id) => 能被打分(org, id)) : [];
  const 名 = new Map((await 分段查(ids, (段) => 读人员("教练", "不限范围").user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } }))).map((u) => [u.id, u.name]));
  const 参与基准 = 解读参与原文(await 读参与原文());
  const { 参与方: 基, 比例待: 原待比例 } = 参与基准;
  const 参 = 折比例(基, 原待比例, 现月);
  const 待比例 = 原待比例 && 原待比例.起 > 现月 ? 原待比例 : null;
  return {
    能改: 有权 && !视图中, ...(有权 && !视图中 ? {} : { 只读原因: 视图中 ? ("视图" as const) : ("权限" as const) }),
    开: await 能力打分开着(), 存档: 已, 参与方: 参, 比例: 生效比例(参), 现月, 开过: await 开过么(), 待权重, 待比例, 参与基准,
    候选: ids.map((id) => ({ id, 名: 名.get(id) ?? "已不在的成员", 单独一套: !!目标按人[id] })).sort((a, b) => a.名.localeCompare(b.名, "zh")),
  };
}

/** 设置页上的卡：不可用（不是企业版 / 授权层没放行）回 null；不是能改后台设置的人也回 null（里面有全体销售名单和每人单独权重，页面藏了接口也要拦） */
export async function 读打分设置(me: 人, 现在: Date = new Date()): Promise<打分设置概况 | null> {
  if (!可用()) return null;
  if (!能改后台设置(me, await 权限组织())) return null;
  return 概况of(me, 现在);
}

async function 能改(me: 人, 要开着: boolean): Promise<string | null> {
  if (!可用()) return "这个功能没有开通";
  if (!能改后台设置(me, await 权限组织())) return "只有系统管理员能改";
  if (await 正在切换视图()) return "切换视图中不能改";
  // 从没打开过：先设好、打开当月就用；打开过一次再关着，就不能改了（和以前一样）
  if (要开着 && !(await 能力打分开着()) && (await 开过么())) return "能力打分没有打开";
  return null;
}

/** 改整块功能开关；没变化不留痕。第一次打开或第一次关时写「开过」键：从这以后改权重 / 占比都从次月起 */
export async function 设打分开关(me: 人, 开: unknown, 现在: Date = new Date()): Promise<结果> {
  const 不能 = await 能改(me, false);
  if (不能) return { ok: false, error: 不能 };
  if (typeof 开 !== "boolean") return { ok: false, error: "开关只能是开或关" };
  const 旧 = await 能力打分开着();
  if (旧 !== 开) {
    await 写能力开关(能力表.能力打分, 开);
    if (!(await getSetting<unknown>(开过键))) await setSetting(开过键, { 月: 月份标签(现在) }); // 开、关都写：升级前就开着、没打过分、升级后先关的，也算开过
    await recordAudit({ user: me, action: "update", entity: "Setting", entityId: 能力键前缀 + 开关键, summary: `能力打分${开 ? "打开" : "关闭"}`, detail: { 前: 旧, 后: 开 } });
  }
  return { ok: true, 概况: await 概况of(me, 现在) };
}

const 差话 = (a: 权重, b: 权重) => 能力们.filter(({ 键 }) => a[键] !== b[键]).map(({ 键, 名 }) => `${名} ${a[键]}→${b[键]}`).join("；");
type 套们 = { 公司: 权重; 按人: Record<string, 权重> };
const 同权重 = (a: 权重, b: 权重) => 能力键们.every((k) => a[k] === b[k]);
const 同套们 = (a: 套们, b: 套们) => {
  const ids = new Set([...Object.keys(a.按人), ...Object.keys(b.按人)]);
  return 同权重(a.公司, b.公司) && [...ids].every((id) => a.按人[id] && b.按人[id] && 同权重(a.按人[id], b.按人[id]));
};
/**
 * 改权重的统一落法（公司默认、按人单独一套、撤掉单独一套都走这里）：权重从次月起生效。
 * 底 = 已经有「待生效」的就在它上面接着改（同一个月改几次，最后一次的整套为准），否则在这个月已生效的那一套上改；
 * 改出来和这个月已生效的一样 = 没有待生效（等于改回去了）；从没打开过功能时直接生效（打开当月就用）。「现行」永远不动，当月所有人（打过的、没打的）都按改前那套
 */
function 落权重(旧: 权重存档, 现月: string, 立即: boolean, 改: (底: 套们) => 套们 | null): { 后: 权重存档; 起: string | null } | null {
  const 已 = 生效存档(旧, 现月);
  const 底: 套们 = !立即 && 旧.待 && 旧.待.起 > 现月 ? 旧.待 : 已;
  const 新 = 改({ 公司: 底.公司, 按人: { ...底.按人 } });
  if (!新) return null;
  if (立即) return { 后: { 版本: 旧.版本 + 1, 公司: 新.公司, 按人: 新.按人 }, 起: null };
  const 同已生效 = 同套们(新, 已);
  const 起 = 挪月(现月, 1);
  const 现行 = 现行版本of(旧, 现月); // 版本号跟生效走：改了次月起的，当月仍标改前那一版，到了起始月才换成这次的
  return { 后: { 版本: 旧.版本 + 1, 现行版本: 现行, 公司: 已.公司, 按人: 已.按人, ...(同已生效 ? {} : { 待: { 起, 公司: 新.公司, 按人: 新.按人, 版本: 旧.版本 + 1 } }) }, 起: 同已生效 ? null : 起 };
}
const 生效话 = (起: string | null, 立即: boolean) => (立即 ? "（还没打开过，打开当月就用）" : 起 ? `；从 ${起} 起生效，这个月所有人仍用原来的` : "；改回了现在在用的，没有待生效的");

/** 改公司默认那一套；整套校验（合计 100）；页面带打开时的版本号，与库里不一致就拒；没变化不涨版本、不留痕。从次月起生效 */
export async function 设公司权重(me: 人, 交来: unknown, 页面版本: unknown, 现在: Date = new Date()): Promise<结果> {
  const 不能 = await 能改(me, true);
  if (不能) return { ok: false, error: 不能 };
  const 新 = 校验权重(交来);
  if (!新.ok) return 新;
  const 原文 = await 读权重原文();
  const 旧 = 解读原文(原文);
  if (页面版本 !== 旧.版本) return 别人刚改; // 旧页面（别人在你打开后改过）：同一次比对里核版本，不写库不留痕
  const 现月 = 月份标签(现在);
  const 立即 = !(await 开过么());
  let 前: 权重 = 旧.公司;
  const 落 = 落权重(旧, 现月, 立即, (底) => { 前 = 底.公司; return 同权重(底.公司, 新.权重) ? null : { ...底, 公司: 新.权重 }; });
  if (!落) return { ok: true, 概况: await 概况of(me, 现在) };
  if (!(await 写权重存档CAS(原文, 落.后))) return 别人刚改;
  await recordAudit({ user: me, action: "update", entity: "Setting", entityId: 权重键, summary: `能力打分公司默认权重改了（第 ${落.后.版本} 版）：${差话(前, 新.权重)}${生效话(落.起, 立即)}`, detail: { 前, 后: 新.权重, 版本: 落.后.版本, 生效月: 落.起 ?? 现月 } });
  return { ok: true, 概况: await 概况of(me, 现在) };
}

/** 给某个人单独设一套（权重 = null：撤掉、回公司默认）；对象必须是要被打分的人（角色里含销售）；没变化不留痕。从次月起生效 */
export async function 设个人权重(me: 人, userId: unknown, 交来: unknown, 页面版本: unknown, 现在: Date = new Date()): Promise<结果> {
  const 不能 = await 能改(me, true);
  if (不能) return { ok: false, error: 不能 };
  const org = await 读组织();
  if (typeof userId !== "string" || !能被打分(org, userId)) return { ok: false, error: "这个人不能单独设权重" };
  const 原文 = await 读权重原文();
  const 旧 = 解读原文(原文);
  if (页面版本 !== 旧.版本) return 别人刚改;
  let 校验后: 权重 | null = null;
  if (交来 !== null) {
    const 新 = 校验权重(交来);
    if (!新.ok) return 新;
    校验后 = 新.权重;
  }
  const 现月 = 月份标签(现在);
  const 立即 = !(await 开过么());
  let 说 = "";
  let 前: 权重 | null = null;
  const 落 = 落权重(旧, 现月, 立即, (底) => {
    前 = 底.按人[userId] ?? null;
    const 按人 = { ...底.按人 };
    if (校验后 === null) {
      if (!按人[userId]) return null;
      说 = "改回公司默认";
      delete 按人[userId];
    } else {
      if (按人[userId] && 同权重(按人[userId], 校验后)) return null;
      说 = 按人[userId] ? `单独一套改了：${差话(按人[userId], 校验后)}` : `设了单独一套：${权重串(校验后)}`;
      按人[userId] = 校验后;
    }
    return { ...底, 按人 };
  });
  if (!落) return { ok: true, 概况: await 概况of(me, 现在) };
  const 名 = (await 读人员("教练", "不限范围").user.findUnique({ where: { id: userId }, select: { name: true } }))?.name ?? userId;
  if (!(await 写权重存档CAS(原文, 落.后))) return 别人刚改;
  await recordAudit({ user: me, action: "update", entity: "Setting", entityId: 权重键, summary: `能力打分「${名}」${说}（第 ${落.后.版本} 版）${生效话(落.起, 立即)}`, detail: { 对象: userId, 前, 后: 校验后, 版本: 落.后.版本, 生效月: 落.起 ?? 现月 } });
  return { ok: true, 概况: await 概况of(me, 现在) };
}

/**
 * 改参与方：上级评 / 自评两个开关即时生效（已打的分按各自存下的快照，不回改）；「上级占比」从次月起（存成「比例待」，同一个月改几次以最后一次为准）；没变化不留痕。
 * 从没打开过功能时占比也直接生效
 */
export async function 设参与方(me: 人, 交来: unknown, 页面基准: unknown, 现在: Date = new Date()): Promise<结果> {
  const 不能 = await 能改(me, true);
  if (不能) return { ok: false, error: 不能 };
  const 新 = 校验参与方(交来);
  if (!新.ok) return 新;
  const 原文 = await 读参与原文();
  const { 参与方: 基, 比例待: 原待 } = 解读参与原文(原文);
  const 页面 = 认基准(页面基准);
  if (!页面 || !同基准(页面, { 参与方: 基, 比例待: 原待 })) return 别人刚改; // 旧页面（别人在你打开后改过）：不写库不留痕
  const 现月 = 月份标签(现在);
  const 立即 = !(await 开过么());
  const 已 = 折比例(基, 原待, 现月); // 这个月已经在用的
  const 目标比例 = !立即 && 原待 && 原待.起 > 现月 ? 原待.上级比例 : 已.上级比例; // 接着待生效的改
  const 两边 = 新.参与方.上级评 && 新.参与方.自评;
  const 填 = 新.参与方.上级比例;
  // 功能开过以后：只开一方时现行占比保持原值、未到期的「比例待」原样留着；同一次保存里改了占比的，记成次月起的待改（再开另一方时次月起用）。从没开过：照旧直接存
  const 比例变了 = (两边 || !立即) && 填 !== 目标比例;
  const 开关变了 = 已.上级评 !== 新.参与方.上级评 || 已.自评 !== 新.参与方.自评;
  if (开关变了 || 比例变了) {
    const 起 = 立即 ? null : 挪月(现月, 1);
    const 新比例 = 比例变了 ? 填 : 目标比例;
    const 同已用 = 新比例 === 已.上级比例;
    const 存 = 立即 ? { 上级评: 新.参与方.上级评, 自评: 新.参与方.自评, 上级比例: 填 }
      : { 上级评: 新.参与方.上级评, 自评: 新.参与方.自评, 上级比例: 已.上级比例, ...(!同已用 && 起 ? { 比例待: { 起, 上级比例: 新比例 } } : {}) };
    if (!(await 写参与CAS(原文, 存))) return 别人刚改;
    const 开话 = (p: { 上级评: boolean; 自评: boolean }) => `上级评${p.上级评 ? "开" : "关"}、自评${p.自评 ? "开" : "关"}`;
    const 单方话 = !两边 && !立即 ? `；只开一方，占比保持 ${已.上级比例}%${!同已用 && 起 ? `，${起} 起改为 ${新比例}% 的待改仍留着` : ""}` : "";
    await recordAudit({
      user: me, action: "update", entity: "Setting", entityId: 参与键,
      summary: `能力打分参与方改了：${开话(已)}、上级比例 ${已.上级比例} → ${开话(新.参与方)}、上级比例 ${立即 ? 填 : 新比例}${开关变了 ? "（开关马上生效，已打的分按当时的设置）" : ""}${比例变了 && !立即 ? `；占比从 ${起} 起生效，这个月仍用 ${已.上级比例}` : ""}${单方话}`,
      detail: { 前: 已, 前待改: 原待, 后: { ...新.参与方, 上级比例: 立即 ? 填 : 新比例 }, 后待改: !立即 && !同已用 && 起 ? { 起, 上级比例: 新比例 } : null, 占比生效月: 比例变了 ? (起 ?? 现月) : null },
    });
  }
  return { ok: true, 概况: await 概况of(me, 现在) };
}

/** 这个人本人最近一个有分的月（不晚于「当月」）；一个都没有 = null。走 (subjectId, month) 索引，只对原判定没有入口的人才多查这一句 */
export async function 本人最近有分月(id: string, 当月: string): Promise<string | null> {
  return (await prisma.entSkillScore.findFirst({ where: { subjectId: id, month: { lte: 当月 } }, orderBy: { month: "desc" }, select: { month: true } }))?.month ?? null;
}

/** 左栏要不要出「能力矩阵」：开关开着、且这个人有资格看（同主管工作台）；原判定没有时，再看本人有没有任何一个月的分（后来被去掉销售的人，旧月的分仍能自己看）；出错当没有，不拖垮整个壳 */
export async function 能力矩阵入口of(me: { id: string; role?: string | null }, 现在: Date = new Date()): Promise<boolean> {
  try {
    if (!(await 能力打分开着())) return false;
    const org = await 读组织();
    if (矩阵范围(me, org) !== null) return true;
    return !!org && org.成员.has(me.id) && (await 本人最近有分月(me.id, 月份标签(现在))) !== null;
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
  return 能被打分(org, me.id) ? [{ id: me.id, 来源: "本人" }] : null;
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
  /** 上级的分：本人看自己这一行时，开着自评就要先交了自评才有（见 上级分待自评）；没开自评、或过了月，一律看得到 */
  上级: 打分单元 | null;
  自评: 打分单元 | null;
  /** 本人看自己这一行：开着自评、本月自评还没交 = 要先交自评才看得到上级的分（页面写「交了自评才能看到上级的分」；不管上级打没打都是 true，不泄露） */
  上级分待自评: boolean;
  /** 本人这一行：上级的分和自评都有了 = 自评已锁定，不能再改（服务端也拦） */
  自评已锁: boolean;
  /** 上级评开着，但这个人没有能打分的直属上级（没设、已停用、只读角色等）：格子标「直属上级不能打分」，不是空白 */
  无人能打: boolean;
  /** 页面能不能给这一行打：上级评 / 自评（当月、开关开着、非切换视图、在范围里才 true） */
  能: { 上级: boolean; 自评: boolean };
};
export type 矩阵数据 = { /** 本人已不在可看范围、只靠旧月的分进来，而这个月没有他的分：页面写「这个月没有你的分」 */ 本人无分: boolean; 月: string; /** 注入时钟算出的「现在这个月」 */ 现月: string; 当月: boolean; 只看自己: boolean; 视图中: boolean; 行们: 矩阵行[]; 参与方: 参与方; 比例: { 上级: number; 自评: number } };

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
  if (!org) return null;
  const 当月 = 月份标签(现在);
  let 范围 = 矩阵范围(me, org);
  const 带月 = !!要看的月 && 月份格式.test(要看的月) && 要看的月 <= 当月;
  // 本人永远能看自己的分（含旧月；后来不能看教练台、不再是销售也不 404）：没有别的范围时只给本人那一行。
  // 没带月份且当月没分 → 落到他最近有分的那个月；有过分的人切到没分的月是空表（不 404）；从没有过分又没资格的 404
  const 最近 = 范围 || !org.成员.has(me.id) ? null : await 本人最近有分月(me.id, 当月);
  const 本人靠旧月 = !范围;
  if (本人靠旧月 && !最近) return null;
  const 月 = 带月 ? 要看的月! : 本人靠旧月 && 最近 ? 最近 : 当月;
  const 我的分 = org.成员.has(me.id) ? await prisma.entSkillScore.findFirst({ where: { month: 月, subjectId: me.id }, select: { id: true } }) : null;
  if (!范围) 范围 = [];
  const 存档 = await 读权重存档();
  const 参 = await 读参与方(月); // 上级占比到「月」这个月才换新的；两个开关是即时的
  const 视图中 = await 正在切换视图();
  const 当月标 = 月 === 当月;
  const 分们0 = await 读月分们(月, 范围.map((x) => x.id));
  // 只列要被打分的人（角色里含「销售」）；后来去掉销售的，这个月有分的照列（旧月照看，只是不能再打）
  const 人们 = 范围.filter((x) => 能被打分(org, x.id) || (分们0.get(x.id)?.length ?? 0) > 0);
  // 我打过、后来不再是销售（不在「我带的人」里）的人：同时满足才补——我现在能看教练台、他现在不能被打分、他仍在我的下级或本线范围里。
  // 换了直属、我降成只任销售的，都不补（否则旧直属 / 降级后还能看到别人的分）。本人那一行单独处理（下面）
  if (能看教练台(me, org)) {
    const 我范围 = new Map(我带的人(me, org, true).map((x) => [x.id, x.来源]));
    const 打过 = await prisma.entSkillScore.findMany({ where: { month: 月, raterId: me.id }, select: { subjectId: true } });
    for (const { subjectId: id } of 打过) {
      const 来 = 我范围.get(id);
      if (id !== me.id && 来 && org.成员.has(id) && !能被打分(org, id) && !人们.some((x) => x.id === id)) 人们.push({ id, 来源: 来 });
    }
  }
  // 本人那一行：有自己的分（旧月照看、不能再打）、或开着自评且自己是被打分的人
  if (!人们.some((x) => x.id === me.id) && org.成员.has(me.id) && (我的分 || (参.自评 && 能被打分(org, me.id)))) 人们.push({ id: me.id, 来源: "本人" });
  const 分们 = await 读月分们(月, 人们.map((x) => x.id));
  const 打分人ids = [...new Set([...分们.values()].flat().map((r) => r.raterId))];
  const 名 = new Map((await 分段查([...new Set([...人们.map((x) => x.id), ...打分人ids])], (段) => 读人员("教练", "不限范围").user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } }))).map((u) => [u.id, u.name]));
  const 单元 = (r: 分行 | undefined, 不计入: boolean): 打分单元 | null => (r ? { 分: 五项of(r), 打分人: 名.get(r.raterId) ?? "已不在的成员", 于: r.ratedAt.toISOString(), 次: r.revision, 不计入 } : null);
  const 行们: 矩阵行[] = 人们.map(({ id, 来源 }) => {
    const 本月 = (分们.get(id) ?? []).slice().sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id));
    const 本人 = id === me.id;
    const 上记 = 本月.find((r) => r.party === "上级");
    const 自记 = 本月.find((r) => r.party === "自评");
    // 本人能不能看到上级的分（E-1269 回改）：没开自评 = 上级一打就看得到；开着自评 = 本月交了自评才看得到；过了月一律看得到（当时没交自评也看得到）。
    // 「开着」按现在的开关算（中途改开关：开→关马上看得到，关→开没交自评的又要先交）。不看得见时：上级的分、综合分、锁定的权重 / 占比、「本月按」都只认自己的自评行（没交 = 现行设置），
    // 一点上级的痕迹都不带（打没打、打了多少、哪个版本的权重）
    const 看得见上级 = !本人 || !当月标 || !参.自评 || !!自记 || !能被打分(org, id); // 本人当月被去掉「销售」：他已交不了自评，直接看得到上级分
    const 锁行 = 看得见上级 ? 本月[0] : 自记;
    const 锁 = 锁行 ? 读快照权重(锁行) : null;
    const 套 = 锁 ?? 选用权重(存档, id, 月);
    const 行参 = (锁行 && 读快照参与方(锁行)) || 参; // 参与方设置和权重一起在当月第一次有分时锁定，之后改设置不回改这个月
    const 套可显示 = 当月标 || !!锁; // 看旧月时没分的人没有「当时那套」，不拿现行的冒充
    const 比 = 生效比例(行参);
    // 旧月没有任何分：没有「当时的设置」可说，写「—」，不拿现行的冒充
    const 本月按文 = 当月标 || 锁行 ? 按文(行参) : "—";
    const 合 = 合成综合(套.权重, 比, 看得见上级 && 上记 ? 五项of(上记) : null, 自记 ? 五项of(自记) : null);
    const 可打 = 月 === 当月 && !视图中;
    const 自评锁 = 本人 && 看得见上级 && !!上记 && !!自记;
    return {
      id, 名: 名.get(id) ?? "已不在的成员", 来源, 套, 套可显示, 月快照: 做月快照(月, 套, 行参), 本月按: 本月按文, 格子: 合.单项,
      合计: 合.综合,
      仅: 合.仅,
      上级: 看得见上级 ? 单元(上记, 比.上级 === 0) : null, 自评: 单元(自记, 比.自评 === 0),
      上级分待自评: !看得见上级 && 参.上级评, 自评已锁: 自评锁, 无人能打: 参.上级评 && !本人 && 当月标 && !上记 && !有能打的直属上级(org, id), // 只在当月且没有上级分时标；打完后上级停用 / 撤掉、旧月都不按今天的组织判
      能: { 上级: 可打 && 能给他打(me, org, id, "上级", 参).ok, 自评: 可打 && !自评锁 && 能给他打(me, org, id, "自评", 参).ok },
    };
  }).sort((a, b) => a.名.localeCompare(b.名, "zh"));
  return { 本人无分: 本人靠旧月 && 行们.length === 0, 月, 现月: 当月, 当月: 月 === 当月, 只看自己: 人们.length === 1 && 人们[0].来源 === "本人", 视图中, 行们, 参与方: 参, 比例: 生效比例(参) };
}
