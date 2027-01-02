/** T-1882：撞上「已标无效」的客户时，说清哪天标的、为什么。只在确认是无效客户后才读（没标无效的不多查）；不写标的人。
 * 撞号的人不一定看得到这位：原因里出现这位的客户名、联系人名，一律写成「这位」 */
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { beijingDay } from "@/lib/business-clock";
import { 公海文字打码 } from "@/lib/biz-core/phone-mask";
import { 看全部 } from "@/lib/team-scope";
import { 分片 } from "@/lib/sql-chunk";
import { 一批id数 } from "@/lib/project-core/pool-owner";

/** 最近一次没恢复的那条标无效记录拼成「几月几日标的，原因：……」；没有记录回空串，没写原因只有日期 */
export async function 无效说明(customerId: string, db: Prisma.TransactionClient | typeof prisma = prisma, 现在?: Date): Promise<string> {
  return (await 无效说明们([customerId], db, 现在)).get(customerId) ?? "";
}

/** 同上，一批客户一起读（公海页一页多行）：记录查一次、客户名和联系人名查一次，不随人数涨。没有记录的不进结果 */
export async function 无效说明们(customerIds: readonly string[], db: Prisma.TransactionClient | typeof prisma = prisma, 现在 = new Date()): Promise<Map<string, string>> {
  const 出 = new Map<string, string>();
  if (!customerIds.length) return 出;
  const ids = [...new Set(customerIds)], 记们 = new Map<string, { at: Date; 原因: string }>();
  for (const 段 of 分片(ids, 一批id数)) {
    for (const 记 of await db.entPoolInvalidLog.findMany({ where: { customerId: { in: 段 }, restoredAt: null }, orderBy: { at: "desc" }, select: { customerId: true, at: true, reason: true } })) {
      // 原因并成一行、去掉句末标点（后面还接「；请找……」）
      if (!记们.has(记.customerId)) 记们.set(记.customerId, { at: 记.at, 原因: (记.reason ?? "").replace(/\s+/g, " ").trim().replace(/[。；;，,.！!]+$/, "") });
    }
  }
  const 名表 = new Map<string, string[]>();
  for (const 段 of 分片([...记们].filter(([, 记]) => 记.原因).map(([id]) => id), 一批id数)) {
    // 看全部：看的人范围里没有这位时也要读得到名字，不然名字遮不掉
    for (const 人 of await 看全部(() => db.customer.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true, contacts: { select: { name: true } } } }))) {
      名表.set(人.id, [人.name, ...人.contacts.map((c) => c.name)].map((n) => n?.trim() ?? "").filter((n) => n.length > 1).sort((a, b) => b.length - a.length));
    }
  }
  for (const [id, 记] of 记们) {
    const [年, 月, 日] = beijingDay(记.at).split("-");
    const 哪天 = `${beijingDay(现在).startsWith(年) ? "" : `${年}年`}${Number(月)}月${Number(日)}日标的`;
    let 原因 = 记.原因;
    for (const 名 of 名表.get(id) ?? []) 原因 = 原因.split(名).join("这位");
    出.set(id, 原因 ? `${哪天}，原因：${公海文字打码(原因, true)}` : 哪天);
  }
  return 出;
}

/** 单独一位被拒时那句：接上哪天标的、原因和找谁（先恢复 = 谁能恢复那句）。一次分 / 领多位不走这里 */
export async function 无效拒话(动作: "领取" | "分配", customerId: string, 先恢复: string): Promise<string> {
  const 说 = await 无效说明(customerId);
  return `标了无效的客户不能${动作}${说 ? `；${说}；` : "，"}${先恢复}`;
}

/** 查重撞上标了无效的那位：提示后面接说明，说明另给一份（手机号框下面单独一行用） */
export async function 无效撞话(customerId: string, 起: string, db: Prisma.TransactionClient): Promise<{ 提示: string; 无效说明?: string }> {
  const 说 = await 无效说明(customerId, db);
  return 说 ? { 提示: `${起}；${说}`, 无效说明: 说 } : { 提示: 起 };
}
