/** T-1882：撞上「已标无效」的客户时，说清哪天标的、为什么。只在确认是无效客户后才读（没标无效的不多查）；不写标的人。
 * 撞号的人不一定看得到这位：原因里出现这位的客户名、联系人名，一律写成「这位」 */
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { beijingDay } from "@/lib/business-clock";
import { 公海文字打码 } from "@/lib/biz-core/phone-mask";

/** 最近一次没恢复的那条标无效记录拼成「几月几日标的，原因：……」；没有记录回空串，没写原因只有日期 */
export async function 无效说明(customerId: string, db: Prisma.TransactionClient | typeof prisma = prisma, 现在 = new Date()): Promise<string> {
  const 记 = await db.entPoolInvalidLog.findFirst({ where: { customerId, restoredAt: null }, orderBy: { at: "desc" }, select: { at: true, reason: true } });
  if (!记) return "";
  const [年, 月, 日] = beijingDay(记.at).split("-");
  const 哪天 = `${beijingDay(现在).startsWith(年) ? "" : `${年}年`}${Number(月)}月${Number(日)}日标的`;
  // 原因并成一行、去掉句末标点（后面还接「；请找……」）
  let 原因 = (记.reason ?? "").replace(/\s+/g, " ").trim().replace(/[。；;，,.！!]+$/, "");
  if (原因) {
    const 人 = await db.customer.findUnique({ where: { id: customerId }, select: { name: true, contacts: { select: { name: true } } } });
    const 名们 = [人?.name, ...(人?.contacts ?? []).map((c) => c.name)].map((n) => n?.trim() ?? "").filter((n) => n.length > 1);
    for (const 名 of 名们.sort((a, b) => b.length - a.length)) 原因 = 原因.split(名).join("这位");
  }
  return 原因 ? `${哪天}，原因：${公海文字打码(原因, true)}` : 哪天;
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
