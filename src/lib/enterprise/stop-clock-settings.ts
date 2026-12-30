/**
 * 按人停表 · 设置读写 + 总开关 + 旧口径适配（T-0423 前半，只有服务端，界面是后半）。纯引擎见 stop-clock-engine.ts。
 *
 * 存哪（不丢现有设置，和分配侧读同一份）：
 *   - 四个开关存在 Setting enterprise.receive_self（receive-self.ts 那份本人接收表）里，同一格加几个可选字段：
 *     夜间接收 / 周末接收 / 节假日接收 / 请假接收。接收（首页「接收线索」）、周末假日接收 两个老字段原样保留、原样读；
 *     新字段没存 = 周末接收、节假日接收都跟 周末假日接收 走（所以现有每个人的设置换算后一模一样），夜间默认关、请假期间默认不接收。
 *   - 存新字段时同步写 周末假日接收 = 周末接收 || 节假日接收（分配侧老检查只会更松，更细的判断在 停表此刻不接收 里，总开关开着才用）。
 *   - 请假起止、按天点亮 / 点灭 = 两张新表 EntReceiveLeave、EntReceiveDay（迁移 20261216090100，只加表、幂等）。
 * 总开关 Setting enterprise.stop_clock.on（默认关；没有这一行 = 关），打开那一刻记 enterprise.stop_clock.since。关着 = 全部照旧：
 * 计时侧 下一步时刻 回旧算法（reply-overdue.ts 的 不执行 / 顺延到可执行），分配侧不加新检查。
 * 开着时「能不能接收」只走本文件的新判断（停表不接收原因 / 停表不接收名单），替换旧判断、不叠加（225）。
 * 每次改设置同一事务追加一行「接收设置版本」（stop-clock-version.ts），钟按时刻分段取版本（读停表版本）。
 * 权限：这里的都只许本人改自己的（E-1141 第 3 条）；系统管理员替人改只有批量开关一个口（receive-batch.ts，T-0427）。
 */
import { prisma } from "@/lib/prisma";
import { getSetting, invalidateSettingsCache } from "@/lib/settings";
import { 分段查 } from "@/lib/sql-chunk";
import { 查完再写 } from "@/lib/check-then-write";
import { 北京日, 是工作日, 是放假日, 下一天, 刷新公司自定日, 读免打扰, 在用免打扰, 在途算 } from "./cn-workday";
import { 本人接收key, 管理员改标记, 读本人接收表, 记翻开, type 不接收原因 } from "./receive-self";
import { 接收现在 } from "./receive-clock";
import { 管理员暂停种of } from "./receive-pause";
import { 规则, 按值判规则 } from "./rules";
import { 已暂停, 回收上限key, 回收事件key, 回收解除key, 认回收上限, 认回收事件, 认回收解除 } from "./recycle-cap";
import { 认停表设置, 追加版本, 取快照, 读版本们, 认版本行, 版本缓存, 失效版本缓存 } from "./stop-clock-version";
import { 接收日历开着, 标准版分配上下文, 记档位, 读档位们, 按档分段 } from "./receive-tier";
import { 不执行钟, 顺延钟, 首条提醒到期, 首条步后, 收回落点, 首条步分钟, 超时提醒分钟, 超时转出分钟 } from "./reply-overdue";
import { 走表毫秒, 到点可执行, 到点分段, 此刻可执行, 这天接收, type 版本, type 日历, type 日类型, type 日例外, type 请假段, type 停表上下文, type 停表设置 } from "./stop-clock-engine";

export const 停表开关key = "enterprise.stop_clock.on";
export const 停表起key = "enterprise.stop_clock.since";
const 日格式 = /^\d{4}-\d{2}-\d{2}$/;
const 认表 = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

export { 认停表设置 };

export async function 停表开着(): Promise<boolean> {
  const v = await getSetting<unknown>(停表开关key);
  return v === true || v === "true";
}
/** 总开关打开 / 关闭；打开那一刻记起点（在途钟的接管时刻 S）。同一事务写，写不进去开关不动 */
export async function 设停表开关(开: boolean, 现在: Date): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const put = (key: string, v: string) => tx.setting.upsert({ where: { key }, update: { value: v }, create: { key, value: v } });
    const 旧行 = await tx.setting.findUnique({ where: { key: 停表开关key } });
    const 已开 = 旧行?.value === "true";
    const 起行 = await tx.setting.findUnique({ where: { key: 停表起key } });
    let 起有效 = false;
    try { const v: unknown = 起行 ? JSON.parse(起行.value) : null; 起有效 = typeof v === "string" && !Number.isNaN(new Date(v).getTime()); } catch { /* 坏了 = 无效 */ }
    if (开 && 已开 && 起有效) return; // 已开且起点有效再开：不重写起点（重写会让开着期间的在途钟重新被当成「开启前」）；已开但起点缺失 / 坏了 = 补成现在
    if (开) await put(停表起key, JSON.stringify(现在.toISOString()));
    await put(停表开关key, JSON.stringify(开));
  });
  invalidateSettingsCache();
  if (开) await 记档位(现在); // 打开那一刻把付费档位的记录对齐到现状，之后的切换从这里往后记
}
/** 接管时刻 S：开着时没记到（不该发生）= null，调用方按「还没接管」处理，不当成现在 */
export async function 读停表起(): Promise<Date | null> {
  const v = await getSetting<unknown>(停表起key);
  const t = typeof v === "string" ? new Date(v) : null;
  return t && !Number.isNaN(t.getTime()) ? t : null;
}

