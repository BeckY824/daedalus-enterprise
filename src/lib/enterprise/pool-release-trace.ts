/**
 * 放回公海的两类留痕（客户 E-628 四 / E-615 一，12-02 上线）。都只标、只记，不拦：
 *  1. 管理员代放回：放回的人不是原负责人（上级、总管理、系统管理员只能是这种），记操作人、原负责人、原因；
 *  2. 2 分钟内放回：放回前 2 分钟内，原负责人或放回的人刚改过这位客户的联系人（E-628 原话「改联系人后 2 分钟内放回」），
 *     或这位客户 / 项目刚领取、分配到原负责人手上（总表口径）——打一个标记。
 * 写法：每个符合的客户 / 项目写一行 action=update 的操作日志，detail 用 [{字段, 原值, 新值}]，
 * 客户那一行在历史变更页（改动行们）直接显示；操作日志页看 summary。
 */
import { prisma } from "@/lib/prisma";
import { recordAudit, type Actor } from "@/lib/audit";
import { 看全部 } from "@/lib/team-scope";

export const 快速放回毫秒 = 2 * 60 * 1000;
export const 标记改联系人 = "改联系人后 2 分钟内放回";
export const 标记刚到手 = "领取或分配到手后 2 分钟内放回";

export type 放回对象 = { 类: "Customer" | "Project"; id: string; 客户id: string; 原负责人: string | null; 名?: string | null };

async function 快速标记们(o: 放回对象, 操作人: string, 现在: Date): Promise<string[]> {
  const 起 = new Date(+现在 - 快速放回毫秒);
  const 标: string[] = [];
  const 人们 = [操作人, ...(o.原负责人 ? [o.原负责人] : [])];
  const 联系人们 = await 看全部(() => prisma.contact.findMany({ where: { customerId: o.客户id }, select: { id: true } }));
  if (联系人们.length) {
    const 改过 = await 看全部(() => prisma.auditLog.findFirst({
      where: { entity: "Contact", action: "update", entityId: { in: 联系人们.map((c) => c.id) }, userId: { in: 人们 }, at: { gte: 起, lte: 现在 }, detail: { contains: "改前" } },
      select: { id: true },
    }));
    if (改过) 标.push(标记改联系人);
  }
  if (o.原负责人) {
    const 到手 = o.类 === "Customer"
      ? await 看全部(() => prisma.customerOwnerLog.findFirst({ where: { customerId: o.id, toOwnerId: o.原负责人, kind: { in: ["claim", "pool-assign", "assign", "market-assign"] }, at: { gte: 起, lte: 现在 } }, select: { id: true } }))
      : await 看全部(() => prisma.projectNodeLog.findFirst({ where: { projectId: o.id, toOwnerId: o.原负责人, kind: { in: ["pool-claim", "transfer"] }, at: { gte: 起, lte: 现在 } }, select: { id: true } }));
    if (到手) 标.push(标记刚到手);
  }
  return 标;
}

/**
 * 放回成功之后调（事务外）。返回被判成代放回的 id（主日志 detail 里带上）。
 * 原负责人空（公海占位、没人负责）不算代放回
 */
export async function 记放回留痕(操作人: Actor, 们: readonly 放回对象[], 原因: string | null, 现在: Date = new Date()): Promise<{ 代放回: string[] }> {
  const 代放回: string[] = [];
  if (!们.length) return { 代放回 };
  const 要名 = [...new Set(们.map((o) => o.原负责人).filter((x): x is string => !!x))];
  const 名 = new Map((要名.length ? await 看全部(() => prisma.user.findMany({ where: { id: { in: 要名 } }, select: { id: true, name: true } })) : []).map((u) => [u.id, u.name]));
  for (const o of 们) {
    const 代 = !!o.原负责人 && o.原负责人 !== 操作人.id;
    if (代) 代放回.push(o.id);
    const 标 = await 快速标记们(o, 操作人.id, 现在).catch(() => [] as string[]);
    if (!代 && !标.length) continue;
    const 原名 = o.原负责人 ? 名.get(o.原负责人) ?? "已不在的成员" : "（没有）";
    const 行们 = [
      { 字段: "放回公海", 原值: `负责人 ${原名}`, 新值: "公海" },
      ...(代 ? [{ 字段: "代放回", 原值: `原负责人 ${原名}`, 新值: `操作人 ${操作人.name}` }] : []),
      ...(原因 ? [{ 字段: "放回原因", 原值: "（空）", 新值: 原因 }] : []),
      ...标.map((t) => ({ 字段: "标记", 原值: "（空）", 新值: t })),
    ];
    await recordAudit({
      user: 操作人, action: "update", entity: o.类, entityId: o.id,
      summary: `${标.length ? `${标.join("、")}：` : ""}${代 ? `${操作人.name} 代 ${原名} ` : ""}放回公海${o.名 ? `「${o.名}」` : ""}`,
      detail: 行们,
    });
  }
  return { 代放回 };
}
