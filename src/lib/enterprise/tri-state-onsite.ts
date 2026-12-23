/**
 * 客户三态 · 驻场暂缓（E-671 / E-675 / E-1103）：给负责人暂停回收计时；可同时多位，同一个人同一时间仍只能一条。
 *
 * 口径：
 *   - 只有系统管理员（业务角色判，没设业务角色就没权限）能打 / 撤 / 续，不设申请入口；打、撤、续、到期都写操作日志
 *   - 暂缓中：他名下客户状态「驻场暂缓」，计时停住、不进沉睡待定 / 即将回收、不发回收提醒、夜扫不收（算三态 返回 不计时）
 *   - 撤销 / 到期后：接着原来的天数走，暂缓那整段天数不算（基准日顺延，同「推后天数」做法，见 tri-state.ts 驻场暂缓顺延天）
 *   - 撤销时说明是填错了（人或日期不对，T-0857）：这一段整个去掉，不进历史，名下客户的计时和从没设过一样；真的回岗才按上一条算
 *     补回来的天数可能让客户当晚就进公海：撤销前框里写位数（预览填错撤销），撤销成了当场通知这位负责人哪几位、哪晚（通知快进公海）
 *   - 暂缓期间有有效沟通：从那天起照常重新算第 0 天（不再扣暂缓天数）
 *   - 一次最多 14 天（E-680），开始日由系统管理员在设置页手填（不填不生效，不自动给任何人打）；开始日可以是过去的日子（补设：从那天起算暂缓，
 *     到期 = 开始 + 14 天，到期日已过的不让设；区间内已发的提醒不撤回，补设那一刻不补发、不集中弹）；到期前 2 天预告、到期自动恢复计时，
 *     都给所有系统管理员发提醒（站内 + 飞书走现有通知通道），写清恢复后放掉多少位客户；要续必须系统管理员再点「续 14 天」，每次续最多 14 天
 *
 * 存哪：Setting 一格（驻场暂缓键）：当前们 = 每人一条（负责人、开始日、到期日、发起人、撤销日、续了几次、到期提醒发了没），
 * 历史 = 已经结束的几段（撤销、到期后又换人 / 重新打的）。旧格式（单条「当前」）读时当成只有一人的当前们，写回时改成新格式。日子都是北京日；一段 = 起（含）～ 止（不含）。
 * 算三态读它（tri-state-db.ts 收三态客户）：暂缓中 → 驻场暂缓中；已结束的段 → 驻场暂缓段们
 */
import { 分段查 } from "../sql-chunk"; import { randomUUID } from "node:crypto";
import { getSetting, invalidateSettingsCache } from "@/lib/settings";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/audit";
import { beijingDay } from "@/lib/business-clock";
import { 查完再写 } from "@/lib/check-then-write";
import { 加天, 差天, 算三态, 项目挡着, type 驻场暂缓段 } from "./tri-state";
import { 读组织, type 组织 } from "./org";
import { 能改后台设置 } from "./permissions";
import { 找直属上级, 本人在职, 系统管理员们 } from "./tri-state-people";
import { 停用收件人, 能办交接的 } from "./tri-state-stopped";
import { 可连旧段, 作废旧段, 从旧段起, 预览连旧段, 数影响, type 旧段, type 连旧段预览, type 填错影响 } from "./tri-state-onsite-past";
import { 离职交接链接 } from "./offboard-notice-link";
import { notify } from "./notify";
import { 通知里的客户名 } from "./notice-mask";
import { 看全部 } from "@/lib/team-scope";
import { 系统 } from "@/lib/project/timeout";

export const 驻场暂缓键 = "entTriOnsiteHold";
/** 一次最多 14 天（E-680）；续一次也是 14 天 */
export const 驻场暂缓天数 = 14;
/** 到期前几天发预告 */
export const 预告提前天数 = 2;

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
  /** 到期前 2 天的预告发过没有 */
  预告已发?: boolean;
  /** 不受影响名单已经定下（起日是今天 / 以前就是开的那刻定；起日在以后的，到起日夜扫前定）；false = 还没定，按没有人不受影响算 */
  免已定?: boolean;
};
/** 作废 = 填错了连前一段一起去掉时记的（T-0971）：留着不删，不算顺延 */
export type 驻场历史段 = { userId: string; 起日: string; 止日: string; 不受影响ids?: string[]; 作废?: { 日: string; 人Id: string } };
export type 驻场暂缓存档 = { 当前们: 驻场暂缓当前[]; 历史: 驻场历史段[] };

const 空存档 = (): 驻场暂缓存档 => ({ 当前们: [], 历史: [] });
const 是日 = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);

/** 写回时明确保留的旧版本字段名（现无已知旧字段；以后发现线上存档里有要留的，在这里列出） */
const 旧当前字段们: readonly string[] = [];

/** 一条「当前」规整：缺字段 / 存坏了 = null */
function 规整当前(c: Partial<驻场暂缓当前> | null | undefined): 驻场暂缓当前 | null {
  if (!c || typeof c !== "object" || typeof c.userId !== "string" || !是日(c.起日) || !是日(c.到期日) || typeof c.发起人Id !== "string") return null;
  // 写回保留旧当前字段（T-0212 ③）：白名单——已知字段 + 明确列出的旧字段（旧当前字段们）；其余不认识的丢掉，不原样带回
  const 旧 = Object.fromEntries(旧当前字段们.filter((k) => k in c).map((k) => [k, (c as Record<string, unknown>)[k]]));
  return { ...旧, userId: c.userId, 起日: c.起日, 到期日: c.到期日, 发起人Id: c.发起人Id, 撤销日: 是日(c.撤销日) ? c.撤销日 : null, 续了几次: Number(c.续了几次) || 0, 到期已提醒: !!c.到期已提醒, 预告已发: !!c.预告已发, 免已定: c.免已定 !== false, 不受影响ids: Array.isArray(c.不受影响ids) ? c.不受影响ids.filter((x): x is string => typeof x === "string") : [] };
}