/** 真日历：工作日 / 周末 / 节假日（不上班的周一到周五算节假日、周六周日算周末，调休上班算工作日）+ 免打扰设的夜里 */
export function 真日历(): 日历 {
  return {
    日类型: (日): 日类型 => {
      if (是工作日(日)) return "工作日";
      if (是放假日(日)) return "节假日"; // 放假区间里的周六日、公司自定放假日算节假日，不算周末（E-1144 第 7 条）
      const 周 = new Date(Date.UTC(+日.slice(0, 4), +日.slice(5, 7) - 1, +日.slice(8, 10))).getUTCDay();
      return 周 === 0 || 周 === 6 ? "周末" : "节假日";
    },
    夜里: (() => { const m = 读免打扰(); return m.开着 ? { 起: m.起, 止: m.止 } : null; })(),
    // 非工作日一律按设定的起止切夜里，不看免打扰开没开（E-1244）；本人开了「夜间」的在引擎里除外
    非工作日夜里: (() => { const m = 读免打扰(); return { 起: m.起, 止: m.止 }; })(),
    // 给改时段之前就在计时的线索算（在途算 里）时，换下来的几份也切掉（T-0469）
    ...(在用免打扰().length > 1 ? { 旧夜里: { 工作日: 在用免打扰().slice(1).filter((m) => m.开着), 非工作日: 在用免打扰().slice(1) } } : {}),
    下一天,
  };
}
/** 同一批版本换上此刻要避开的夜里（在途算 里调；没改过时段 = 和原来一样） */
const 换日历 = (vs: readonly 版本[]): 版本[] => vs.map((v) => ({ ...v, 上下文: { ...v.上下文, 日历: 真日历() } }));

const 校日 = (s: string) => 日格式.test(s) && !Number.isNaN(Date.parse(s));
export async function 读请假(userIds: readonly string[]): Promise<Map<string, 请假段[]>> {
  const 出 = new Map<string, 请假段[]>();
  if (!userIds.length) return 出;
  const 行 = await 分段查(userIds, (段) => prisma.entReceiveLeave.findMany({ where: { userId: { in: 段 } }, select: { userId: true, startDay: true, endDay: true } }));
  for (const r of 行) 出.set(r.userId, [...(出.get(r.userId) ?? []), { 起: r.startDay, 止: r.endDay }]);
  return 出;
}
export async function 读日例外(userId: string): Promise<日例外> {
  const 行 = await prisma.entReceiveDay.findMany({ where: { userId }, select: { day: true, receive: true } });
  return Object.fromEntries(行.map((r) => [r.day, r.receive]));
}
/** 一个人的停表上下文（刷新公司自定日后再用；读的是现在的设置，续走只加增量所以不回头改已走的） */
export async function 读停表上下文(userId: string): Promise<停表上下文> {
  await 刷新公司自定日();
  const [表, 请假, 例外] = await Promise.all([读本人接收表(), 读请假([userId]), 读日例外(userId)]);
  return { 设置: 认停表设置(表[userId]), 请假: 请假.get(userId) ?? [], 日例外: 例外, 日历: 真日历() };
}

/** 权限：只许本人改自己的（E-1141 第 3 条）；系统管理员的批量开关走 receive-batch.ts，不经这里 */
export const 能改停表 = (操作人id: string, 目标id: string): boolean => 操作人id === 目标id;

