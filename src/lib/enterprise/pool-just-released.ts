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
import { 项目在公海 } from "@/lib/project-core/pool-cond";
import { 客户显名, 显名列 } from "@/lib/biz-core/customer-title";
import { 是系统管理员, 能分配线索, 能管公海, 能转让客户 } from "@/lib/biz-core/permissions";
import { 回避豁免 } from "@/lib/biz-core/pool-owner";
import { 权限组织 } from "@/lib/biz-core/org";
import { 公海别线的, 公海按线拦 } from "@/lib/biz-core/pool-line-guard";
import { 公海按线开着 } from "@/lib/pool-by-line-switch";
import { 回避的公海客户, 回避的公海项目 } from "./pool-assign-avoid";
import { 冷却挡 } from "@/lib/biz-core/return-cooldown";
import { 客户冷却表, 读冷却设置, 项目收回事件们 } from "@/lib/biz-core/return-cooldown-db";

const 最多写几位 = 10;

type 公海项目行 = { id: string; bizLine: string | null; customerId: string };
/** 公海里别线的项目（「公海按业务线」开着才收）：项目标了业务线按项目的，没标按客户的；判法同客户那道 公海按线拦 */
async function 别线公海项目(me: SessionUser, org: Awaited<ReturnType<typeof 权限组织>>, 池: 公海项目行[]): Promise<Set<string>> {
  if (!池.length || !(await 公海按线开着())) return new Set();
  const 标了 = (p: 公海项目行) => !!p.bizLine;
  const 别 = await 公海别线的(prisma, me, org, { 项目: 池.filter(标了).map((p) => p.id), 客户: 池.filter((p) => !标了(p)).map((p) => p.customerId) });
  const 别客 = new Set(别.客户.map((c) => c.id));
  return new Set([...别.项目.map((p) => p.id), ...池.filter((p) => !标了(p) && 别客.has(p.customerId)).map((p) => p.id)]);
}

/**
 * 人 id → 「甲、乙」；没有人刚放回过 = 空对象。
 * 换人 = 转让 / 线索指派的名单（T-1330）：对象不限在公海，客户按 能转让客户、项目按能不能分配线索（或能管公海）认人。
 * 换人里公海的客户照样过按线拦和本人回避；负责人本人转自己的客户（不是能分配的人）只回「谁不能选」（值是空串），不带放回过哪位。
 * 已取客户 = 客户页手里那一行（只给换人用），给了就不再查客户
 * 原负责人本人不给看（E-928「照旧看不到」）：自己名下收回过的对象整个跳过；回避豁免的管理员照看
 */
