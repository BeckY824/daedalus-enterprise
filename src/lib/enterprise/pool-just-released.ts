/**
 * 公海分配选人框（T-1269）：这几位客户 / 项目里，谁名下刚收回过哪几位客户（自己放回、上级代放、系统收回都算，还在冷却期内的），名单上写「刚从 TA 名下收回：…」。
 * 只提示不改规则：拦不拦仍由分配入口判。客户名只给能分配公海的人、只给仍在公海里的，按线拦和本人回避的照旧挡，免得传编号套名字。
 * 查库按客户、项目各批量一次，不逐人逐位查。
 */
import type { SessionUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { 能力 } from "@/lib/capability";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 号码型名打码 } from "@/lib/pool-phone-mask";
import { 项目在公海 } from "@/lib/project/pool-cond";
import { 客户显名, 显名列 } from "./customer-title";
import { 能管公海 } from "./permissions";
import { 权限组织 } from "./org";
import { 公海按线拦 } from "./pool-line-guard";
import { 回避的公海客户, 回避的公海项目 } from "./pool-assign-avoid";
import { 冷却挡 } from "./return-cooldown";
import { 客户冷却表, 读冷却设置, 项目收回事件们 } from "./return-cooldown-db";

const 最多写几位 = 10;

/** 人 id → 「甲、乙」；没有人刚放回过 = 空对象 */
export async function 刚放回过(me: SessionUser, 客户ids: string[], 项目ids: string[], 现在: Date = new Date()): Promise<Record<string, string>> {
  if (!能力("customer-pool") || (!客户ids.length && !项目ids.length)) return {};
  const org = await 权限组织();
  if (!能管公海(me, org) || (await 公海按线拦(prisma, me, org, { 客户: 客户ids, 项目: 项目ids }, "分配"))) return {};
  const [避客, 避项] = await Promise.all([回避的公海客户(me, 客户ids), 回避的公海项目(me, 项目ids)]);
  const [客户们, 项目们] = await 看全部(() => Promise.all([
    分段查(客户ids.filter((x) => !避客.has(x)), (段) => prisma.customer.findMany({ where: { id: { in: 段 }, pool: { isNot: null } }, select: { id: true } }), { 每段: 400 }),
    分段查(项目ids.filter((x) => !避项.has(x)), (段) => prisma.project.findMany({ where: { AND: [{ id: { in: 段 } }, 项目在公海] }, select: { id: true, customerId: true, customer: { select: { salesOwnerId: true } } } }), { 每段: 400 }),
  ]));
  const 设置 = await 读冷却设置();
  const 人的客户 = new Map<string, Set<string>>();
  const 记 = (人: string, 客户id: string) => 人的客户.set(人, (人的客户.get(人) ?? new Set<string>()).add(客户id));
  const 客冷 = await 客户冷却表([...客户们.map((c) => c.id), ...项目们.map((p) => p.customerId)], 现在, prisma, 设置, true);
  for (const { id } of 客户们) for (const 人 of 客冷.get(id) ?? []) 记(人, id);
  const 项事 = await 项目收回事件们(prisma, 项目们.map((p) => p.id));
  for (const p of 项目们) {
    for (const 人 of 客冷.get(p.customerId) ?? []) if (人 !== p.customer.salesOwnerId) 记(人, p.customerId);
    const 事件 = 项事.get(p.id) ?? [];
    for (const 人 of new Set(事件.map((e) => e.人))) if (冷却挡({ 类: "项目", 事件, 经上级: true }, 人, 现在, 设置)) 记(人, p.customerId);
  }
  const 要名 = [...new Set([...人的客户.values()].flatMap((s) => [...s]))];
  const 名 = new Map((await 看全部(() => 分段查(要名, (段) => prisma.customer.findMany({ where: { id: { in: 段 } }, select: 显名列 }), { 每段: 400 }))).map((c) => [c.id, 号码型名打码(客户显名(c))]));
  return Object.fromEntries([...人的客户].map(([人, ids]) => {
    const 们 = [...ids].map((id) => 名.get(id) ?? "（已删除）");
    return [人, `${们.slice(0, 最多写几位).join("、")}${们.length > 最多写几位 ? `等 ${们.length} 位` : ""}`];
  }));
}
