/**
 * 按人停表 · 设置读写 + 总开关 + 旧口径适配（T-0423 前半，只有服务端，界面是后半）。纯引擎见 stop-clock-engine.ts。
 *
 * 存哪（不丢现有设置，和分配侧读同一份）：
 *   - 四个开关存在 Setting enterprise.receive_self（receive-self.ts 那份本人接收表）里，同一格加几个可选字段：
 *     夜间接收 / 周末接收 / 节假日接收 / 请假接收。接收（首页「接收线索」）、周末假日接收 两个老字段原样保留、原样读；
 *     新字段没存 = 周末接收、节假日接收都跟 周末假日接收 走（所以现有每个人的设置换算后一模一样），夜间默认关、请假期间默认不接收。
 *   - 存新字段时同步写 周末假日接收 = 周末接收 || 节假日接收（分配侧老检查只会更松，更细的判断在 停表此刻不接收 里，总开关开着才用）。
 *   - 请假起止、按天点亮 / 点灭 = 两张新表 EntReceiveLeave、EntReceiveDay（迁移 20261216090000，只加表、幂等）。
 * 总开关 Setting enterprise.stop_clock.on（默认关；没有这一行 = 关），打开那一刻记 enterprise.stop_clock.since。关着 = 全部照旧：
 * 计时侧 下一步时刻 回旧算法（reply-overdue.ts 的 不执行 / 顺延到可执行），分配侧不加新检查。
 * 权限：本人改自己的；系统管理员能改别人的（口径没写，按这个，列在待确认）。
 */
import { prisma } from "@/lib/prisma";
import { getSetting, setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 分段查 } from "@/lib/sql-chunk";
import { 查完再写 } from "@/lib/check-then-write";
import { 北京日, 是工作日, 下一天, 刷新公司自定日, 读免打扰 } from "./cn-workday";
import { 本人接收key, 认一人, 读本人接收表 } from "./receive-self";
import { 不执行, 顺延到可执行 } from "./reply-overdue";
import { 走表毫秒, 到点, 这天接收, 默认停表设置, type 日历, type 日类型, type 日例外, type 请假段, type 停表上下文, type 停表设置 } from "./stop-clock-engine";

export const 停表开关key = "enterprise.stop_clock.on";
export const 停表起key = "enterprise.stop_clock.since";
const 日格式 = /^\d{4}-\d{2}-\d{2}$/;
const 认表 = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const 布 = (v: unknown, 默: boolean): boolean => (typeof v === "boolean" ? v : 默);

/** 一格接收表 → 停表设置（老字段原样、新字段缺了就跟老的走） */
export function 认停表设置(格: unknown): 停表设置 {
  const o = 认表(格);
  const 老 = 认一人(格);
  return {
    接收: 老.接收,
    夜间: 布(o.夜间接收, 默认停表设置.夜间),
    周末: 布(o.周末接收, 老.周末假日接收),
    节假日: 布(o.节假日接收, 老.周末假日接收),
    请假: 布(o.请假接收, 默认停表设置.请假),
  };
}

export async function 停表开着(): Promise<boolean> {
  const v = await getSetting<unknown>(停表开关key);
  return v === true || v === "true";
}
/** 总开关打开 / 关闭；打开那一刻记起点（在途钟的接管时刻 S）。同一事务写，写不进去开关不动 */
export async function 设停表开关(开: boolean, 现在: Date): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const put = (key: string, v: string) => tx.setting.upsert({ where: { key }, update: { value: v }, create: { key, value: v } });
    if (开) await put(停表起key, JSON.stringify(现在.toISOString()));
    await put(停表开关key, JSON.stringify(开));
  });
  invalidateSettingsCache();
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
      const 周 = new Date(Date.UTC(+日.slice(0, 4), +日.slice(5, 7) - 1, +日.slice(8, 10))).getUTCDay();
      return 周 === 0 || 周 === 6 ? "周末" : "节假日";
    },
    夜里: (() => { const m = 读免打扰(); return m.开着 ? { 起: m.起, 止: m.止 } : null; })(),
    下一天,
  };
}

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

/** 权限：本人改自己的；系统管理员能改别人的（调用方用 permissions.是系统管理员 判 管理员） */
export const 能改停表 = (操作人id: string, 目标id: string, 是管理员: boolean): boolean => 操作人id === 目标id || 是管理员;