export type 停表改 = Partial<{ 接收: boolean; 夜间: boolean; 周末: boolean; 节假日: boolean; 请假: boolean }>;
/** 存一个人的开关（调用方先过 能改停表）。只动这一格，其余人原样写回；老字段 接收 / 周末假日接收 同步；同一事务记翻开时刻、追加版本 */
export async function 存停表设置(userId: string, 改: 停表改, 现在: Date = 接收现在()): Promise<停表设置> {
  const 出 = await 查完再写(async (tx) => {
    const 行 = await tx.setting.findUnique({ where: { key: 本人接收key } });
    let 表: Record<string, unknown> = {};
    try { 表 = 认表(行 ? JSON.parse(行.value) : {}); } catch { /* 坏了当空 */ }
    const 前 = await 取快照(tx, userId); // 写设置之前先取改前快照
    const 旧 = 认停表设置(表[userId]);
    const 合: 停表设置 = { 接收: 改.接收 ?? 旧.接收, 夜间: 改.夜间 ?? 旧.夜间, 周末: 改.周末 ?? 旧.周末, 节假日: 改.节假日 ?? 旧.节假日, 请假: 改.请假 ?? 旧.请假 };
    const { [管理员改标记]: _标, ...余 } = 认表(表[userId]); // 本人一存就算本人动过（T-0427）
    表[userId] = { ...余, 接收: 合.接收, 周末假日接收: 合.周末 || 合.节假日, 夜间接收: 合.夜间, 周末接收: 合.周末, 节假日接收: 合.节假日, 请假接收: 合.请假 };
    const value = JSON.stringify(表);
    await tx.setting.upsert({ where: { key: 本人接收key }, update: { value }, create: { key: 本人接收key, value } });
    await 记翻开(tx, userId, { 接收: 旧.接收, 周末假日接收: 旧.周末 || 旧.节假日 }, { 接收: 合.接收, 周末假日接收: 合.周末 || 合.节假日 }, 现在); // 和老入口同一口径
    await 追加版本(tx, userId, 现在, 前);
    return 合;
  });
  invalidateSettingsCache();
  失效版本缓存(userId);
  return 出;
}
/** 事务里改请假 / 例外并追加一份版本（改没改到东西不追加） */
async function 改并记版本(userId: string, 现在: Date, 改: (tx: Parameters<Parameters<typeof 查完再写>[0]>[0]) => Promise<boolean>): Promise<boolean> {
  try {
    return await 查完再写(async (tx) => {
      const 前 = await 取快照(tx, userId);
      const 动了 = await 改(tx);
      if (动了) await 追加版本(tx, userId, 现在, 前);
      return 动了;
    });
  } finally { 失效版本缓存(userId); }
}
/** 加一段请假（起 ≤ 止，北京日）；返回错误话，null = 成功 */
export async function 加请假(userId: string, 起: string, 止: string, 现在: Date = 接收现在()): Promise<string | null> {
  if (!校日(起) || !校日(止)) return "请假日期格式不对";
  if (起 > 止) return "请假的开始日期不能晚于结束日期";
  await 改并记版本(userId, 现在, async (tx) => { await tx.entReceiveLeave.create({ data: { userId, startDay: 起, endDay: 止 } }); return true; });
  return null;
}
/** 改一段请假的起止（中途改日期：只影响改完以后的增量，靠版本分段）；只能改这个人自己的那段 */
export async function 改请假(userId: string, id: string, 起: string, 止: string, 现在: Date = 接收现在()): Promise<string | null> {
  if (!校日(起) || !校日(止)) return "请假日期格式不对";
  if (起 > 止) return "请假的开始日期不能晚于结束日期";
  const 改了 = await 改并记版本(userId, 现在, async (tx) => (await tx.entReceiveLeave.updateMany({ where: { id, userId }, data: { startDay: 起, endDay: 止 } })).count > 0);
  return 改了 ? null : "没有这段请假";
}
export async function 删请假(userId: string, id: string, 现在: Date = 接收现在()): Promise<boolean> {
  return 改并记版本(userId, 现在, async (tx) => (await tx.entReceiveLeave.deleteMany({ where: { id, userId } })).count > 0);
}
/**
 * 点亮 / 点灭某一天（付费）；receive = null 清掉这一天的例外。只许设周末和节假日那几天：
 * 工作日点灭要拒（不想接收关「接收新线索」），工作日点亮没有意义也拒（E-1144）
 */
export async function 设日例外(userId: string, 日: string, receive: boolean | null, 现在: Date = 接收现在()): Promise<string | null> {
  if (!校日(日)) return "日期格式不对";
  if (receive !== null) {
    await 刷新公司自定日();
    if (真日历().日类型(日) === "工作日") return receive ? "这天是工作日，本来就接收，不用点亮" : "工作日不能点灭，不想接收请关掉「接收新线索」";
  }
  await 改并记版本(userId, 现在, async (tx) => {
    if (receive === null) return (await tx.entReceiveDay.deleteMany({ where: { userId, day: 日 } })).count > 0;
    await tx.entReceiveDay.upsert({ where: { userId_day: { userId, day: 日 } }, update: { receive }, create: { userId, day: 日, receive } });
    return true;
  });
  return null;
}

