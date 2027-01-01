/**
 * 字数不够的沟通交 AI 看意思（T-1384）：开关的启用时刻。只有启用时刻以后写入的沟通才送 AI、才放行。
 */
import { prisma } from "@/lib/prisma";
import { invalidateSettingsCache } from "@/lib/settings";
import { 规则 } from "@/lib/biz-core/rules-table";
import { 短句起键 } from "@/lib/biz-core/short-judge-keys";

/** 开关从关拨到开：时刻和开关同一个事务写（时刻先写；写不进去整个回滚，开关仍关）。每次从关拨到开都换成这一次的时刻 */
export async function 打开短句送AI(现在: Date): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const 起 = JSON.stringify(现在.toISOString());
    await tx.setting.upsert({ where: { key: 短句起键 }, update: { value: 起 }, create: { key: 短句起键, value: 起 } });
    await tx.setting.upsert({ where: { key: 规则.短句AI看意思.key }, update: { value: "true" }, create: { key: 规则.短句AI看意思.key, value: "true" } });
  }, { maxWait: 15_000, timeout: 20_000 });
  invalidateSettingsCache();
}
