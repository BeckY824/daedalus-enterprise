/**
 * 一笔客户转让里少掉的几位（T-1226）：等确认期间被别人交接走、直接转走的会从名单里去掉，编号记进这笔的 counts.去掉；
 * 换了负责人、进了公海的还在名单里、确认时跳过。回执和通知按看的人打码写到名字。
 */
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 客户显名, 显名列 } from "@/lib/biz-core/customer-title";
import { 名字打码器 } from "@/lib/biz-core/name-mask";
import { 公海名打码 } from "@/lib/biz-core/phone-mask";

/** 一句里最多点这么多位的名 */
const 点几位 = 10;

export function 去掉过的(counts: string): string[] {
  try {
    const v = (JSON.parse(counts) as { 去掉?: unknown }).去掉;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/** 这几位的名字（前 10 位，按看的人打码）；删掉了的读不到。要在 看全部 外调：认人按当下请求 */
export async function 客户名单(ids: readonly string[], 看的人: string): Promise<string[]> {
  const 前 = ids.slice(0, 点几位);
  if (!前.length) return [];
  const 打 = await 名字打码器(看的人);
  const 行 = await 看全部(() => 分段查([...前], (段) => prisma.customer.findMany({ where: { id: { in: 段 } }, select: { ...显名列, pool: { select: { customerId: true } } } })));
  const 名 = new Map(行.map((c) => [c.id, 打.名(公海名打码(客户显名(c), !!c.pool), c.id)]));
  return 前.flatMap((id) => (名.has(id) ? [名.get(id)!] : []));
}

/** 「甲、乙」/「甲、乙 等 12 位」；一个名字都读不到 = 空 */
export async function 点名客户(ids: readonly string[], 看的人: string): Promise<string> {
  const 名 = await 客户名单(ids, 看的人);
  return 名.length ? `${名.join("、")}${ids.length > 点几位 ? ` 等 ${ids.length} 位` : ""}` : "";
}

/** 原来这笔的几位比真转成的多：回执写清少转了哪几位（T-1226）。读名字出错只记日志（客户已经转成了） */
export async function 少转了(看的人: string, 原来: readonly string[], 转成了: readonly string[]): Promise<{ 说?: string; 现名单?: string[] }> {
  const 转 = new Set(转成了);
  const 全 = [...new Set(原来)];
  const 少 = 全.filter((id) => !转.has(id));
  if (!少.length) return {};
  try {
    const 名 = await 点名客户(少, 看的人);
    return { 说: `原来这笔是 ${全.length} 位客户，少转了 ${少.length} 位${名 ? `：${名}` : ""}（已改由别人交接、换了负责人或进了公海）`, 现名单: await 客户名单(转成了, 看的人) };
  } catch (e) {
    console.error("[确认交接] 取少转名单失败（只记日志）", e);
    return { 说: `原来这笔是 ${全.length} 位客户，少转了 ${少.length} 位` };
  }
}