/**
 * 分配侧「这一天他接不接」（总开关开着才用；关着调用方不调）：只看日规则——接收总开关、请假（压过点亮）、按天例外、日类型，不看夜里（夜里分到的从早上起算，和现在一样）。
 * 和计时侧用同一份设置、同一个 这天接收。null = 接收；否则是原因（请假中 / 这天设了不接收 / 周末假日 / 关了）
 */
export async function 停表不接收原因(userId: string, 现在: Date): Promise<不接收原因 | null> {
  const 全 = await 读停表上下文(userId);
  const c = 接收日历开着() ? 全 : 标准版分配上下文(全); // 标准版（付费开关没开）只看「接收」
  const 日 = 北京日(现在);
  if (!c.设置.接收) return "关了";
  if (!c.设置.请假 && c.请假.some((x) => x.起 <= 日 && 日 <= x.止)) return "请假中";
  if (c.日历.日类型(日) !== "工作日" && c.日例外[日] === false) return "这天设了不接收"; // 工作日不看例外（和 这天接收 一致）
  return 这天接收(日, c) ? null : "周末假日";
}
export async function 停表此刻不接收(userId: string, 现在: Date): Promise<boolean> {
  return (await 停表不接收原因(userId, 现在)) !== null;
}
/** 人员范围 = 接收表 ∪ 请假表（今天在请假的）∪ 当天例外表：没拨过任何开关的人请假、点灭也进得来 */
export async function 停表不接收名单(现在: Date): Promise<string[]> {
  await 刷新公司自定日();
  const 表 = await 读本人接收表();
  const 日 = 北京日(现在);
  const [假今, 例外行] = await Promise.all([
    prisma.entReceiveLeave.findMany({ where: { startDay: { lte: 日 }, endDay: { gte: 日 } }, select: { userId: true } }),
    prisma.entReceiveDay.findMany({ where: { day: 日 }, select: { userId: true, receive: true } }),
  ]);
  const ids = [...new Set([...Object.keys(表), ...假今.map((r) => r.userId), ...例外行.map((r) => r.userId)])];
  const 请假 = await 读请假(ids);
  const 例 = new Map(例外行.map((r) => [r.userId, r.receive]));
  const 历 = 真日历();
  const 付费 = 接收日历开着();
  return ids.filter((id) => {
    const 全: 停表上下文 = { 设置: 认停表设置(表[id]), 请假: 请假.get(id) ?? [], 日例外: 例.has(id) ? { [日]: 例.get(id)! } : {}, 日历: 历 };
    return !这天接收(日, 付费 ? 全 : 标准版分配上下文(全));
  });
}

/** 事务里：暂停状态和最后一版不同就追加一行（没有版本先补改前那行）；返回追加了没有 */
export async function 按暂停追加(tx: Parameters<Parameters<typeof 查完再写>[0]>[0], userId: string, 现在: Date, 暂停: boolean): Promise<boolean> {
  // 总开关关着一行版本都不写（审后⑥）：手拨、回收这些入口在事务里调到这里，关着时不多写、也不会因为版本行出错把参与状态那一笔回滚
  const 开行 = await tx.setting.findUnique({ where: { key: 停表开关key } });
  if (!(开行?.value === "true" || 开行?.value === "\"true\"")) return false;
  const 前 = await 取快照(tx, userId);
  if ((前.暂停 === true) === 暂停) return false;
  await 追加版本(tx, userId, 现在, 前, 暂停);
  return true;
}
type Tx = Parameters<Parameters<typeof 查完再写>[0]>[0];
/**
 * 事务里用 tx 读出这个人此刻是不是被管理员暂停（手拨暂停 + 回收满，口径同 管理员暂停种of）：参与表、规则开关、回收上限、事件、解除都在 tx 里读，
 * 不碰外面的连接（CRM_READ_POOL=0 时外面读会和写事务自锁）、也不吃缓存。新状态（手拨入口传）= 刚拨成的状态，盖过表里这个人的那一格。
 */
