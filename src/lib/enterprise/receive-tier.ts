/**
 * 接收设置分档（T-0423，Even E-1414 / E-1416 选 A，12-18）：
 *   标准版只留「接收新线索」一个开关（关 = 系统不往他名下转、计时也停）；
 *   接收日历、单日点亮 / 点灭、请假起止日期、夜间 / 周末 / 节假日三个时段开关 = 付费，挂能力开关 receive-calendar（新功能开着：没设 = 关）。
 * 付费关着时不删任何已存的设置，只是读的时候收窄：
 *   - 分配侧（谁此刻不接收）：只看「接收」，请假、点灭、周末假日关都不挡分配（和 E-1240 全员默认开周末假日一致，标准版没有界面去关它）；
 *   - 计时侧（提醒 / 转人 / 作废的钟）：旧口径——夜里、休息日一律顺延（清单第 10 条「随接收设置归付费后标准版一律顺延」），请假和点亮不算。
 * 纯函数 + 一个开关读取；不读真实时钟。
 */
import { 新功能开着, 能力表 } from "@/lib/capability";
import { invalidateSettingsCache, getSetting } from "@/lib/settings";
import { 查完再写 } from "@/lib/check-then-write";
import type { 停表上下文, 版本 } from "./stop-clock-engine";

export const 接收日历开着 = (): boolean => 新功能开着(能力表.接收日历);

export const 付费项们 = ["夜间", "周末", "节假日", "请假"] as const;
export const 付费项话 = "接收日历、请假、夜间 / 周末 / 节假日时段是付费功能，当前版本只有「接收新线索」一个开关";

/** 改动里带了付费项（接收之外的开关）、或点名是日历类操作（传 "日历"）而付费关着 → 返回拒绝的话；放行 = null */
export function 付费项被拦话(改: Readonly<Partial<Record<"接收" | (typeof 付费项们)[number], boolean>>> | "日历"): string | null {
  const 带付费 = 改 === "日历" || 付费项们.some((k) => (改 as Record<string, unknown>)[k] !== undefined);
  return 带付费 && !接收日历开着() ? 付费项话 : null;
}

/** 分配侧：只留「接收」；周末、节假日当开（不挡），无请假、无点亮 / 点灭 */
export const 标准版分配上下文 = (c: 停表上下文): 停表上下文 => ({ ...c, 设置: { 接收: c.设置.接收, 夜间: false, 周末: true, 节假日: true, 请假: false }, 请假: [], 日例外: {} });
/** 计时侧：旧口径——夜里、周末、节假日都停，只保留「接收」 */
export const 标准版计时上下文 = (c: 停表上下文): 停表上下文 => ({ ...c, 设置: { 接收: c.设置.接收, 夜间: false, 周末: false, 节假日: false, 请假: false }, 请假: [], 日例外: {} });

/**
 * 付费开关切换不回溯（T-0423 续，总控口径 B）：在途钟只从切换那一刻往后按新档位算，切换前已走的分钟按当时的档位保留。
 * 档位变化记成一张只追加的表（Setting 一格 JSON：[{ 从: 毫秒 | null（第一格 = 一直有效）, 付费 }]）；
 * 切换由各读口（读停表版本、超时转扫一遍开头、总开关打开）顺手发现并记下，记的是「发现那一刻」（注入时钟），误差 = 扫描间隔（和管理员暂停的兜底同口径）。
 * 开关来源有授权文件和库里的值两路，没法在一处拦住，所以用「读到的现状和最后一格比」这种办法，不依赖谁改的。
 */
export const 档位记key = "enterprise.receive_tier.log";
export type 档记 = { 从: number; 付费: boolean };
const 解档 = (v: unknown): 档记[] => {
  if (!Array.isArray(v)) return [];
  const 出: 档记[] = [];
  for (const x of v) {
    const o = x as { 从?: unknown; 付费?: unknown } | null;
    if (!o || typeof o.付费 !== "boolean") continue;
    出.push({ 从: typeof o.从 === "number" && Number.isFinite(o.从) ? o.从 : -Infinity, 付费: o.付费 });
  }
  return 出;
};
const 存档 = (们: readonly 档记[]): string => JSON.stringify(们.map((a) => ({ 从: Number.isFinite(a.从) ? a.从 : null, 付费: a.付费 })));
export async function 读档位们(): Promise<档记[]> {
  const v = await getSetting<unknown>(档位记key);
  return 解档(typeof v === "string" ? (() => { try { return JSON.parse(v); } catch { return null; } })() : v);
}
/** 现状和最后一格不一样就追加一格（生效时刻 = max(现在, 最后一格 + 1 毫秒)）；一格都没有 = 记成「一直是现状」。返回档位表 */
export async function 记档位(现在: Date): Promise<档记[]> {
  const 付费 = 接收日历开着();
  const 现有 = await 读档位们();
  if (现有.length && 现有[现有.length - 1]!.付费 === 付费) return 现有;
  const 出 = await 查完再写(async (tx) => {
    const 行 = await tx.setting.findUnique({ where: { key: 档位记key } });
    let 们: 档记[] = [];
    try { 们 = 解档(行 ? JSON.parse(行.value) : []); } catch { /* 坏了当空 */ }
    if (!们.length) 们 = [{ 从: -Infinity, 付费 }];
    else if (们[们.length - 1]!.付费 !== 付费) 们 = [...们, { 从: Math.max(现在.getTime(), 们[们.length - 1]!.从 + 1), 付费 }];
    else return 们;
    const value = 存档(们);
    await tx.setting.upsert({ where: { key: 档位记key }, update: { value }, create: { key: 档位记key, value } });
    return 们;
  });
  invalidateSettingsCache();
  return 出;
}
/**
 * 版本表按档位分段：每一段用「那一刻」的那份设置，再按「那一刻」的档位收窄（标准版 = 旧口径，付费 = 本人存的）。
 * 档位表空 = 没记过，整段按 现状 算（只在没经过 记档位 的纯函数用例里出现）。
 */
export function 按档分段(们: readonly 版本[], 档们: readonly 档记[], 现状付费: boolean): 版本[] {
  const 版at = (ms: number) => { let 用 = 们[0]!; for (const v of 们) if (v.从 <= ms) 用 = v; return 用; };
  const 档at = (ms: number): boolean => { let 用 = 档们.length ? 档们[0]!.付费 : 现状付费; for (const a of 档们) if (a.从 <= ms) 用 = a.付费; return 用; };
  const 点 = [...new Set([-Infinity, ...们.map((v) => v.从), ...档们.map((a) => a.从)])].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return 点.map((t) => {
    const v = 版at(t);
    return { 从: t, 上下文: 档at(t) ? v.上下文 : 标准版计时上下文(v.上下文) };
  });
}
