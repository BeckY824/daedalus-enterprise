/**
 * 改免打扰（时段或开关）时，把换下来的那一份和换的时刻记进 Setting（旧免打扰key），给改之前就在计时的线索用（quiet-hours.ts 在途算）。
 * 和改设置同一个事务写：记不下来就不改。只留最近 旧免打扰最多 次，不按日子过期。
 */
import type { Prisma } from "@/generated/prisma";
import { 查完再写 } from "@/lib/check-then-write";
import { invalidateSettingsCache } from "@/lib/settings";
import { 接收现在 } from "./receive-clock";
import { 免打扰key, 免打扰开关key, 旧免打扰key, 旧免打扰最多, 规整免打扰, 认旧免打扰 } from "./quiet-hours";

/** 事务里、写新值之前调：把库里现在这一份记成「到此刻为止」 */
export async function 记下旧免打扰(tx: Prisma.TransactionClient): Promise<void> {
  const 行 = new Map((await tx.setting.findMany({ where: { key: { in: [免打扰key, 免打扰开关key, 旧免打扰key] } }, select: { key: true, value: true } })).map((r) => [r.key, r.value]));
  const 读 = (key: string): unknown => { try { return JSON.parse(行.get(key) ?? "null"); } catch { return null; } };
  const 们 = [...认旧免打扰(读(旧免打扰key)), { ...规整免打扰(读(免打扰key), 读(免打扰开关key)), 改于: 接收现在().getTime() }].slice(-旧免打扰最多);
  const value = JSON.stringify(们);
  await tx.setting.upsert({ where: { key: 旧免打扰key }, update: { value }, create: { key: 旧免打扰key, value } });
}

/** 拨「免打扰」开关（设规则 调）：真的变了才记旧的 */
export async function 拨免打扰开关(on: boolean): Promise<void> {
  await 查完再写(async (tx) => {
    const 原 = (await tx.setting.findUnique({ where: { key: 免打扰开关key }, select: { value: true } }))?.value;
    if ((原 !== "false") !== on) await 记下旧免打扰(tx);
    const value = JSON.stringify(on);
    await tx.setting.upsert({ where: { key: 免打扰开关key }, update: { value }, create: { key: 免打扰开关key, value } });
  });
  invalidateSettingsCache();
}
