/**
 * 首次跟进钟「周末、节假日也接收的人，白天照常计时」（1213A-69；Even E-1244 回「二｜选 A」）。
 *
 * 规则：接收设置里「周末、节假日也接收」开着的人，休息日（周末、法定放假、公司自定放假；调休上班算工作日）8:30–22:00（夜里时段 = 免打扰设定）
 * 照常计时：30 分钟提醒、60 分钟再提醒、90 分钟收回、15 分钟未读抄送上级都照走；夜里照旧不计。没开的人整天照旧不计。
 * 只管首次跟进这一条链（reply-overdue.ts 的 首条* 那一组，按分配 / 自建 / 自领 / 历史起算 / 驳回重计）；其余的钟（约了回复时间的链、线索验证、
 * 重复咨询验证、待确认移交、回收等）一律不动。
 *
 * 总开关（组织规则「周末白天计时」，rules-table.ts，默认关）：上线前要先告诉 Even、先通知全员，再由系统管理员单独打开。关着 = 全部照旧。
 *
 * 不一打开就把积压的一起收回（持久记录，不写死日期）：
 *   - 总开关从关拨到开，记 起（Setting enterprise.weekend_clock.since = 那一刻，ISO）；没有这一行时开着的第一遍扫记成那一刻；
 *   - 每人再有一个「开于」（receive-self.ts 存本人接收时，从不接收翻到接收的那一刻），个人下限 = max(起, 开于)；
 *   - 一条链的钟（reply-overdue.ts 首条口径）：还没发过任何提醒、起点早于下限的，从下限起算（不回头补）；已经发过提醒的、最近一步早于下限的，
 *     这一位剩下的步照旧按休息日不计走（链换人、重新计时后才按新口径），所以上线那一刻不会有「积压的一起收回」。
 * 判断「照常」每次现算（总开关 + 本人当前的接收设置），所以中途开关翻来翻去、接手人没开，都按那一刻他自己的设置走。
 */
import { getSetting, setSetting, invalidateSettingsCache } from "@/lib/settings";
import { prisma } from "@/lib/prisma";
import { 规则, 规则开着 } from "@/lib/biz-core/rules";
import { 认一人, 读本人接收表, 周末开于key } from "./receive-self";

export const 周末钟起key = "enterprise.weekend_clock.since";

export type 周末钟 = {
  开着: boolean;
  /** 总开关打开的那一刻（没记到 = 读的那一刻） */
  起: Date;
  接收表: Record<string, unknown>;
  人开于: Record<string, unknown>;
};

const 读时刻 = (v: unknown): Date | null => {
  const t = typeof v === "string" ? new Date(v) : null;
  return t && !Number.isNaN(t.getTime()) ? t : null;
};

/** 关着的钟（团队版、测试里不想带周末钟的调用方用） */
export const 关着的周末钟 = (现在: Date): 周末钟 => ({ 开着: false, 起: 现在, 接收表: {}, 人开于: {} });

/**
 * 读一份周末钟（一遍扫描读一次）。写 = true（只有超时转扫一遍传）：开着、库里没有起这一行时记成现在；
 * 值坏了不覆盖（只当现在），和 超时转生效时刻 同一做法。不写 = 只读（首页、盘点、提示用）
 */
export async function 读周末钟(现在: Date, 写 = false): Promise<周末钟> {
  if (!(await 规则开着("周末白天计时"))) return 关着的周末钟(现在);
  let 起 = 读时刻(await getSetting<unknown>(周末钟起key));
  if (!起) {
    起 = 现在;
    if (写 && !(await prisma.setting.findUnique({ where: { key: 周末钟起key }, select: { key: true } }))) await setSetting(周末钟起key, 现在.toISOString());
  }
  const 接收表 = await 读本人接收表();
  const 开于 = await getSetting<unknown>(周末开于key);
  const 人开于 = 开于 && typeof 开于 === "object" && !Array.isArray(开于) ? (开于 as Record<string, unknown>) : {};
  return { 开着: true, 起, 接收表, 人开于 };
}

/**
 * 总开关从关拨到开：起点和开关在同一个事务里写（起点先写；写不进去整个回滚，开关仍关，调用方提示「没打开」）。
 * 每次从关拨到开都重写起点 = 那一刻，不沿用上一轮开过的旧起点（周六提醒过后关、周日重开，不会把上一轮的链当场收回）
 */
export async function 打开周末钟(现在: Date): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const 起 = JSON.stringify(现在.toISOString());
    await tx.setting.upsert({ where: { key: 周末钟起key }, update: { value: 起 }, create: { key: 周末钟起key, value: 起 } });
    await tx.setting.upsert({ where: { key: 规则.周末白天计时.key }, update: { value: "true" }, create: { key: 规则.周末白天计时.key, value: "true" } });
  }, { maxWait: 15_000, timeout: 20_000 });
  invalidateSettingsCache();
}

/** 只写起点（不动开关；出错抛出，不吞）。测试和造数用 */
export async function 记周末钟起(现在: Date): Promise<void> {
  await setSetting(周末钟起key, 现在.toISOString());
}

/** 纯函数：这个人此刻要不要按「休息日也计时」算，以及个人下限；钟没开 / 他关了接收或周末假日接收 = 不 */
export function 他休息日照常(钟: 周末钟 | null | undefined, 人: string): { 照常: boolean; 下限: Date } | null {
  if (!钟?.开着) return null;
  const 设 = 认一人(钟.接收表[人]);
  if (!设.接收 || !设.周末假日接收) return null;
  const 开于 = 读时刻(钟.人开于[人]);
  return { 照常: true, 下限: 开于 && 开于.getTime() > 钟.起.getTime() ? 开于 : 钟.起 };
}
