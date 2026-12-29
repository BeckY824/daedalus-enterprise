/** 沟通上选过的联系人后来删了（还在回收站）：标一下，页面写「原联系人（已删除）」。不取名字；没选过、已彻底删掉的分不出，照旧不写（T-1505） */
import { defaultClient } from "@/lib/prisma";
import { 分段查 } from "@/lib/sql-chunk";

export const 原联系人话 = "原联系人（已删除）";

/** 有联系人编号却读不到名字的才查库，没有就不多查 */
export async function 标已删联系人<T extends { contactId?: string | null; contactName: string | null; contactGone?: true }>(rows: T[]): Promise<T[]> {
  const 号们 = [...new Set(rows.flatMap((r) => (r.contactId && !r.contactName ? [r.contactId] : [])))];
  if (!号们.length) return rows;
  const 删了 = new Set((await 分段查(号们, (段) => defaultClient.contact.findMany({ where: { id: { in: 段 }, deletedAt: { not: null } }, select: { id: true } }))).map((c) => c.id));
  return 删了.size ? rows.map((r) => (r.contactId && !r.contactName && 删了.has(r.contactId) ? { ...r, contactGone: true as const } : r)) : rows;
}