async function 暂停于事务(tx: Tx, userId: string, 现在: Date, 新状态?: string): Promise<boolean> {
  const { 认参与状态, 自动分配不参与key } = await import("./lead-assign");
  const { 管全部接收的状态 } = await import("./receive-pause");
  const 行 = new Map((await tx.setting.findMany({ where: { key: { in: [规则["线索分配"].key, 自动分配不参与key, 回收上限key, 回收事件key, 回收解除key] } } })).map((r) => [r.key, r.value]));
  const 读 = (key: string): unknown => { try { const v = 行.get(key); return v === undefined ? null : JSON.parse(v); } catch { return null; } };
  if (已暂停(认回收上限(读(回收上限key)), 认回收事件(读(回收事件key)), 认回收解除(读(回收解除key)), userId, 现在)) return true;
  const 规则值 = 读(规则["线索分配"].key);
  if (!按值判规则("线索分配", typeof 规则值 === "boolean" ? 规则值 : null)) return false;
  const 态 = 新状态 ?? (认参与状态(读(自动分配不参与key)) as Record<string, string>)[userId];
  return (管全部接收的状态 as readonly unknown[]).includes(态);
}
/** 事务里：按此刻（tx 读）的暂停状态追加版本；暂停状态和最后一版不同才追加（没有版本先补改前那行）；返回追加了没有 */
export async function 按事务暂停追加(tx: Tx, userId: string, 现在: Date, 新状态?: string): Promise<boolean> {
  return 按暂停追加(tx, userId, 现在, await 暂停于事务(tx, userId, 现在, 新状态));
}
/** 手拨参与状态（assign-actions）在写参与表的同一事务里调：和 同步管理员暂停 共用 按事务暂停追加 */
export async function 手拨后追加版本(tx: Tx, userId: string, 新状态: string, 现在: Date = 接收现在()): Promise<boolean> {
  return 按事务暂停追加(tx, userId, 现在, 新状态);
}
/**
 * 管理员暂停那一格（接收设置版本里的「暂停」）：这几个人此刻的暂停状态（手拨暂停 + 回收满）和他们最后一版比，不同就在同一事务里追加一行（状态在事务里用 tx 读）。
 * 所有能拨动暂停 / 解除的入口都调它：手拨参与状态（assign-actions 设参与状态）、解除回收暂停、记回收（可能刚好满）、撤回收（可能解开）；存回收上限不动任何人的暂停，不调（T-0880）；
 * 规则「线索分配」开关、直接改库之类没有拨动动作的变化，由 扫管理员暂停 兜底，误差 = 扫描间隔（巡检每次调一遍）；回收满跨月不会自动恢复（只有解除能恢复）。
 * 没有版本的人：先补一行改前的（暂停 = 否），再追加暂停那一行，所以暂停之前的钟不被倒改。返回追加了几行。
 */
export async function 同步管理员暂停(userIds: readonly string[], 现在: Date = 接收现在()): Promise<number> {
  let 数 = 0;
  for (const userId of new Set(userIds)) {
    失效版本缓存(userId); // 回收满 / 解除这些写在调用前已经变了，管理员暂停种of 随之变：不管追加没追加都丢这个人的缓存
    try { if (await 查完再写((tx) => 按事务暂停追加(tx, userId, 现在))) 数++; } finally { 失效版本缓存(userId); }
  }
  return 数;
}
/** 兜底扫描：总开关关着直接返回 0、一行不写；先一次读出暂停名单和每人最后一版，只对暂停状态和最后一版不同的人开事务 */
export async function 扫管理员暂停(现在: Date = 接收现在()): Promise<number> {
  if (!(await 停表开着())) return 0;
  const { 手动暂停们 } = await import("./receive-pause");
  const { 回收暂停们 } = await import("./recycle-cap");
  const 暂停名单 = new Set([...Object.keys(await 手动暂停们()), ...(await 回收暂停们(现在)).keys()]);
  const 有版本 = await prisma.entReceiveVersion.findMany({ distinct: ["userId"], select: { userId: true } });
  const 全部 = [...new Set([...有版本.map((r) => r.userId), ...暂停名单])];
  const 末版 = new Map<string, boolean>();
  const 行们 = await 分段查(全部, (段) => prisma.entReceiveVersion.findMany({ where: { userId: { in: 段 } }, orderBy: [{ effectiveAt: "asc" }, { createdAt: "asc" }, { id: "asc" }], select: { userId: true, snapshot: true } }));
  for (const r of 行们) {
    let 暂 = false;
    try { 暂 = JSON.parse(r.snapshot).暂停 === true; } catch { /* 坏了当否 */ }
    末版.set(r.userId, 暂); // 按生效时刻升序，后写的覆盖前面的 = 最后一版
  }
  const 不同 = 全部.filter((id) => (末版.get(id) ?? false) !== 暂停名单.has(id));
  return 同步管理员暂停(不同, 现在);
}

/**
 * 计时侧要用的版本表：这个人的所有设置版本（没存过任何版本 = 现在的设置当单版）；
 * 管理员「暂停」= 关，停表（E-1144 第 6 条以管理员为准）：此刻被暂停的，从 现在 起追加一份接收 = 关；本人关了「接收新线索」本来就是 设置.接收 = false（E-1141 第 1 条）。
 * 选.夜里照常：约定了回复时间、被指定的那位夜里照常计时（E-978、E-1240 三稿）。
 */