/** 读 Setting，存坏了 / 没存当没有（不抛）。新格式 当前们 = 数组；旧格式 当前 = 单条，当成只有一人。同一个人出现两条只留后一条 */
export function 规整存档(v: unknown): 驻场暂缓存档 {
  if (!v || typeof v !== "object") return 空存档();
  const o = v as { 当前们?: unknown; 当前?: Partial<驻场暂缓当前> | null; 历史?: unknown };
  const 原: unknown[] = Array.isArray(o.当前们) ? o.当前们 : o.当前 ? [o.当前] : [];
  const 按人 = new Map<string, 驻场暂缓当前>();
  for (const x of 原) {
    const c = 规整当前(x as Partial<驻场暂缓当前>);
    if (c) 按人.set(c.userId, c);
  }
  const 历史 = Array.isArray(o.历史)
    ? o.历史.filter((x): x is 驻场历史段 => !!x && typeof x.userId === "string" && 是日(x.起日) && 是日(x.止日))
    : [];
  return { 当前们: [...按人.values()], 历史 };
}

export async function 读驻场暂缓(): Promise<驻场暂缓存档> {
  return 规整存档(await getSetting<unknown>(驻场暂缓键));
}

/** 这一条实际结束的日子：撤销日和到期日取早的 */
const 止日of = (c: 驻场暂缓当前) => (c.撤销日 && c.撤销日 < c.到期日 ? c.撤销日 : c.到期日);

/** 今天还在暂缓里的那些条（没撤、起日已到、没到期），每人最多一条 */
export function 现在暂缓中们(存: 驻场暂缓存档, 今天: string): 驻场暂缓当前[] {
  return 存.当前们.filter((c) => 今天 >= c.起日 && 今天 < 止日of(c));
}
/** 这位负责人今天在暂缓里的那一条；没有 null */
export function 某人现在暂缓中(存: 驻场暂缓存档, 今天: string, userId: string | null | undefined): 驻场暂缓当前 | null {
  return userId ? 现在暂缓中们(存, 今天).find((c) => c.userId === userId) ?? null : null;
}

/** 某位负责人已经结束 / 排好结束日的暂缓段们（算三态 加到基准日）；还在暂缓的那段也带上，止日是到期日，提前撤销再改短 */
export function 某人的暂缓段们(存: 驻场暂缓存档, userId: string, customerId?: string, 今天?: string): 驻场暂缓段[] {
  const 受 = (免: string[] | undefined) => !customerId || !(免 ?? []).includes(customerId);
  const 段: 驻场暂缓段[] = 存.历史.filter((x) => x.userId === userId && !x.作废 && 受(x.不受影响ids)).map((x) => ({ 起: x.起日, 止: x.止日 }));
  // 起日在以后的（排好还没开始）不算：现在还在正常计时
  const 当 = 存.当前们.find((c) => c.userId === userId);
  if (当 && 受(当.不受影响ids) && (!今天 || 当.起日 <= 今天)) 段.push({ 起: 当.起日, 止: 止日of(当) });
  return 段;
}

/**
 * 这位客户自己的冻结段们（转让不丢冻结天数）：每一任负责人名下期间，只取那一任在这段期间内的暂缓段，再合并去重叠。
 * 冻结中把客户转出（不归零）：原负责人冻结到转出日为止的天数跟着客户走；转给有冻结历史的人：只算客户在他名下期间的段，转入前的不白拿。
 * 换人日志（正序）给了 from / to 才能切；没有日志 = 没换过人，整段照旧按现任算。归零的转让不受影响（顺延只数归零日之后）
 */
export type 换人切点 = { at: Date; fromOwnerId?: string | null };
export function 客户的暂缓段们(存: 驻场暂缓存档, 现任Id: string, customerId: string, 今天: string, 换人们: readonly 换人切点[]): 驻场暂缓段[] {
  const 切 = (userId: string, 起: string | null, 止: string | null): 驻场暂缓段[] =>
    某人的暂缓段们(存, userId, customerId, 今天)
      .map((x) => ({ 起: 起 && 起 > x.起 ? 起 : x.起, 止: 止 && 止 < x.止 ? 止 : x.止 }))
      .filter((x) => x.起 < x.止);
  let 段: 驻场暂缓段[] = [];
  let 起: string | null = null;
  for (const r of 换人们) {
    const 日 = beijingDay(r.at);
    if (r.fromOwnerId) 段 = 段.concat(切(r.fromOwnerId, 起, 日));
    起 = 日;
  }
  段 = 段.concat(切(现任Id, 起, null));
  段.sort((a, b) => (a.起 < b.起 ? -1 : a.起 > b.起 ? 1 : 0));
  const 并: 驻场暂缓段[] = [];
  for (const x of 段) {
    const 末 = 并[并.length - 1];
    if (末 && x.起 <= 末.止) 末.止 = x.止 > 末.止 ? x.止 : 末.止;
    else 并.push({ ...x });
  }
  return 并;
}

/** 这位客户今天算不算在暂缓里：负责人在暂缓中、且开始暂缓时它没到期（不在不受影响名单里） */
export function 客户在暂缓(存: 驻场暂缓存档, 今天: string, ownerId: string | null | undefined, customerId: string): boolean {
  const 在 = 某人现在暂缓中(存, 今天, ownerId);
  return !!在 && !(在.免已定 === false ? [] : 在.不受影响ids ?? []).includes(customerId);
}

/** 提示 = 办成了、但有件事要点的人自己补（撤销「填错了」没能通知到负责人） */
export type 暂缓结果 = { ok: true; 到期日: string; 提示?: string } | { ok: false; error: string };

type 谁 = { id: string; name?: string | null; role?: string | null };

export const 驻场暂缓没权限 = "只有系统管理员能设置驻场暂缓";

