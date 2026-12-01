/**
 * 客户三态 · 驻场暂缓（E-671 / E-675）：给一位负责人暂停回收计时，同一时间系统硬限 1 位。
 *
 * 口径：
 *   - 只有系统管理员（业务角色判，没设业务角色就没权限）能打 / 撤 / 续，不设申请入口；打、撤、续、到期都写操作日志
 *   - 暂缓中：他名下客户状态「驻场暂缓」，计时停住、不进沉睡待定 / 即将回收、不发回收提醒、夜扫不收（算三态 返回 不计时）
 *   - 撤销 / 到期后：接着原来的天数走，暂缓那整段天数不算（基准日顺延，同「推后天数」做法，见 tri-state.ts 驻场暂缓顺延天）
 *   - 暂缓期间有有效沟通：从那天起照常重新算第 0 天（不再扣暂缓天数）
 *   - 一次最多 30 天，到期自动恢复计时并提醒所有系统管理员（站内 + 飞书走现有通知通道）；要续必须系统管理员再点「续 30 天」，每次续最多 30 天
 *
 * 存哪：Setting 一格（驻场暂缓键）：当前 = 现在这一条（负责人、开始日、到期日、发起人、撤销日、续了几次、到期提醒发了没），
 * 历史 = 已经结束的几段（撤销、到期后又换人 / 重新打的）。日子都是北京日；一段 = 起（含）～ 止（不含）。
 * 算三态读它（tri-state-db.ts 收三态客户）：暂缓中 → 驻场暂缓中；已结束的段 → 驻场暂缓段们
 */
import { getSetting, invalidateSettingsCache } from "@/lib/settings";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/audit";
import { beijingDay } from "@/lib/business-clock";
import { 查完再写 } from "@/lib/check-then-write";
import { 加天, 算三态, type 驻场暂缓段 } from "./tri-state";
import { 读组织, type 组织 } from "./org";
import { 能改后台设置 } from "./permissions";
import { 系统管理员们 } from "./tri-state-people";
import { notify } from "./notify";
import { 系统 } from "@/lib/project/timeout";

export const 驻场暂缓键 = "entTriOnsiteHold";
/** 一次最多 30 天；续一次也是 30 天 */
export const 驻场暂缓天数 = 30;

export type 驻场暂缓当前 = {
  userId: string;
  起日: string;
  /** 到这天（含）起恢复计时：暂缓覆盖 起日 ≤ 日 < 到期日 */
  到期日: string;
  发起人Id: string;
  /** 提前撤销的日子（那天起恢复计时）；没撤 null */
  撤销日: string | null;
  续了几次: number;
  /** 暂缓开始时已经「该进公海」（到期）的客户：不受影响，不冻结、不顺延（E-677） */
  不受影响ids?: string[];
  /** 到期那晚已经给系统管理员发过提醒 */
  到期已提醒: boolean;
};
export type 驻场暂缓存档 = { 当前: 驻场暂缓当前 | null; 历史: { userId: string; 起日: string; 止日: string; 不受影响ids?: string[] }[] };

const 空存档 = (): 驻场暂缓存档 => ({ 当前: null, 历史: [] });
const 是日 = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);

/** 读 Setting，存坏了 / 没存当没有（不抛） */
export function 规整存档(v: unknown): 驻场暂缓存档 {
  if (!v || typeof v !== "object") return 空存档();
  const o = v as { 当前?: Partial<驻场暂缓当前> | null; 历史?: unknown };
  const c = o.当前;
  const 当前 = c && typeof c.userId === "string" && 是日(c.起日) && 是日(c.到期日) && typeof c.发起人Id === "string"
    ? { userId: c.userId, 起日: c.起日, 到期日: c.到期日, 发起人Id: c.发起人Id, 撤销日: 是日(c.撤销日) ? c.撤销日 : null, 续了几次: Number(c.续了几次) || 0, 到期已提醒: !!c.到期已提醒, 不受影响ids: Array.isArray(c.不受影响ids) ? c.不受影响ids.filter((x): x is string => typeof x === "string") : [] }
    : null;
  const 历史 = Array.isArray(o.历史)
    ? o.历史.filter((x): x is { userId: string; 起日: string; 止日: string; 不受影响ids?: string[] } => !!x && typeof x.userId === "string" && 是日(x.起日) && 是日(x.止日))
    : [];
  return { 当前, 历史 };
}

export async function 读驻场暂缓(): Promise<驻场暂缓存档> {
  return 规整存档(await getSetting<unknown>(驻场暂缓键));
}

/** 这一条实际结束的日子：撤销日和到期日取早的 */
const 止日of = (c: 驻场暂缓当前) => (c.撤销日 && c.撤销日 < c.到期日 ? c.撤销日 : c.到期日);

