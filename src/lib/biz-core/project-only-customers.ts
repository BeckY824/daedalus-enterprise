/** 只负责项目的人看得到的客户（机制总表 P-看-10 / P-看-13）：一份独立的「仅项目」集合，不扩大限定层；筛选口径在 enterprise/project-only-customers.ts */
import { 读离职交接批, 带交接痕 } from "@/lib/biz-core/offboard-trace";
import { cache } from "react";
import { prisma, defaultClient } from "@/lib/prisma";
import { 看全部, 限定的我 } from "@/lib/team-scope";
import { 看得到的客户 } from "@/lib/biz-core/visible-customers";
import { 企业版只用项目 } from "@/lib/biz-core/project-only";
import { 权限组织 } from "@/lib/biz-core/org";
import { 创建人只读看, 能看项目, 权限项目选, 带已加入, type 谁 } from "@/lib/biz-core/permissions";
import { 市场进不了详情的, 读市场身份 } from "@/lib/biz-core/market-detail-db";

/** 一次请求一份（React cache；测试里直通，每次现算） */
const 按人算 = cache(async (meId: string, role: string): Promise<Map<string, string[]>> => {
  const 空 = new Map<string, string[]>();
  if (!(await 企业版只用项目())) return 空;
  // 不限定（老板、按组织看客户关着）：客户本来都看得到，没有「仅项目」这回事
  if (!(await 限定的我(defaultClient))) return 空;
  // 市场成员、市场管理（11-12 审查，最保守）：一律不进「仅项目」，看不到的客户照旧只读卡 / 进不了（他们的客户页是另一套视图）
  if (await 读市场身份(meId)) return 空;
  // 候选：本人负责、没进公海、没在等分配（等分配期间只是先占着负责人一格，P-转-21）的项目；客户没进公海、没删
  const 候选 = await 看全部(() => prisma.project.findMany({
    // 自己负责的客户先砍掉（本来就看得到，省得每个销售每次都把自己的项目全捞一遍）；剩下的再按限定层核
    where: { ownerId: meId, pooledAt: null, deletedAt: null, awaitAssignAt: null, customer: { deletedAt: null, pool: { is: null } }, NOT: { customer: { salesOwnerId: meId } } },
    select: { id: true, customerId: true, updatedAt: true, ...权限项目选 },
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
  }));
  if (!候选.length) return 空;
  // 本来就看得到的客户走原来的客户详情，不进这份集合
  const [看得到, org, 市场挡] = await Promise.all([
    看得到的客户(候选.map((p) => p.customerId)),
    权限组织(),
    市场进不了详情的(meId, 候选.map((p) => p.id)),
  ]);
  const me: 谁 = { id: meId, role };
  const 表 = new Map<string, string[]>();
  const 痕 = await 读离职交接批(org, meId, 候选); // T-0643
  for (const p of 候选) {
    if (看得到.has(p.customerId) || 市场挡.has(p.id)) continue;
    // 候选已限 pooledAt: null（上面 where）：公海里的才有「回避下靠创建人豁免」，这里恒假，不用传第 4 参数（E-850 同单核过）
    if (!能看项目(me, 带交接痕(带已加入(p), 痕), org) || 创建人只读看(me, 带交接痕(带已加入(p), 痕), org)) continue; // 只靠创建人的（E-846）不算「仅项目」：客户不露
    表.set(p.customerId, [...(表.get(p.customerId) ?? []), p.id]);
  }
  return 表;
});

/** 我「仅项目」看得到的客户：客户 id → 我在这位客户名下的项目 id（最近改过的在前）。非企业版、项目模式关、本来看全部 = 空 */
export function 仅项目客户们(me: { id: string; role?: string | null }): Promise<Map<string, string[]>> {
  return 按人算(me.id, me.role ?? "");
}

/** 这位客户我是不是「仅项目」看得到：是 = 我在他名下的项目 id；不是（看不到，或本来就看得到）= null */
export async function 仅项目可见(me: { id: string; role?: string | null }, customerId: string): Promise<string[] | null> {
  return (await 仅项目客户们(me)).get(customerId) ?? null;
}