export async function 刚放回过(me: SessionUser, 客户ids: string[], 项目ids: string[], 现在: Date = new Date(), 换人 = false, 已取客户?: { id: string; salesOwnerId: string; pool: { customerId: string } | null }[]): Promise<Record<string, string>> {
  if (!能力("customer-pool") || (!客户ids.length && !项目ids.length)) return {};
  const org = await 权限组织();
  if (!换人 && (!能管公海(me, org) || (await 公海按线拦(prisma, me, org, { 客户: 客户ids, 项目: 项目ids }, "分配")))) return {};
  if (换人 && !能管公海(me, org) && !能分配线索(me, org)) 项目ids = [];
  const [避客, 避项] = 换人 ? [new Set<string>(), new Map<string, string>()] : await Promise.all([回避的公海客户(me, 客户ids), 回避的公海项目(me, 项目ids)]);
  const [客户们, 项目们] = await 看全部(() => Promise.all([
    换人 && 已取客户 ? 已取客户 : 分段查(客户ids.filter((x) => !避客.has(x)), (段) => prisma.customer.findMany({ where: { id: { in: 段 }, ...(换人 ? {} : { pool: { isNot: null } }) }, select: { id: true, salesOwnerId: true, pool: { select: { customerId: true } } } }), { 每段: 400 }),
    分段查(项目ids.filter((x) => !避项.has(x)), (段) => prisma.project.findMany({ where: { AND: [{ id: { in: 段 } }, ...(换人 ? [] : [项目在公海])] }, select: { id: true, ownerId: true, customerId: true, bizLine: true, pooledAt: true, customer: { select: { salesOwnerId: true, pool: { select: { customerId: true } } } } } }), { 每段: 400 }),
  ]));
  const 能换的客户 = 换人 ? 客户们.filter((c) => 能转让客户(me, { salesOwnerId: c.salesOwnerId, 在公海: !!c.pool }, org)) : 客户们;
  // 换人里在公海的：和「公海」那条同一道按线拦、回避
  let 能换 = 能换的客户;
  if (换人) {
    const 池 = 能换.filter((c) => c.pool).map((c) => c.id);
    if (await 公海按线拦(prisma, me, org, { 客户: 池 }, "分配")) return {};
    const 避 = await 回避的公海客户(me, 池);
    能换 = 能换.filter((c) => !避.has(c.id));
  }
  // 是谁放回的只给能分配的人和上级看：负责人本人转自己的这几位不带
  const 能细看 = 能管公海(me, org) || 能分配线索(me, org) || 是系统管理员(me, org);
  const 藏 = new Set(换人 && !能细看 ? 能换.filter((c) => c.salesOwnerId === me.id).map((c) => c.id) : []);
  const 设置 = await 读冷却设置();
  const 豁免 = await 回避豁免(me);
  const 人的客户 = new Map<string, Set<string>>();
  /** 收回过的 = 含现任的全部名单（认原负责人本人用） */
  const 记 = (收回过的: ReadonlySet<string>, 人们: Iterable<string>, 客户id: string) => {
    if (收回过的.has(me.id) && !豁免) return;
    for (const 人 of 人们) 人的客户.set(人, (人的客户.get(人) ?? new Set<string>()).add(客户id));
  };
  const 客冷 = await 客户冷却表([...能换.map((c) => c.id), ...项目们.map((p) => p.customerId)], 现在, prisma, 设置, true);
  // 现任负责人不算换人（同服务端）
  const 除 = (人们: Iterable<string>, 现任: string | null) => new Set([...人们].filter((人) => 人 !== 现任));
  for (const c of 能换) {
    const 客 = new Set(客冷.get(c.id));
    记(客, 换人 ? 除(客, c.salesOwnerId) : 客, c.id);
  }
  // 公海里的项目同客户按线拦，过不了的整条不回
  const 别项 = await 别线公海项目(me, org, 项目们.filter((p) => p.pooledAt || p.customer.pool));
  const 能看项目 = 项目们.filter((p) => !别项.has(p.id));
  const 项事 = await 项目收回事件们(prisma, 能看项目.map((p) => p.id));
  for (const p of 能看项目) {
    const 事件 = 项事.get(p.id) ?? [];
    const 项冷 = [...new Set(事件.map((e) => e.人))].filter((人) => 冷却挡({ 类: "项目", 事件, 经上级: true }, 人, 现在, 设置));
    记(new Set([...(客冷.get(p.customerId) ?? []), ...项冷]), new Set([...除(客冷.get(p.customerId) ?? [], p.customer.salesOwnerId), ...(换人 ? 除(项冷, p.ownerId) : 项冷)]), p.customerId);
  }
  const 要名 = [...new Set([...人的客户.values()].flatMap((s) => [...s]))].filter((id) => !藏.has(id));
  const 名 = new Map((await 看全部(() => 分段查(要名, (段) => prisma.customer.findMany({ where: { id: { in: 段 } }, select: 显名列 }), { 每段: 400 }))).map((c) => [c.id, 号码型名打码(客户显名(c))]));
  return Object.fromEntries([...人的客户].map(([人, ids]) => {
    const 们 = [...ids].filter((id) => !藏.has(id)).map((id) => 名.get(id) ?? "（已删除）");
    return [人, `${们.slice(0, 最多写几位).join("、")}${们.length > 最多写几位 ? `等 ${们.length} 位` : ""}`];
  }));
}