/** 今天还在暂缓里的那一条（没撤、起日已到、没到期）；没有 null。只限一位，所以最多一条 */
export function 现在暂缓中(存: 驻场暂缓存档, 今天: string): 驻场暂缓当前 | null {
  const c = 存.当前;
  return c && 今天 >= c.起日 && 今天 < 止日of(c) ? c : null;
}

/** 某位负责人已经结束 / 排好结束日的暂缓段们（算三态 加到基准日）；还在暂缓的那段也带上，止日是到期日，提前撤销再改短 */
export function 某人的暂缓段们(存: 驻场暂缓存档, userId: string, customerId?: string): 驻场暂缓段[] {
  const 受 = (免: string[] | undefined) => !customerId || !(免 ?? []).includes(customerId);
  const 段: 驻场暂缓段[] = 存.历史.filter((x) => x.userId === userId && 受(x.不受影响ids)).map((x) => ({ 起: x.起日, 止: x.止日 }));
  if (存.当前 && 存.当前.userId === userId && 受(存.当前.不受影响ids)) 段.push({ 起: 存.当前.起日, 止: 止日of(存.当前) });
  return 段;
}

/** 这位客户今天算不算在暂缓里：负责人在暂缓中、且开始暂缓时它没到期（不在不受影响名单里） */
export function 客户在暂缓(存: 驻场暂缓存档, 今天: string, ownerId: string | null | undefined, customerId: string): boolean {
  const 在 = 现在暂缓中(存, 今天);
  return !!在 && 在.userId === ownerId && !(在.不受影响ids ?? []).includes(customerId);
}

export type 暂缓结果 = { ok: true; 到期日: string } | { ok: false; error: string };

type 谁 = { id: string; name?: string | null; role?: string | null };

const 没权限 = "只有系统管理员能设置驻场暂缓";

/** 事务里读存档、改、写回；闸门（只限一位、权限）都在里面判，两个窗口同时点也只成一个 */
async function 改存档(me: 谁, org: 组织, 改: (存: 驻场暂缓存档) => 驻场暂缓存档 | string): Promise<{ ok: true; 存: 驻场暂缓存档 } | { ok: false; error: string }> {
  if (!能改后台设置(me, org)) return { ok: false, error: 没权限 };
  return 查完再写(async (tx) => {
    const 行 = await tx.setting.findUnique({ where: { key: 驻场暂缓键 }, select: { value: true } });
    let 旧: unknown = null;
    try { 旧 = 行 ? JSON.parse(行.value) : null; } catch { 旧 = null; }
    const 新 = 改(规整存档(旧));
    if (typeof 新 === "string") return { ok: false as const, error: 新 };
    const value = JSON.stringify(新);
    await tx.setting.upsert({ where: { key: 驻场暂缓键 }, update: { value }, create: { key: 驻场暂缓键, value } });
    return { ok: true as const, 存: 新 };
  }).finally(() => invalidateSettingsCache());
}

/** 把当前这一条收进历史（它已经结束：撤销了或到期了） */
function 收进历史(存: 驻场暂缓存档): 驻场暂缓存档 {
  const c = 存.当前;
  if (!c) return 存;
  return { 当前: null, 历史: [...存.历史, { userId: c.userId, 起日: c.起日, 止日: 止日of(c), 不受影响ids: c.不受影响ids ?? [] }] };
}

type 名表 = Map<string, string>;
const 读名表 = async (): Promise<名表> => new Map((await prisma.user.findMany({ select: { id: true, name: true } })).map((u) => [u.id, u.name]));
const 名字 = (表: 名表, id: string) => 表.get(id) ?? "（未知成员）";

/** 重算这位名下客户的钟（撤销后马上让列表标签回到真实状态，不等夜扫）；不自动进公海、不发提醒；出错吞掉 */
async function 重算名下(userId: string, 现在: Date) {
  try {
    const ids = (await prisma.customer.findMany({ where: { salesOwnerId: userId, pool: { is: null } }, select: { id: true } })).map((c) => c.id);
    if (ids.length) await (await import("./tri-state-db")).存沟通后重算三态(ids, 现在);
  } catch (e) {
    console.error("驻场暂缓：重算名下客户三态失败", e);
  }
}

