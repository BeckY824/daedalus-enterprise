/** 消息联动接线用例：种一条相关、一条不相干的未读消息，办完看哪条读了 */
import { defaultClient as raw } from "@/lib/prisma";

export async function 种消息(userId: string, ...keys: string[]) {
  // 业务流程可能已经发过同键的真消息：改回未读即可
  for (const dedupeKey of keys) await raw.entNotice.upsert({ where: { userId_dedupeKey: { userId, dedupeKey } }, create: { userId, kind: "邀请", title: "测试消息", dedupeKey }, update: { readAt: null } });
}
/** 按给的顺序回「读了没有」 */
export async function 读了(...keys: string[]): Promise<boolean[]> {
  const 行 = await raw.entNotice.findMany({ where: { dedupeKey: { in: keys } }, select: { dedupeKey: true, readAt: true } });
  return keys.map((k) => !!行.find((r) => r.dedupeKey === k)?.readAt);
}
