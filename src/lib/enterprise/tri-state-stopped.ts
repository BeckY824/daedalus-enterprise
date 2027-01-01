/**
 * 停用负责人的三态提醒发给谁（T-0898）：每日提醒、撤销驻场暂缓「填错了」两处同一套。
 *   - 先按原来的级别找人（tri-state-people.ts），打不开这位客户的去掉（条线总管理常打不开没有直属上级的停用账号名下的），不把客户名发给他
 *   - 一位都不剩：发系统管理员
 * 打不打得开走带限定的客户端按他的身份查（同 notice-sources.ts 看得到这些项目），查不成按打不开算
 */
import { prisma } from "@/lib/prisma";
import { 照限定 } from "@/lib/team-scope";
import type { 组织 } from "@/lib/biz-core/org";
import { 分段查 } from "@/lib/biz-core/chunk-400";
import { 系统管理员们 } from "@/lib/biz-core/tri-state-people";

async function 打得开的(userId: string, ids: readonly string[]): Promise<Set<string>> {
  try {
    const { 以谁的身份 } = await import("@/lib/biz-core/visibility");
    const 行 = await 照限定(() => 以谁的身份(userId, () => 分段查([...ids], (段) => prisma.customer.findMany({ where: { id: { in: 段 } }, select: { id: true } }))));
    return new Set(行.map((x) => x.id));
  } catch (e) {
    console.warn("[三态提醒] 客户可见没判成，按打不开算：", e instanceof Error ? e.message : e);
    return new Set();
  }
}

/** 停用负责人名下的客户 → 真正收提醒的人：原定的人里打得开的；没有就系统管理员 */
export async function 停用收件人(org: 组织, 们: readonly { id: string; 人们: readonly string[] }[]): Promise<Map<string, string[]>> {
  const 按人 = new Map<string, string[]>();
  for (const x of 们) for (const u of x.人们) 按人.set(u, [...(按人.get(u) ?? []), x.id]);
  const 开 = new Map<string, Set<string>>();
  for (const [u, ids] of 按人) 开.set(u, await 打得开的(u, ids));
  return new Map(们.map((x) => {
    const 留 = x.人们.filter((u) => 开.get(u)?.has(x.id));
    return [x.id, 留.length ? 留 : 系统管理员们(org)];
  }));
}

/** 这几位里谁能给这位停用的人办离职交接（同离职交接看板的 能交接） */
export async function 能办交接的(停用者: string, 人们: Iterable<string>): Promise<Set<string>> {
  const { 能交接 } = await import("./offboard-handover");
  const 出 = new Set<string>();
  for (const u of new Set(人们)) if (await 能交接({ id: u, role: "" }, 停用者)) 出.add(u);
  return 出;
}