/** 开始暂缓这一刻，这位名下已经「该进公海」（到期）的客户：不受影响（E-677 第 4 条）。三态没开 / 算不出来 = 没有 */
async function 已到期的客户(userId: string, 现在: Date): Promise<string[]> {
  try {
    const db = await import("./tri-state-db");
    const 规则 = await (await import("@/lib/project/org-rules-store")).生效组织规则();
    if (!(await db.三态开着(规则))) return [];
    const ids = (await prisma.customer.findMany({ where: { salesOwnerId: userId, pool: { is: null }, poolInvalidAt: null }, select: { id: true } })).map((c) => c.id);
    if (!ids.length) return [];
    const 们 = await db.收三态客户(prisma, ids, 规则, await 读组织(), 现在);
    const 今天 = beijingDay(现在);
    return ids.filter((id) => { const c = 们.get(id); const r = c && 算三态(c.事实, 规则.三态, 今天); return !!r && r.计时 && r.状态 === "该进公海"; });
  } catch (e) {
    console.error("驻场暂缓：查已到期客户失败", e);
    return [];
  }
}

/** 打：给 userId 开 30 天暂缓。已有一位在暂缓中 = 拒（提示是谁） */
export async function 开驻场暂缓(me: 谁, userId: string, 现在: Date = new Date()): Promise<暂缓结果> {
  const org = await 读组织();
  const 表 = await 读名表();
  if (!能改后台设置(me, org)) return { ok: false, error: 没权限 };
  if (!org.成员.has(userId)) return { ok: false, error: "这位成员不在职，不能设置驻场暂缓" };
  const 今天 = beijingDay(现在);
  const 到期日 = 加天(今天, 驻场暂缓天数);
  const 免 = await 已到期的客户(userId, 现在);
  const r = await 改存档(me, org, (存) => {
    const 在 = 现在暂缓中(存, 今天);
    if (在) return `已有一位在驻场暂缓（${名字(表, 在.userId)}，${在.到期日} 到期），同一时间只能一位；先撤销再设置`;
    return { 当前: { userId, 起日: 今天, 到期日, 发起人Id: me.id, 撤销日: null, 续了几次: 0, 到期已提醒: false, 不受影响ids: 免 }, 历史: 收进历史(存).历史 };
  });
  if (!r.ok) return r;
  await recordAudit({ user: { id: me.id, name: me.name ?? "" }, action: "update", entity: "User", entityId: userId, summary: `驻场暂缓：给 ${名字(表, userId)} 开启，${今天} 起 ${驻场暂缓天数} 天（${到期日} 到期自动恢复计时）`, detail: { 驻场暂缓: "开启", 起日: 今天, 到期日 } });
  return { ok: true, 到期日 };
}

/** 撤：回岗，今天起恢复计时（接着原来的天数走）。没有在暂缓中的 = 拒 */
export async function 撤驻场暂缓(me: 谁, 现在: Date = new Date()): Promise<暂缓结果> {
  const org = await 读组织();
  const 表 = await 读名表();
  const 今天 = beijingDay(现在);
  let 撤的: 驻场暂缓当前 | null = null;
  const r = await 改存档(me, org, (存) => {
    const 在 = 现在暂缓中(存, 今天);
    if (!在) return "现在没有人在驻场暂缓";
    撤的 = 在;
    return { ...存, 当前: { ...在, 撤销日: 今天 } };
  });
  if (!r.ok) return r;
  const c = 撤的 as 驻场暂缓当前 | null;
  await recordAudit({ user: { id: me.id, name: me.name ?? "" }, action: "update", entity: "User", entityId: c!.userId, summary: `驻场暂缓：撤销 ${名字(表, c!.userId)} 的暂缓，${今天} 起恢复计时（暂缓 ${c!.起日} ～ ${今天} 的天数不算）`, detail: { 驻场暂缓: "撤销", 起日: c!.起日, 撤销日: 今天 } });
  await 重算名下(c!.userId, 现在);
  return { ok: true, 到期日: c!.到期日 };
}

/**
 * 续 30 天：还在暂缓中 = 到期日往后 30 天；已经到期（自动恢复了计时）= 从今天起重新暂缓 30 天（中间恢复计时的几天照常算）。
 * 已经撤销的不能续，要重新设置
 */