export async function 读停表版本(userId: string, 现在: Date, 选: { 夜里照常?: boolean; 只读?: boolean } = {}): Promise<版本[]> {
  // 一次扫描里同一个人只读一次（审后⑤）：每条链都进来，30 人几百条链时按人缓存，不逐条查版本表；缓存只在 带版本缓存 包着的这一遍里有效
  const 仓 = 版本缓存.getStore();
  if (!仓) return 读停表版本不缓存(userId, 现在, 选);
  const k = 缓存键(现在, 选);
  let 人 = 仓.get(userId);
  if (!人) { 人 = new Map(); 仓.set(userId, 人); }
  let 取 = 人.get(k);
  if (!取) { 取 = 读停表版本不缓存(userId, 现在, 选); 人.set(k, 取); }
  return 取;
}
/** 超时转扫一遍用：fn 里的 读停表版本 同一个人只查一次（缓存随这一遍结束丢掉；写版本的地方会 失效版本缓存，见 stop-clock-version.ts） */
export const 带版本缓存 = <T>(fn: () => Promise<T>): Promise<T> => 版本缓存.run(new Map(), fn);
const 缓存键 = (现在: Date, 选: { 夜里照常?: boolean; 只读?: boolean }): string => `${现在.getTime()}|${!!选.夜里照常}|${!!选.只读}`;
/**
 * 只读盘点用（按人三个率）：在 带版本缓存 里、逐条算之前调一次，把这些人的版本、请假、日例外一次取齐填进缓存，句数不随人数涨。
 * 只填「只读」的两种读法（夜里照常 是 / 否）；已经在缓存里的人不动。
 */
export async function 预读停表版本(userIds: readonly string[], 现在: Date): Promise<void> {
  const 仓 = 版本缓存.getStore();
  if (!仓) return;
  const ids = [...new Set(userIds)].filter((id) => !仓.has(id));
  if (!ids.length) return;
  const [版行, 请假, 例行] = await Promise.all([
    分段查(ids, (段) => prisma.entReceiveVersion.findMany({ where: { userId: { in: 段 } }, orderBy: [{ effectiveAt: "asc" }, { createdAt: "asc" }, { id: "asc" }] })),
    读请假(ids),
    分段查(ids, (段) => prisma.entReceiveDay.findMany({ where: { userId: { in: 段 } }, select: { userId: true, day: true, receive: true } })),
  ]);
  const 版 = new Map<string, typeof 版行>(ids.map((id) => [id, []]));
  for (const r of 版行) 版.get(r.userId)!.push(r);
  const 例 = new Map<string, Record<string, boolean>>(ids.map((id) => [id, {}]));
  for (const r of 例行) 例.get(r.userId)![r.day] = r.receive;
  await Promise.all(ids.flatMap((id) => {
    const 源: 版本源 = {
      版本们: async () => 认版本行(版.get(id)!, 真日历()),
      上下文: async () => ({ 设置: 认停表设置((await 读本人接收表())[id]), 请假: 请假.get(id) ?? [], 日例外: 例.get(id)!, 日历: 真日历() }),
    };
    const 人 = new Map<string, Promise<版本[]>>();
    仓.set(id, 人);
    return [false, true].map((夜里照常) => {
      const 选 = { 夜里照常, 只读: true };
      const 取 = 读停表版本不缓存(id, 现在, 选, 源);
      人.set(缓存键(现在, 选), 取);
      return 取;
    });
  }));
}
/** 版本和当下设置从哪取：默认单人查库，批量预读给取好的 */
type 版本源 = { 版本们: () => Promise<版本[]>; 上下文: () => Promise<停表上下文> };
async function 读停表版本不缓存(userId: string, 现在: Date, 选: { 夜里照常?: boolean; 只读?: boolean }, 源: 版本源 = { 版本们: () => 读版本们(userId, 真日历()), 上下文: () => 读停表上下文(userId) }): Promise<版本[]> {
  await 刷新公司自定日();
  const 存的 = await 源.版本们();
  const 们: 版本[] = 存的.length ? 存的 : [{ 从: -Infinity, 上下文: await 源.上下文() }];
  if (await 管理员暂停种of(userId, 现在)) {
    const 末 = 们[们.length - 1]!;
    们.push({ 从: Math.max(现在.getTime(), 末.从), 上下文: { ...末.上下文, 设置: { ...末.上下文.设置, 接收: false } } });
  }
  // 付费开关切换不回溯：每一段按「那一刻」的档位收窄（标准版 = 旧口径，只留「接收」，暂停追加的那份接收 = 关也保留；切换前已走的按当时档位保留）
  const 档 = 按档分段(们, 选.只读 ? await 读档位们() : await 记档位(现在), 接收日历开着()); // 只读（盘点）不记档位，记没记到的差一个扫描间隔
  return 选.夜里照常 ? 档.map((v) => ({ ...v, 上下文: { ...v.上下文, 夜里照常: true } })) : 档;
}