/** 事务里读存档、改、写回；闸门（只限一位、权限）都在里面判，两个窗口同时点也只成一个 */
async function 改存档(me: 谁, org: 组织, 改: (存: 驻场暂缓存档) => 驻场暂缓存档 | string): Promise<{ ok: true; 存: 驻场暂缓存档 } | { ok: false; error: string }> {
  if (!能改后台设置(me, org)) return { ok: false, error: 驻场暂缓没权限 };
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

/** 把这位的当前那一条收进历史（它已经结束：撤销了或到期了），当前们里去掉；没有就原样 */
function 收进历史(存: 驻场暂缓存档, userId: string): 驻场暂缓存档 {
  const c = 存.当前们.find((x) => x.userId === userId);
  if (!c) return 存;
  return { 当前们: 存.当前们.filter((x) => x.userId !== userId), 历史: [...存.历史, { userId: c.userId, 起日: c.起日, 止日: 止日of(c), 不受影响ids: c.不受影响ids ?? [] }] };
}

type 名表 = Map<string, string>;
const 读名表 = async (): Promise<名表> => new Map((await prisma.user.findMany({ select: { id: true, name: true } })).map((u) => [u.id, u.name]));
const 名字 = (表: 名表, id: string) => 表.get(id) ?? "（未知成员）";

/** 他名下不在公海的客户；给了 c = 整段去掉时用，连这一段开始以后从他名下转走的一起算（没归零的还带着这段天数） */
export async function 名下们(userId: string, c?: 驻场暂缓当前, 条件: { poolInvalidAt?: null } = {}): Promise<string[]> {
  const 底 = { pool: { is: null }, ...条件 };
  const 自己的 = await prisma.customer.findMany({ where: { salesOwnerId: userId, ...底 }, select: { id: true } });
  if (!c) return 自己的.map((x) => x.id);
  const 们 = await prisma.customerOwnerLog.findMany({ where: { fromOwnerId: c.userId, at: { gte: new Date(`${c.起日}T00:00:00+08:00`) } }, select: { customerId: true }, distinct: ["customerId"] });
  const 转走 = await 分段查(们.map((x) => x.customerId), (段) => prisma.customer.findMany({ where: { id: { in: 段 }, ...底 }, select: { id: true } }));
  return [...new Set([...自己的, ...转走].map((x) => x.id))];
}

/** 重算这位名下客户的钟（撤销后马上让列表标签回到真实状态，不等夜扫）；不自动进公海、不发提醒；出错吞掉 */
async function 重算名下(userId: string, 现在: Date, 段?: 驻场暂缓当前) {
  try {
    const ids = await 名下们(userId, 段);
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
    return ids.filter((id) => { const c = 们.get(id); // 暂缓本身不算进去：要的是「冻结前这一刻」的状态
    const r = c && 算三态({ ...c.事实, 驻场暂缓中: false, 驻场暂缓段们: (c.事实.驻场暂缓段们 ?? []).filter((s) => s.起 < 今天) }, 规则.三态, 今天); return !!r && r.计时 && r.状态 === "该进公海"; });
  } catch (e) {
    console.error("驻场暂缓：查已到期客户失败", e);
    return [];
  }
}

/** 这位排着的、在暂缓的、没结束的那一条（没撤、没到期）：同一个人同一时间只能一条；别的人不受影响 */
const 占用中 = (存: 驻场暂缓存档, 今天: string, userId: string): 驻场暂缓当前 | null => 存.当前们.find((c) => c.userId === userId && !c.撤销日 && 今天 < c.到期日) ?? null;

/** 这位最近一段已经结束的（已到期、或选了「已回岗」撤掉的）：填错了还能整段去掉（T-0892）。当天设当天撤的没有天数，不算 */
const 结束了的 = (存: 驻场暂缓存档, 今天: string, userId: string): 驻场暂缓当前 | null => 存.当前们.find((c) => c.userId === userId && 止日of(c) <= 今天 && c.起日 < 止日of(c)) ?? null;

/** 补设时「那一刻」：起日已过的，按起日中午算「开始那刻已经到期」的客户 */
const 起日中午 = (起日: string) => new Date(`${起日}T12:00:00+08:00`);

/**
 * 打：给 userId 排一段暂缓，起日手填，共 14 天；可以同时给多位，同一个人已有排着 / 在暂缓中的 = 拒（后到的拒，先写的算数，不覆盖）。
 * 起日可以是过去（补设）：从那天起算暂缓，到期 = 起日 + 14 天；到期日已过（<= 今天）的不让设。
 * 补设不补发任何提醒：这里不发通知；到期前 2 天预告若补设时已进窗口，视为已发（不集中弹）
 */
export async function 开驻场暂缓(me: 谁, userId: string, 起日: string, 现在: Date = new Date()): Promise<暂缓结果> {
  const org = await 读组织();
  const 表 = await 读名表();
  if (!能改后台设置(me, org)) return { ok: false, error: 驻场暂缓没权限 };
  if (!org.成员.has(userId)) return { ok: false, error: "这位成员不在职，不能设置驻场暂缓" };
  const 今天 = beijingDay(现在);
  if (!是日(起日)) return { ok: false, error: "请填驻场暂缓的开始日期；不填不生效" };
  const 到期日 = 加天(起日, 驻场暂缓天数);
  if (到期日 <= 今天) return { ok: false, error: `开始日期太早：${起日} 起 ${驻场暂缓天数} 天，${到期日} 就已到期（今天 ${今天}），不用补设` };
  // 起日是今天 / 以前：马上把「开始那刻已经到期的客户」定下来（补设按起日中午算）；起日在以后的，起日当晚夜扫前再定（驻场暂缓开始检查）
  const 免 = 起日 <= 今天 ? await 已到期的客户(userId, 起日 < 今天 ? 起日中午(起日) : 现在) : [];
  const 补设 = 起日 < 今天;
  const r = await 改存档(me, org, (存) => {
    const 在 = 占用中(存, 今天, userId);
    if (在) return `${名字(表, userId)} 已经有一条驻场暂缓（${在.起日} ～ ${在.到期日}），同一个人同一时间只能一条；先撤销再设置`;
    const 底 = 收进历史(存, userId);
    return { 当前们: [...底.当前们, { userId, 起日, 到期日, 发起人Id: me.id, 撤销日: null, 续了几次: 0, 到期已提醒: false, 预告已发: 补设 && 差天(今天, 到期日) <= 预告提前天数, 免已定: 起日 <= 今天, 不受影响ids: 免 }], 历史: 底.历史 };
  });
  if (!r.ok) return r;
  await recordAudit({ user: { id: me.id, name: me.name ?? "" }, action: "update", entity: "User", entityId: userId, summary: `驻场暂缓：给 ${名字(表, userId)} ${补设 ? "补设" : "设置"}，${起日} 起 ${驻场暂缓天数} 天（${到期日} 到期自动恢复计时）`, detail: { 驻场暂缓: 补设 ? "补设" : "开启", 起日, 到期日 } });
  // 补设：名下客户的钟按扣掉暂缓区间重算（写钟、不发提醒、不收公海）
  if (补设) await 重算名下(userId, 现在);
  return { ok: true, 到期日 };
}

/**
 * 撤：回岗，今天起恢复计时（接着原来的天数走）。这位没有在暂缓中的 = 拒。
 * 填错的起日（T-0857）：给了 = 不是回岗，是当初填错了，整段去掉、当没设过；值是页面上那一段的开始日，对不上（刚被别人换掉）= 拒
 * 没问过原因：页面没弹「已回岗 / 填错了」直接来撤的（当天开始的、还没开始的）。这一段其实已经过了开始日（页面隔夜没刷新）= 拒，不替他按回岗算
 * 旧（T-0971）：只跟「填错了」一起给，历史里紧挨着的前一段也作废；和现在对不上 = 拒，两段都不动
 * 已结束（T-0892）：页面上那一段是已到期 / 已选过「已回岗」的，只能当填错去掉。页面和现在对不上（在暂缓时被别人先撤了、到期了）= 拒，先到的为准
 */
export async function 撤驻场暂缓(me: 谁, userId: string, 现在: Date = new Date(), 填错的起日?: string, 没问过原因 = false, 已结束 = false, 旧?: 旧段): Promise<暂缓结果> {
  const org = await 读组织();
  const 表 = await 读名表();
  const 今天 = beijingDay(现在);
  let 撤的: 驻场暂缓当前 | null = null, 原历史: 驻场历史段[] = [];
  const r = await 改存档(me, org, (存) => {
    const 在 = 已结束 ? 结束了的(存, 今天, userId) : 占用中(存, 今天, userId);
    if (!在) return 已结束 ? 段换了 : "这位现在没有在驻场暂缓";
    if (已结束 && 填错的起日 === undefined) return "这一段暂缓已经结束了，只能选「填错了」";
    if (填错的起日 !== undefined && 填错的起日 !== 在.起日) return 段换了;
    if (没问过原因 && 在.起日 < 今天) return "这一段暂缓已经开始了，请刷新页面，选「已回岗」还是「填错了」再撤销";
    const 底 = 旧 ? (填错的起日 === undefined || 今天 < 在.起日 ? null : 作废旧段(存, userId, 旧, 今天, me.id)) : 存;
    if (!底) return 段换了;
    撤的 = 在; 原历史 = 存.历史;
    // 还没开始的（起日在以后）：取消，不进历史、不影响任何人
    // 填错了的：同样整条去掉，已过去的天数也不算冻结
    if (今天 < 在.起日 || 填错的起日 !== undefined) return { ...底, 当前们: 存.当前们.filter((c) => c.userId !== userId) };
    return { ...存, 当前们: 存.当前们.map((c) => (c.userId === userId ? { ...在, 撤销日: 今天 } : c)) };
  });
  if (!r.ok) return r;
  const c = 撤的 as 驻场暂缓当前 | null;
  if (今天 < c!.起日) {
    await recordAudit({ user: { id: me.id, name: me.name ?? "" }, action: "update", entity: "User", entityId: c!.userId, summary: `驻场暂缓：取消 ${名字(表, c!.userId)} 排在 ${c!.起日} 的暂缓（还没开始）`, detail: { 驻场暂缓: "取消", 起日: c!.起日 } });
    return { ok: true, 到期日: c!.到期日 };
  }
  await recordAudit({ user: { id: me.id, name: me.name ?? "" }, action: "update", entity: "User", entityId: c!.userId, summary: 填错的起日 !== undefined
    ? `驻场暂缓：撤销 ${名字(表, c!.userId)} 的暂缓（填错了，${c!.起日} 起${已结束 ? `、原到 ${止日of(c!)} 结束` : ""}的这一段${旧 ? `，连同前一段 ${旧.起日} 起、原到 ${旧.止日} 结束的，都` : ""}当没设过，计时照常算）`
    : `驻场暂缓：撤销 ${名字(表, c!.userId)} 的暂缓，${今天} 起恢复计时（暂缓 ${c!.起日} ～ ${今天} 的天数不算）`, detail: { 驻场暂缓: 填错的起日 !== undefined ? "填错撤销" : "撤销", 起日: c!.起日, 撤销日: 今天, ...(填错的起日 !== undefined ? { 原止日: 止日of(c!) } : {}), ...(旧 ? { 前一段作废: `${旧.起日} ～ ${旧.止日}` } : {}) } });
  await 重算名下(c!.userId, 现在, 填错的起日 !== undefined ? 从旧段起(c!, 旧) : undefined);
  // 只有真的撤成的那一次走到这（重复点、两人同时撤，后到的上面就被拒了）
  const 没到 = 填错的起日 === undefined ? [] : await 通知快进公海(从旧段起(c!, 旧), await 填错影响of(r.存, c!, org, 现在, 旧 && { 旧, 原历史 }), org, 表);
  if (没到.length) return { ok: true, 到期日: c!.到期日, 提示: `暂缓已撤销；没能通知到${没到.join("、")}，请当面说一声` };
  return { ok: true, 到期日: c!.到期日 };
}

const 段换了 = "这一段暂缓刚被改过，请刷新后再看";

/** 快进公海的一位：哪天凌晨（00:05 那遍夜扫）进 */
type 快进客户 = { id: string; 名: string; 进日: string; 线: string | null; 主: string };

/**
 * 选「填错了」、去掉 c 这一段之后，他名下快进公海的客户（T-0857）：下一遍夜扫时已在即将回收 / 该进公海的，各在哪天凌晨进，早的在前。
 * 存 = 已经去掉这一段的存档。和夜扫、每日提醒同一套算：今天的提醒还没发的，先当今天发了再往后推。被同事项目挡住的、交接中的、等审批放回的夜扫不收，不算。
 * 连 = 前一段也一起去掉了（T-0971）：和两段都还在时比，原历史 = 作废之前的
 * 去掉这一段没让任何一位提前（和按回岗算一样）= 空；三态没开 = "没开"；算不出来 = null
 */
export async function 填错影响of(存: 驻场暂缓存档, c: 驻场暂缓当前, org: 组织, 现在: Date, 连?: { 旧: 旧段; 原历史: 驻场历史段[] }): Promise<快进客户[] | "没开" | null> {
  try {
    const db = await import("./tri-state-db");
    const 规则 = await (await import("@/lib/project/org-rules-store")).生效组织规则();
    if (!(await db.三态开着(规则))) return "没开";
    const { 三态提醒水位键 } = await import("./tri-state-notice");
    const 今天 = beijingDay(现在);
    const 扫过 = await getSetting<string>(db.三态扫过键);
    // 下一遍夜扫是哪天的：今天那遍已经跑过 = 明天凌晨
    const 扫日 = typeof 扫过 === "string" && 扫过.slice(0, 10) === 今天 ? 加天(今天, 1) : 今天;
    const 今天提醒过 = (await getSetting<string>(三态提醒水位键)) === 今天;
    return await 看全部(async () => {
      const 名下 = await 名下们(c.userId, 从旧段起(c, 连?.旧), { poolInvalidAt: null });
      if (!名下.length) return [];
      const 不收 = new Set([...(await db.交接挡住的(prisma, 名下)), ...(await (await import("./release-cap")).待审批的客户ids(prisma))]);
      const ids = 名下.filter((id) => !不收.has(id));
      /** 每位哪天进公海；下一遍夜扫时还没到即将回收的、不收的不在里面 */
      const 进日们 = async (按: 驻场暂缓存档) => {
        const 出 = new Map<string, 快进客户>();
        for (const [id, x] of await db.收三态客户(prisma, ids, 规则, org, 现在, { 暂缓存: 按 })) {
          // r.被挡 到该进公海那天才为真；还在即将回收的，有同事在推的项目到那天也收不走，这里就排掉
          if (项目挡着(x.事实.项目们)) continue;
          let 事实 = x.事实;
          if (扫日 > 今天 && !今天提醒过) {
            const 今 = 算三态(事实, 规则.三态, 今天);
            if (今.计时 && 今.提醒?.事由 === "待回收提醒") 事实 = { ...事实, 本轮待回收提醒次数: 今.提醒.第几次 ?? 1, 本轮最近待回收提醒日: 今天 };
          }
          const r = 算三态(事实, 规则.三态, 扫日);
          if (!r.计时 || (r.状态 !== "待回收" && r.状态 !== "该进公海")) continue;
          出.set(id, { id, 名: 通知里的客户名(x), 线: x.bizLine, 主: x.salesOwnerId, 进日: r.状态 === "该进公海" || !r.最早进公海日 || r.最早进公海日 < 扫日 ? 扫日 : r.最早进公海日 });
        }
        return 出;
      };
      const 填错 = await 进日们(存);
      const 回岗 = await 进日们({ 历史: 连?.原历史 ?? 存.历史, 当前们: [...存.当前们, { ...c, 撤销日: c.撤销日 ?? 今天 }] });
      // 有一位因此提前才算有影响；有影响就把快进公海的列全，和夜扫真收的对得上
      // 转走的只列真提前了的：没提前的和现在的负责人无关
      const 提前 = (x: 快进客户) => { const 原 = 回岗.get(x.id); return !原 || x.进日 < 原.进日; };
      const 自己的 = [...填错.values()].filter((x) => x.主 === c.userId);
      return [...(自己的.some(提前) ? 自己的 : []), ...[...填错.values()].filter((x) => x.主 !== c.userId && 提前(x))].sort((a, b) => (a.进日 < b.进日 ? -1 : a.进日 > b.进日 ? 1 : 0));
    });
  } catch (e) {
    console.error("驻场暂缓：算填错撤销的影响失败", e);
    return null;
  }
}

/** 撤销框里「填错了」那行的位数：只看不写。影响 null = 三态没开 / 没算出来；有前一段能一起去掉的带 连旧段（没算出来 = null） */
export async function 预览填错撤销(me: 谁, userId: string, 起日: string, 现在: Date = new Date(), 已结束 = false): Promise<{ ok: true; 影响: 填错影响 | null; 连旧段?: 连旧段预览 | null } | { ok: false; error: string }> {
  const org = await 读组织();
  if (!能改后台设置(me, org)) return { ok: false, error: 驻场暂缓没权限 };
  const 存 = await 读驻场暂缓();
  const 在 = (已结束 ? 结束了的 : 占用中)(存, beijingDay(现在), userId);
  if (!在) return { ok: false, error: 已结束 ? 段换了 : "这位现在没有在驻场暂缓" };
  if (在.起日 !== 起日) return { ok: false, error: 段换了 };
  const 影响 = 数影响(await 填错影响of({ ...存, 当前们: 存.当前们.filter((c) => c.userId !== userId) }, 在, org, 现在));
  const 旧 = 可连旧段(存, userId);
  return { ok: true, 影响, ...(旧 ? { 连旧段: await 预览连旧段(存, 在, 旧, org, 现在) } : {}) };
}

/** 通知里最多列几家客户名（同「已回公海」那条） */
const 快进列几家 = 30;

/** notify 正文截到 2000 字：客户名放不下的并进「另有 N 位」，那行和末句不能被截掉 */
const 快进正文字数 = 2000;

/** 按哪天凌晨分行列客户名：最多 快进列几家 位、合起来不超过 字数；早的在前 */
function 快进行们(们: 快进客户[], 字数: number): string[] {
  const 按日 = new Map<string, string>();
  let 列了 = 0, 字 = 0;
  for (const x of 们.slice(0, 快进列几家)) {
    const 头 = 按日.has(x.进日) ? "" : `${x.进日} 凌晨（${们.filter((y) => y.进日 === x.进日).length} 位）：`;
    const 段 = `${头}「${x.名}」`;
    if (字 + 段.length + 1 > 字数) break;
    按日.set(x.进日, (按日.get(x.进日) ?? "") + 段);
    字 += 段.length + 1;
    列了++;
  }
  return [...按日.values(), ...(列了 < 们.length ? [`……另有 ${们.length - 列了} 位，到客户列表里看`] : [])];
}

/**
 * 撤销「填错了」当场告诉负责人：哪几位快进公海、哪天凌晨。没有就不发。
 * 负责人已停用：发他停用前的直属上级（打得开客户、能办离职交接才发），没有就发系统管理员（T-0898）；正文请他办离职交接。
 * 暂缓期间转走的客户发现在的负责人（停用的同上），各人只看到自己的。
 * 返回没通知到的人（位数没算出来、没记上），要请点的人当面说；空 = 都到了。
 * 去重键每次撤销都不同：同一天重设再撤也要发；同一次撤销只会走到这一遍（重复点的在 改存档 里就被拒了）
 */
async function 通知快进公海(c: 驻场暂缓当前, 们: 快进客户[] | "没开" | null, org: 组织, 表: 名表): Promise<string[]> {
  if (!们) return [本人在职(org, c.userId) ? "这位负责人" : "接手处理的人"];
  if (们 === "没开") return [];
  const 没到 = new Set<string>();
  for (const 主 of new Set(们.map((x) => x.主))) for (const u of await 通知一组(c, 主, 们.filter((x) => x.主 === 主), org, 名字(表, 主), 名字(表, c.userId))) 没到.add(u === c.userId ? "这位负责人" : 名字(表, u));
  return [...没到];
}

/** 现在的负责人是「主」的那几位发出去；返回没记上的收件人 */
async function 通知一组(c: 驻场暂缓当前, 主: string, 们: 快进客户[], org: 组织, 主名: string, 原名: string): Promise<string[]> {
  const 在职 = 本人在职(org, 主);
  const 按人 = new Map<string, 快进客户[]>();
  const 收 = 在职 ? null : await 停用收件人(org, 们.map((x) => ({ id: x.id, 人们: 找直属上级(org, x.线, 主) })));
  const 能办 = 收 ? await 能办交接的(主, [...收.values()].flat()) : null;
  const 发给 = (x: 快进客户): string[] => {
    if (!收) return [主];
    const 办 = (收.get(x.id) ?? []).filter((u) => 能办?.has(u));
    return 办.length ? 办 : 系统管理员们(org);
  };
  for (const x of 们) for (const u of 发给(x)) 按人.set(u, [...(按人.get(u) ?? []), x]);
  const key = `tri-onsite-wrong:${c.userId}:${主}:${c.起日}:${randomUUID()}`;
  const 没到: string[] = [];
  for (const [u, 条们] of 按人) {
    const 谁的 = 主 === c.userId ? (在职 ? "你" : `停用账号「${主名}」`) : `「${原名}」`;
    const 补 = 主 === c.userId ? "这几天补算回来" : `${在职 ? "你" : `停用账号「${主名}」`}接手的客户带着的这几天补算回来`;
    const 头 = `${谁的}从 ${c.起日} 起的驻场暂缓是填错的，已撤销，${补}。${在职 ? "要留的客户请赶在前面记一条有效沟通" : "要留的客户请尽快到离职交接处理，交给接手人"}：`;
    const 尾 = "系统管理员今天重新设了驻场暂缓的，以新设的为准";
    const 记了 = await notify([u], {
      kind: "三态",
      title: `驻场暂缓撤销，${在职 ? "" : "停用账号名下 "}${条们.length} 位客户快进公海，最早 ${条们[0].进日} 凌晨`,
      // 留 40 字给「另有 N 位」那行和换行
      body: [头, ...快进行们(条们, 快进正文字数 - 头.length - 尾.length - 40), 尾].join("\n"),
      link: 在职 ? "/customers" : 离职交接链接(主),
      key,
    });
    if (!记了) 没到.push(u);
  }
  return 没到;
}

/**
 * 续 14 天（按人）：还在暂缓中 = 到期日往后 14 天；已经到期（自动恢复了计时）= 从今天起重新暂缓 14 天（中间恢复计时的几天照常算）。
 * 已经撤销的不能续，要重新设置
 */
export async function 续驻场暂缓(me: 谁, userId: string, 现在: Date = new Date()): Promise<暂缓结果> {
  const org = await 读组织();
  const 表 = await 读名表();
  const 今天 = beijingDay(现在);
  let 新到期 = "";
  // 到期后再续 = 重新停表，那一刻已经到期的客户同样不受影响；只在已经到期的分支里查（冻结期内续用不到）
  const 旧 = (await 读驻场暂缓()).当前们.find((c) => c.userId === userId);
  const 免2 = 旧 && 今天 >= 旧.到期日 ? await 已到期的客户(旧.userId, 现在) : [];
  const r = await 改存档(me, org, (存) => {
    const c = 存.当前们.find((x) => x.userId === userId);
    if (!c || (c.撤销日 && c.撤销日 <= 今天)) return "这位现在没有可续的驻场暂缓；已撤销的请重新设置";
    if (今天 < c.起日) return "这一段还没开始，不用续；要改请先取消再设置";
    if (今天 < c.到期日) {
      // 封顶：冻结最多 14 天、每次续最多 14 天 → 任何时刻剩余冻结不超过 14 天（两个窗口连点也叠不过今天 + 14）
      const 顶 = 加天(今天, 驻场暂缓天数);
      新到期 = (加天(c.到期日, 驻场暂缓天数) < 顶 ? 加天(c.到期日, 驻场暂缓天数) : 顶);
      if (新到期 <= c.到期日) return `剩余暂缓已满 ${驻场暂缓天数} 天（到 ${c.到期日}），暂不用续；临近到期再续`;
      return { ...存, 当前们: 存.当前们.map((x) => (x.userId === userId ? { ...c, 到期日: 新到期, 续了几次: c.续了几次 + 1, 到期已提醒: false, 预告已发: false } : x)) };
    }
    新到期 = 加天(今天, 驻场暂缓天数);
    const 收 = 收进历史(存, userId);
    return { 当前们: [...收.当前们, { userId, 起日: 今天, 到期日: 新到期, 发起人Id: me.id, 撤销日: null, 续了几次: c.续了几次 + 1, 到期已提醒: false, 预告已发: false, 免已定: true, 不受影响ids: 免2 }], 历史: 收.历史 };
  });
  if (!r.ok) return r;
  await recordAudit({ user: { id: me.id, name: me.name ?? "" }, action: "update", entity: "User", entityId: userId, summary: `驻场暂缓：续 ${驻场暂缓天数} 天（${名字(表, userId)}），新到期日 ${新到期}`, detail: { 驻场暂缓: "续期", 到期日: 新到期 } });
  // 到期后再续 = 从今天重新停表，名下客户钟要按暂缓中重算
  await 重算名下(userId, 现在);
  return { ok: true, 到期日: 新到期 };
}

/** 改存档里这位当前那一条的某个标记（只在还是同一条时改：中间被续了 / 换了就不动） */
async function 标记当前(c: 驻场暂缓当前, 改: Partial<驻场暂缓当前>) {
  await 查完再写(async (tx) => {
    const 行 = await tx.setting.findUnique({ where: { key: 驻场暂缓键 }, select: { value: true } });
    let 旧: unknown = null;
    try { 旧 = 行 ? JSON.parse(行.value) : null; } catch { 旧 = null; }
    const 现 = 规整存档(旧);
    const 在 = 现.当前们.find((x) => x.userId === c.userId);
    if (!在 || 在.起日 !== c.起日 || 在.到期日 !== c.到期日) return;
    const value = JSON.stringify({ ...现, 当前们: 现.当前们.map((x) => (x.userId === c.userId ? { ...x, ...改 } : x)) });
    await tx.setting.upsert({ where: { key: 驻场暂缓键 }, update: { value }, create: { key: 驻场暂缓键, value } });
  });
  invalidateSettingsCache();
}

/**
 * 夜扫里先调（按客户扫之前）：起日在以后、今天到了的那些段，把「这一刻已经该进公海的客户」定下来（不受影响名单），
 * 当晚的扫再按冻结算。起日当天 / 补设时开的已经在开的时候定过，不再动
 */
export async function 驻场暂缓开始检查(今天: string, 现在: Date): Promise<void> {
  for (const c of (await 读驻场暂缓()).当前们) {
    if (c.撤销日 || c.免已定 !== false || 今天 < c.起日 || 今天 >= c.到期日) continue;
    const 免 = await 已到期的客户(c.userId, 现在);
    await 标记当前(c, { 免已定: true, 不受影响ids: 免 });
  }
}

export type 恢复影响 = { 总数: number; 最早日: string | null; 最早数: number; 窗内数: number; 窗止: string };

/**
 * 恢复计时后会放掉多少位客户（E-680）：按「到期日这天恢复计时」算他名下在计时的客户——总数；
 * 最早一批进公海的日子和人数；到期日起 14 天内会进公海的人数。在推项目、被挡的不收，不算；三态没开 = null。
 * 估算：待回收 3 次提醒还没发的，按今天排的提醒日往后排（同算三态），不是承诺日期
 */
export async function 恢复影响of(c: 驻场暂缓当前, org: 组织): Promise<恢复影响 | null> {
  try {
    const db = await import("./tri-state-db");
    const 规则 = await (await import("@/lib/project/org-rules-store")).生效组织规则();
    if (!(await db.三态开着(规则))) return null;
    const ids = (await prisma.customer.findMany({ where: { salesOwnerId: c.userId, pool: { is: null }, poolInvalidAt: null }, select: { id: true } })).map((x) => x.id);
    const 窗止 = 加天(c.到期日, 驻场暂缓天数);
    if (!ids.length) return { 总数: 0, 最早日: null, 最早数: 0, 窗内数: 0, 窗止 };
    const 们 = await db.收三态客户(prisma, ids, 规则, org, new Date(`${c.到期日}T12:00:00+08:00`));
    const 日们: string[] = [];
    let 总数 = 0;
    for (const id of ids) {
      const x = 们.get(id);
      const r = x && 算三态(x.事实, 规则.三态, c.到期日);
      if (!r || !r.计时) continue;
      总数++;
      if (r.订单在推 || r.被挡) continue;
      const 进日 = r.状态 === "该进公海" ? c.到期日 : r.最早进公海日 && r.最早进公海日 > r.节点.进公海 ? r.最早进公海日 : r.节点.进公海;
      if (进日 <= 窗止) 日们.push(进日);
    }
    日们.sort();
    const 最早日 = 日们[0] ?? null;
    return { 总数, 最早日, 最早数: 最早日 ? 日们.filter((d) => d === 最早日).length : 0, 窗内数: 日们.length, 窗止 };
  } catch (e) {
    console.error("驻场暂缓：算恢复影响失败", e);
    return null;
  }
}

/** 提醒里那一段「恢复计时后会放掉多少位客户」 */
export function 影响话(x: 恢复影响 | null): string {
  if (!x) return "（恢复后的影响这次没算出来，请在客户列表里看）";
  const 头 = `恢复计时后：他名下在计时的客户共 ${x.总数} 位`;
  if (!x.最早日) return `${头}；到 ${x.窗止} 的 ${驻场暂缓天数} 天内没有客户会进公海。`;
  return `${头}；若期间没有有效沟通，最早一批 ${x.最早日} 进公海，最多 ${x.最早数} 位；到 ${x.窗止} 的 ${驻场暂缓天数} 天内最多 ${x.窗内数} 位会进公海（按提醒发出前的名单估算，不是定数）。`;
}

/**
 * 夜扫里调（00:05 那一遍，三态开着才跑）：
 *   - 到期前 2 天：发一次预告；到期当天：发恢复计时提醒（都给发起人和所有系统管理员，站内 + 飞书走通知通道，写清恢复后放掉多少位客户），记操作日志（到期）
 *   - 已撤销的不提醒；预告、到期各只发一次。返回这次提醒了谁
 */
export async function 驻场暂缓到期检查(org: 组织, 今天: string): Promise<string[]> {
  const 表 = await 读名表();
  const 全 = new Set<string>();
  for (const c of (await 读驻场暂缓()).当前们) for (const id of await 单条到期检查(org, 今天, c, 表)) 全.add(id);
  return [...全];
}

async function 单条到期检查(org: 组织, 今天: string, c: 驻场暂缓当前, 表: 名表): Promise<string[]> {
  if (c.撤销日 || 今天 < c.起日) return [];
  const 收件 = [...new Set([c.发起人Id, ...系统管理员们(org)])].filter((id) => org.成员.has(id));
  const 名 = 名字(表, c.userId);
  if (今天 < c.到期日) {
    if (c.预告已发 || 差天(今天, c.到期日) > 预告提前天数) return [];
    const 影响 = 影响话(await 恢复影响of(c, org));
    await notify(收件, { kind: "三态", title: `驻场暂缓 ${c.到期日} 到期，请决定续还是放`, body: `${名} 的驻场暂缓（${c.起日} 起）将在 ${c.到期日} 到期，到期自动恢复计时、接着暂缓前的天数走。${影响}要继续暂缓，请系统管理员在「设置」里点「续 ${驻场暂缓天数} 天」`, link: "/settings", key: `tri-onsite-pre:${c.userId}:${c.起日}:${c.到期日}` });
    await 标记当前(c, { 预告已发: true });
    return 收件;
  }
  if (c.到期已提醒) return [];
  const 影响 = 影响话(await 恢复影响of(c, org));
  await notify(收件, { kind: "三态", title: "驻场暂缓到期，已恢复计时", body: `${名} 的驻场暂缓（${c.起日} 起）已到期，${c.到期日} 起名下客户恢复计时，接着暂缓前的天数走。${影响}要继续暂缓，请系统管理员在「设置」里再点一次「续 ${驻场暂缓天数} 天」`, link: "/settings", key: `tri-onsite-expire:${c.userId}:${c.起日}:${c.到期日}` });
  await recordAudit({ user: 系统, action: "update", entity: "User", entityId: c.userId, summary: `驻场暂缓：到期自动恢复计时（${名}，${c.起日} ～ ${c.到期日}）`, detail: { 驻场暂缓: "到期", 起日: c.起日, 到期日: c.到期日, 提醒: 收件 } });
  await 标记当前(c, { 到期已提醒: true });
  return 收件;
}

/** 设置页要的一眼：每人一行，今天在暂缓中 / 排着没开始 / 已到期没续 / 已撤销（选了「已回岗」，T-0892 起也列，填错了还能去掉；当天设当天撤的没有天数，不列） */
export type 驻场暂缓行 = { 态: "暂缓中" | "已到期" | "待开始" | "已撤销"; userId: string; 起日: string; 到期日: string; 续了几次: number; 撤销日?: string; /** 历史里紧挨着的前一段，「填错了」时能选着一起去掉（T-0971） */ 旧段?: 旧段 };
export function 暂缓概览(存: 驻场暂缓存档, 今天: string): 驻场暂缓行[] {
  const 行们: 驻场暂缓行[] = [];
  for (const c of 存.当前们) {
    const 底 = { userId: c.userId, 起日: c.起日, 到期日: c.到期日, 续了几次: c.续了几次 }, 旧 = 可连旧段(存, c.userId), 带 = 旧 ? { 旧段: 旧 } : {};
    if (!c.撤销日 && 今天 < c.起日) 行们.push({ 态: "待开始", ...底 });
    else if (某人现在暂缓中(存, 今天, c.userId)) 行们.push({ 态: "暂缓中", ...底, ...带 });
    else if (c.撤销日 && c.撤销日 <= 今天 && c.撤销日 < c.到期日) {
      if (c.起日 < c.撤销日) 行们.push({ 态: "已撤销", ...底, ...带, 撤销日: c.撤销日 });
    }
    else 行们.push({ 态: "已到期", ...底, ...带 });
  }
  return 行们.sort((x, y) => (x.起日 < y.起日 ? -1 : x.起日 > y.起日 ? 1 : x.userId < y.userId ? -1 : 1));
}