export async function 续驻场暂缓(me: 谁, 现在: Date = new Date()): Promise<暂缓结果> {
  const org = await 读组织();
  const 表 = await 读名表();
  const 今天 = beijingDay(现在);
  let 新到期 = "";
  let 对象 = "";
  // 到期后再续 = 重新停表，那一刻已经到期的客户同样不受影响；先按现存档的负责人查一遍
  const 免2 = await 已到期的客户((await 读驻场暂缓()).当前?.userId ?? "", 现在);
  const r = await 改存档(me, org, (存) => {
    const c = 存.当前;
    if (!c || (c.撤销日 && c.撤销日 <= 今天)) return "现在没有可续的驻场暂缓；已撤销的请重新设置";
    对象 = c.userId;
    if (今天 < c.到期日) {
      新到期 = 加天(c.到期日, 驻场暂缓天数);
      return { ...存, 当前: { ...c, 到期日: 新到期, 续了几次: c.续了几次 + 1, 到期已提醒: false } };
    }
    新到期 = 加天(今天, 驻场暂缓天数);
    const 收 = 收进历史(存);
    return { 当前: { userId: c.userId, 起日: 今天, 到期日: 新到期, 发起人Id: me.id, 撤销日: null, 续了几次: c.续了几次 + 1, 到期已提醒: false, 不受影响ids: 免2 }, 历史: 收.历史 };
  });
  if (!r.ok) return r;
  await recordAudit({ user: { id: me.id, name: me.name ?? "" }, action: "update", entity: "User", entityId: 对象, summary: `驻场暂缓：续 ${驻场暂缓天数} 天（${名字(表, 对象)}），新到期日 ${新到期}`, detail: { 驻场暂缓: "续期", 到期日: 新到期 } });
  // 到期后再续 = 从今天重新停表，名下客户钟要按暂缓中重算
  await 重算名下(对象, 现在);
  return { ok: true, 到期日: 新到期 };
}

/**
 * 夜扫里调（00:05 那一遍，三态开着才跑）：暂缓到期了、还没提醒过 → 给发起人和所有系统管理员发站内通知（飞书走通知通道），记操作日志，记「已提醒」。
 * 已撤销的不提醒。返回提醒了谁（没到期、已提醒过 = 空）
 */
export async function 驻场暂缓到期检查(org: 组织, 今天: string): Promise<string[]> {
  const 表 = await 读名表();
  const 存 = await 读驻场暂缓();
  const c = 存.当前;
  if (!c || c.撤销日 || c.到期已提醒 || 今天 < c.到期日) return [];
  const 收件 = [...new Set([c.发起人Id, ...系统管理员们(org)])].filter((id) => org.成员.has(id));
  const 句 = `${名字(表, c.userId)} 的驻场暂缓（${c.起日} 起）已到期，${c.到期日} 起名下客户恢复计时，接着暂缓前的天数走。要继续暂缓，请系统管理员在「设置」里再点一次「续 30 天」`;
  await notify(收件, { kind: "三态", title: "驻场暂缓到期，已恢复计时", body: 句, link: "/settings", key: `tri-onsite-expire:${c.userId}:${c.起日}:${c.到期日}` });
  await recordAudit({ user: 系统, action: "update", entity: "User", entityId: c.userId, summary: `驻场暂缓：到期自动恢复计时（${名字(表, c.userId)}，${c.起日} ～ ${c.到期日}）`, detail: { 驻场暂缓: "到期", 起日: c.起日, 到期日: c.到期日, 提醒: 收件 } });
  await 查完再写(async (tx) => {
    const 行 = await tx.setting.findUnique({ where: { key: 驻场暂缓键 }, select: { value: true } });
    let 旧: unknown = null;
    try { 旧 = 行 ? JSON.parse(行.value) : null; } catch { 旧 = null; }
    const 现 = 规整存档(旧);
    if (!现.当前 || 现.当前.起日 !== c.起日 || 现.当前.到期日 !== c.到期日) return; // 中间被续了 / 换了
    const value = JSON.stringify({ ...现, 当前: { ...现.当前, 到期已提醒: true } });
    await tx.setting.upsert({ where: { key: 驻场暂缓键 }, update: { value }, create: { key: 驻场暂缓键, value } });
  });
  invalidateSettingsCache();
  return 收件;
}

/** 设置页要的一眼：今天在暂缓中 / 已到期没续 / 没有 */
export type 驻场暂缓概览 =
  | { 态: "无" }
  | { 态: "暂缓中" | "已到期"; userId: string; 起日: string; 到期日: string; 续了几次: number }
  | { 态: "已撤销"; userId: string; 起日: string; 撤销日: string };
export function 暂缓概览(存: 驻场暂缓存档, 今天: string): 驻场暂缓概览 {
  const c = 存.当前;
  if (!c) return { 态: "无" };
  if (现在暂缓中(存, 今天)) return { 态: "暂缓中", userId: c.userId, 起日: c.起日, 到期日: c.到期日, 续了几次: c.续了几次 };
  if (c.撤销日 && c.撤销日 <= 今天 && c.撤销日 < c.到期日) return { 态: "已撤销", userId: c.userId, 起日: c.起日, 撤销日: c.撤销日 };
  return { 态: "已到期", userId: c.userId, 起日: c.起日, 到期日: c.到期日, 续了几次: c.续了几次 };
}