export type 停表改 = Partial<{ 接收: boolean; 夜间: boolean; 周末: boolean; 节假日: boolean; 请假: boolean }>;
/** 存一个人的开关（调用方先过 能改停表）。只动这一格，其余人原样写回；老字段 接收 / 周末假日接收 同步 */
export async function 存停表设置(userId: string, 改: 停表改): Promise<停表设置> {
  const 出 = await 查完再写(async (tx) => {
    const 行 = await tx.setting.findUnique({ where: { key: 本人接收key } });
    let 表: Record<string, unknown> = {};
    try { 表 = 认表(行 ? JSON.parse(行.value) : {}); } catch { /* 坏了当空 */ }
    const 旧 = 认停表设置(表[userId]);
    const 合: 停表设置 = { 接收: 改.接收 ?? 旧.接收, 夜间: 改.夜间 ?? 旧.夜间, 周末: 改.周末 ?? 旧.周末, 节假日: 改.节假日 ?? 旧.节假日, 请假: 改.请假 ?? 旧.请假 };
    表[userId] = { ...认表(表[userId]), 接收: 合.接收, 周末假日接收: 合.周末 || 合.节假日, 夜间接收: 合.夜间, 周末接收: 合.周末, 节假日接收: 合.节假日, 请假接收: 合.请假 };
    const value = JSON.stringify(表);
    await tx.setting.upsert({ where: { key: 本人接收key }, update: { value }, create: { key: 本人接收key, value } });
    return 合;
  });
  invalidateSettingsCache();
  return 出;
}
/** 加一段请假（起 ≤ 止，北京日）；返回错误话，null = 成功 */
export async function 加请假(userId: string, 起: string, 止: string): Promise<string | null> {
  if (!校日(起) || !校日(止)) return "请假日期格式不对";
  if (起 > 止) return "请假的开始日期不能晚于结束日期";
  await prisma.entReceiveLeave.create({ data: { userId, startDay: 起, endDay: 止 } });
  return null;
}
/** 改一段请假的起止（中途改日期：只影响改完以后的增量）；只能改这个人自己的那段 */
export async function 改请假(userId: string, id: string, 起: string, 止: string): Promise<string | null> {
  if (!校日(起) || !校日(止)) return "请假日期格式不对";
  if (起 > 止) return "请假的开始日期不能晚于结束日期";
  const r = await prisma.entReceiveLeave.updateMany({ where: { id, userId }, data: { startDay: 起, endDay: 止 } });
  return r.count ? null : "没有这段请假";
}
export async function 删请假(userId: string, id: string): Promise<boolean> {
  return (await prisma.entReceiveLeave.deleteMany({ where: { id, userId } })).count > 0;
}
/** 点亮 / 点灭某一天（付费）；receive = null 清掉这一天的例外 */
export async function 设日例外(userId: string, 日: string, receive: boolean | null): Promise<string | null> {
  if (!校日(日)) return "日期格式不对";
  if (receive === null) await prisma.entReceiveDay.deleteMany({ where: { userId, day: 日 } });
  else await prisma.entReceiveDay.upsert({ where: { userId_day: { userId, day: 日 } }, update: { receive }, create: { userId, day: 日, receive } });
  return null;
}

/**
 * 分配侧「这一天他接不接」（总开关开着才用；关着调用方不调）：看日类型、请假、按天例外、总开关，不看夜里（夜里分到的从早上起算，和现在一样）。
 * 和计时侧用同一份设置、同一个 这天接收
 */
export async function 停表此刻不接收(userId: string, 现在: Date): Promise<boolean> {
  const c = await 读停表上下文(userId);
  return !这天接收(北京日(现在), c);
}
export async function 停表不接收名单(现在: Date): Promise<string[]> {
  await 刷新公司自定日();
  const 表 = await 读本人接收表();
  const 日 = 北京日(现在);
  const ids = Object.keys(表);
  const [请假, 例外行] = await Promise.all([读请假(ids), prisma.entReceiveDay.findMany({ where: { day: 日 }, select: { userId: true, receive: true } })]);
  const 例 = new Map(例外行.map((r) => [r.userId, r.receive]));
  const 历 = 真日历();
  return ids.filter((id) => !这天接收(日, { 设置: 认停表设置(表[id]), 请假: 请假.get(id) ?? [], 日例外: 例.has(id) ? { [日]: 例.get(id)! } : {}, 日历: 历 }));
}

/**
 * 计时侧入口：一步从 前一步时刻 起再走 分钟 分钟，什么时候到。
 *   开关关 = 旧算法（落在夜里 / 休息日的推到下一个工作日 08:30，和 reply-overdue.ts 的 首条步后 对不带「休息日照常」的人逐分钟一致）；
 *   开关开 = 按这个人的设置累计走表（停了接着算，不重新计时）。走不满（长期全关）返回 null，调用方当「暂不到点」。
 */
export function 下一步时刻(开: boolean, 前: Date, 分钟: number, c: 停表上下文): Date | null {
  if (!开) {
    const t = new Date(前.getTime() + 分钟 * 60_000);
    return 不执行(t) ? 顺延到可执行(t) : t;
  }
  return 到点(前, 分钟 * 60_000, c);
}
export { 走表毫秒 };