/**
 * 计时侧入口：一步从 前一步时刻 起再走 分钟 分钟，什么时候到（每步按上一步时刻现算，不存钟状态）。
 *   开关关 = 旧算法（落在夜里 / 休息日的推到下一个工作日 08:30，和 reply-overdue.ts 的 首条步后 对不带「休息日照常」的人逐分钟一致）；
 *   开关开：上一步早于总开关打开时刻（开启时刻）的，这一步照旧算法走完，下一步起走引擎（按版本分段累计走表，停了接着算）；
 *   引擎这一步返回的是「到点且此刻可执行」的时刻（到点落在不接收的时刻就顺到下一个接收时刻）；走不满返回 null = 停表中，调用方当「暂不到点」。
 * 执行（提醒、转人、作废）前再过一次 此刻可执行（stop-clock-engine.ts）。
 */
export type 下一步种类 = "提醒" | "转走" | "收回";
export function 下一步时刻(开: boolean, 前: Date, 分钟: number, c: 停表上下文 | readonly 版本[], 开启时刻: Date | null = null, 休息日照常 = false, 步?: 下一步种类): Date | null {
  // 开启时刻没记到（null，和 读停表起 一致：不当成现在）= 还没接管，走旧算法；休息日照常 = 首条口径（reply-overdue.ts）算出的值，周末开着的人休息日白天也走
  if (!开 || !开启时刻 || 前.getTime() < 开启时刻.getTime()) {
    // 带 步 = 线上首条链那三步的落点（reply-overdue.ts 首条提醒到期 / 首条步后 / 收回落点），分钟不用（线上固定 首条步分钟）；不带 = 原来的单步算法
    if (步 === "提醒") return 首条提醒到期(前, 休息日照常);
    if (步 === "转走") return 首条步后(前, 休息日照常);
    if (步 === "收回") return 收回落点(前, 休息日照常);
    const t = new Date(前.getTime() + 分钟 * 60_000);
    return 不执行钟(t, 休息日照常) ? 顺延钟(t, 休息日照常) : t;
  }
  return 到点可执行(前, 分钟 * 60_000, c);
}
export { 走表毫秒 };


/**
 * 接管时刻（超时转扫描用）：总开关开着且起点有效 = S；关着 / 没记到 = null（调用方整条走旧算法，逐字节照旧）。
 * 开着时顺手把付费档位的变化记下来（切换不回溯，见 receive-tier.ts 记档位）。
 */
export async function 读停表接管(现在: Date, 只读 = false): Promise<Date | null> {
  if (!(await 停表开着())) return null;
  const 起 = await 读停表起();
  if (起 && !只读) await 记档位(现在);
  return 起;
}

/** 一条超时链此刻的状态（链上现在的持有人是被等的那一位）：按分配 = 首条 30/60/90；否则约了回复时间 1 小时 + 30 分钟 */
export type 钟态 = { 按分配: boolean; since: Date; overdueAt: Date | null; overdue2At: Date | null; 夜里照常: boolean };
export type 停表一步 = {
  /** 此刻该做的一步；null = 不到点 / 停表中 / 此刻不接收 */
  步: "提醒" | "再提醒" | "晨提醒" | "转" | null;
  /** 此刻做了这一步以后，预计收回（转走）的时刻——提醒正文用；停表走不满 = null */
  转时: Date | null;
  /** 这一步到点的时刻（不看此刻能不能执行）；走不满 = null */
  到点: Date | null;
  /** 钟从哪一刻真正开始走（起点落在本人不接收时段 = 顺延到能收的那一刻）——提醒正文的「起算」用 */
  起算: Date | null;
  /** 从这一步到点往后，到收回（转走）的预计时刻（首页倒计时用）；走不满 = null */
  收回: Date | null;
};
/**
 * 关 = 停表在超时转扫描里生效：这一步的「前一步时刻」不早于总开关打开时刻 S，就按引擎走（按版本分段累计走表，停了接着算）；
 * 早于 S 的那一步照旧算法走完（返回 null，调用方用原来的 首条该做 / 该做），下一步起走引擎。
 * 引擎里没有「再提醒（为转出重新计时）」：约了回复时间的链夜里该收回的不再重新计时，停表累计后到点就收回；首条链的 E-978 5B 晨提醒照旧发（见 晨提醒到点）。
 * 被等的人 = userId（链上现持有人）；上级关了不停表（E-1141）；管理员暂停以管理员为准（读停表版本）。
 * 执行前再问一次 此刻可执行：到点时刻落在不接收的时刻（含扫描晚了、此刻刚好夜里）就先不做。
 */
/** 这一步做完以后到收回还要走几步（分钟）：首条链 提醒 → 再提醒 → 转，约了回复时间 提醒 → 转 */
const 后续of = (步: "提醒" | "再提醒" | "晨提醒" | "转", 按分配: boolean): number[] =>
  按分配 ? (步 === "提醒" ? [首条步分钟, 首条步分钟] : 步 === "再提醒" || 步 === "晨提醒" ? [首条步分钟] : []) : (步 === "提醒" ? [超时转出分钟] : []);
