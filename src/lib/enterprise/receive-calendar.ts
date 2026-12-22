/**
 * 接收设置的读侧（T-0423 后半，Even E-1141 / E-1144 / E-1416）：设置页的接收日历、首页「接收状态」小框共用这一份。
 * 月历：按天给出日类型（工作日 / 周末 / 节假日）、这天接不接收（日规则：总开关 > 请假 > 点亮点灭 > 日类型）、有没有点亮点灭、是不是请假日。
 * 状态：首页只读一句（「正常接收线索 · 夜间 22:00–08:30 免打扰」），点进设置。只有按人停表总开关开着才画；关着 = 不出现，行为照旧。
 * 标准版（付费开关 receive-calendar 没开）只有「接收」一个开关，状态里也只说开 / 关，不提请假、休息日。
 * 日期全按北京日，「今天」由调用方注入。
 */
import { prisma } from "@/lib/prisma";
import { 北京日, 下一天, 读免打扰 } from "./cn-workday";
import { 读停表上下文, 真日历, 停表开着 } from "./stop-clock-settings";
import { 这天接收, type 日类型, type 停表设置 } from "./stop-clock-engine";
import { 接收日历开着 } from "./receive-tier";
import { 管理员暂停种of } from "./receive-pause";

export type 月历天 = { 日: string; 周: number; 类: 日类型; 接收: boolean; 点: "亮" | "灭" | null; 请假: boolean };
export type 月历 = {
  月: string; 天们: 月历天[]; 请假段们: Array<{ id: string; 起: string; 止: string }>;
  设置: 停表设置; 夜里: string | null; 今天: string;
};

const 小时话 = (h: number) => `${String(Math.floor(h)).padStart(2, "0")}:${h % 1 ? "30" : "00"}`;
/** 免打扰的起止写成「22:00–08:30」；免打扰关着 = null */
export function 夜里话(): string | null {
  const m = 读免打扰();
  return m.开着 ? `${小时话(m.起)}–${小时话(m.止)}` : null;
}
const 月格式 = /^\d{4}-(0[1-9]|1[0-2])$/;
const 周of = (日: string) => new Date(Date.UTC(+日.slice(0, 4), +日.slice(5, 7) - 1, +日.slice(8, 10))).getUTCDay();

/** 一个人一个月的日历（调用方先确认付费开着；这里不判档位，读的是他自己存的设置） */
export async function 读月历(userId: string, 月: string, 现在: Date): Promise<月历 | null> {
  if (!月格式.test(月)) return null;
  const c = await 读停表上下文(userId);
  const 段们 = await prisma.entReceiveLeave.findMany({ where: { userId }, orderBy: { startDay: "asc" }, select: { id: true, startDay: true, endDay: true } });
  const 天们: 月历天[] = [];
  for (let 日 = `${月}-01`; 日.startsWith(月); 日 = 下一天(日)) {
    const 类 = c.日历.日类型(日);
    天们.push({
      日, 周: 周of(日), 类, 接收: 这天接收(日, c),
      点: 类 === "工作日" || c.日例外[日] === undefined ? null : c.日例外[日] ? "亮" : "灭",
      请假: c.请假.some((x) => x.起 <= 日 && 日 <= x.止),
    });
  }
  return { 月, 天们, 请假段们: 段们.map((r) => ({ id: r.id, 起: r.startDay, 止: r.endDay })), 设置: c.设置, 夜里: 夜里话(), 今天: 北京日(现在) };
}

export type 接收状态 = { 语气: "ok" | "warn" | "err"; 短: string; 全: string };
/** 纯函数：首页那一句。入参都是事实，不读库不读钟 */
export function 接收状态话(a: { 付费: boolean; 接收: boolean; 暂停: boolean; 今天接收: boolean; 今天请假: boolean; 夜间接收: boolean; 夜里: string | null }): 接收状态 {
  const 夜话 = a.付费 && a.夜间接收 ? "夜间也接收" : a.夜里 ? `夜间 ${a.夜里} 免打扰` : "";
  const 加夜 = (s: string) => (夜话 ? `${s} · ${夜话}` : s);
  if (a.暂停) return { 语气: "err", 短: "接收已暂停", 全: "管理员暂停了你的接收，暂停期间不分配新线索；恢复需要上级或系统管理员确认" };
  if (!a.接收) return { 语气: "warn", 短: "已关闭接收新线索", 全: "系统不会把新线索分给你，计时也暂停；到「设置 → 个人资料 → 接收设置」打开" };
  if (a.付费 && a.今天请假) return { 语气: "warn", 短: "请假中 · 暂不接收", 全: "你设了今天请假，期间不分配新线索、计时暂停；到「设置 → 个人资料 → 接收设置」改" };
  if (a.付费 && !a.今天接收) return { 语气: "warn", 短: "今天不接收线索", 全: "今天（周末 / 节假日）的接收是关着的，不分配新线索、计时暂停；到「设置 → 个人资料 → 接收设置」改" };
  return { 语气: "ok", 短: 加夜("正常接收线索"), 全: "新线索照常分给你，计时、提醒照常走；到「设置 → 个人资料 → 接收设置」查看" };
}

/** 首页状态：总开关没开 / 不能接收线索的人 = null（不画）。调用方先过企业版、能当负责人 */
export async function 我的接收状态(userId: string, 现在: Date): Promise<接收状态 | null> {
  if (!(await 停表开着())) return null;
  const 付费 = 接收日历开着();
  const c = await 读停表上下文(userId);
  const 日 = 北京日(现在);
  const 暂停 = (await 管理员暂停种of(userId, 现在)) !== null;
  return 接收状态话({
    付费, 接收: c.设置.接收, 暂停,
    今天接收: 这天接收(日, c), 今天请假: !c.设置.请假 && c.请假.some((x) => x.起 <= 日 && 日 <= x.止),
    夜间接收: c.设置.夜间, 夜里: 夜里话(),
  });
}
