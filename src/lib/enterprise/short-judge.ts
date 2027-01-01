/**
 * 字数不够的沟通交 AI 看意思（T-1384）：开关的启用时刻。只有启用时刻以后写入的沟通才送 AI、才放行。
 */
import { prisma } from "@/lib/prisma";
import { invalidateSettingsCache } from "@/lib/settings";
import { 规则, 开关值开着 } from "@/lib/biz-core/rules-table";

export const 短句起键 = "enterprise.short_judge.since";

/** 判定词表要读的两行：开关、启用时刻 */
export const 短句键们: readonly string[] = [规则.短句AI看意思.key, 短句起键];

/** 开关开着且有启用时刻，才在词表上挂 短句送AI 和 短句起（不可枚举）；时刻没存 / 存坏了照关着算 */
export function 挂短句(表: object, 行们: readonly { key: string; value: string }[]): void {
  const [开, 时] = 短句键们.map((键) => 行们.find((x) => x.key === 键)?.value);
  if (!开关值开着(开) || !时) return;
  let 起: Date;
  try { 起 = new Date(JSON.parse(时) ?? NaN); } catch { return; }
  if (Number.isNaN(起.getTime())) return;
  Object.defineProperties(表, { 短句送AI: { value: true }, 短句起: { value: 起 } });
}

/** 开关从关拨到开：时刻和开关同一个事务写（时刻先写；写不进去整个回滚，开关仍关）。每次从关拨到开都换成这一次的时刻 */
export async function 打开短句送AI(现在: Date): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const 起 = JSON.stringify(现在.toISOString());
    await tx.setting.upsert({ where: { key: 短句起键 }, update: { value: 起 }, create: { key: 短句起键, value: 起 } });
    await tx.setting.upsert({ where: { key: 规则.短句AI看意思.key }, update: { value: "true" }, create: { key: 规则.短句AI看意思.key, value: "true" } });
  }, { maxWait: 15_000, timeout: 20_000 });
  invalidateSettingsCache();
}