/**
 * E-978 5B 晨提醒（停表不取消 Even 已定的晨提醒，T-0423 审后④）：首条链第二次提醒（前）+ 30 分钟落在不执行时段、又被停表顺到后面的，
 * 先在此人下一个接收时刻（按他的版本：工作日是次日 08:30，周末接收的人是周六 08:30，不接收的是下个工作日 08:30）发一次「晨提醒」，再 30 分钟才收回；返回晨提醒的到点时刻，没有 = null。
 * 停表中的人此刻不接收 = 晨提醒也不发（到点顺到他下一个接收时刻，且执行前还要过 此刻可执行）。到点没被停表推迟（人本来就接收这个时刻）的，直接按原时刻转，不发。
 */
function 晨提醒到点(前: Date, vs: readonly 版本[]): Date | null {
  const raw = new Date(前.getTime() + 首条步分钟 * 60_000);
  if (!不执行钟(raw, false)) return null;
  const d = 到点可执行(前, 首条步分钟 * 60_000, vs);
  if (!d || d.getTime() <= raw.getTime()) return null;
  // 顺到此人下一个接收时刻（按版本：周末接收的人周五夜里 → 周六 08:30，不接收的 → 周一 08:30；审后2④）：往后第一个接收的毫秒走完那一刻 = 接收时刻 + 1ms
  const 下 = 到点分段(raw, 1, vs);
  return 下 ? new Date(下.getTime() - 1) : null;
}
/** 从 起点 起依次走完 后续 各步的到点时刻；首条链最后一步（转）前先过晨提醒；走不满 = null */
function 折转时(起点: Date | null, 后续: readonly number[], 按分配: boolean, vs: readonly 版本[]): Date | null {
  let t = 起点;
  后续.forEach((m, i) => {
    if (!t) return;
    const 晨 = 按分配 && i === 后续.length - 1 ? 晨提醒到点(t, vs) : null;
    t = 晨 ? 到点可执行(晨, m * 60_000, vs) : 到点可执行(t, m * 60_000, vs);
  });
  return t;
}
/**
 * 一步在 现在 做完以后、引擎算的转走（收回）时刻（提醒正文的「X 点前」用）：用于上一步照旧算法走完、下一步起已走引擎的那一条（总开关打开时刻 S 落在两步之间，T-0423 审后③）。
 * 走不满 / 这一步后面没有转走 = null（调用方用旧算法的时刻）。
 */
export async function 停表转时(userId: string, 步: "提醒" | "再提醒" | "晨提醒", 按分配: boolean, 夜里照常: boolean, 现在: Date, since: Date): Promise<Date | null> {
  const 后续 = 后续of(步, 按分配);
  if (!后续.length) return null;
  const vs = await 读停表版本(userId, 现在, { 夜里照常, 只读: true });
  return 在途算(since, () => 折转时(现在, 后续, 按分配, 换日历(vs)));
}
export async function 停表该做(userId: string, s: 钟态, 现在: Date, 起: Date | null, 只读 = false): Promise<停表一步 | null> {
  if (!起) return null;
  const [前, 步0, 分钟] = !s.overdueAt
    ? [s.since, "提醒" as const, s.按分配 ? 首条步分钟 : 超时提醒分钟]
    : s.按分配
      ? (!s.overdue2At ? [s.overdueAt, "再提醒" as const, 首条步分钟] : [s.overdue2At, "转" as const, 首条步分钟])
      : [s.overdueAt, "转" as const, 超时转出分钟];
  if (前.getTime() < 起.getTime()) return null;
  const 原版 = await 读停表版本(userId, 现在, { 夜里照常: s.夜里照常, 只读 });
  return 在途算(s.since, () => {
    const vs = 换日历(原版);
    const 晨 = 步0 === "转" && s.按分配 ? 晨提醒到点(前, vs) : null;
    const 步 = 晨 ? ("晨提醒" as const) : 步0;
    const 到点 = 晨 ?? 到点可执行(前, 分钟 * 60_000, vs);
    // 只读（盘点）= 下一遍扫到会做什么：不看此刻能不能执行（夜里盘点也看得到明早要做的）
    const 该 = !!到点 && 现在.getTime() >= 到点.getTime() && (只读 || 此刻可执行(现在, vs));
    const 后续 = 后续of(步, s.按分配);
    return { 起算: 到点可执行(s.since, 0, vs), 步: 该 ? 步 : null, 转时: 折转时(现在, 后续, s.按分配, vs), 到点, 收回: 折转时(到点, 后续, s.按分配, vs) };
  });
}
