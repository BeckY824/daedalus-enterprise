"use server";

/** AI 提议卡确认前问一句「这条会记成哪种」（T-0727）：判断就是保存时那道总闸，只读不写 */
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { 联系人总闸, 项目沟通闸 } from "./follow-contact-gate";

export async function 读联系人闸(客户: string, type: string, contactId?: string, projectId?: string, /** X³ 项目卡：客户按项目查，项目主联系人认 */ 按项目?: boolean) {
  const me = await requireUser();
  const p = 按项目 && typeof projectId === "string" && projectId ? await prisma.project.findUnique({ where: { id: projectId }, select: { id: true, name: true, customerId: true, contactId: true, result: true } }) : null;
  const customerId = p?.customerId ?? 客户;
  if ((按项目 && !p) || typeof customerId !== "string" || !customerId) return null;
  const 选的 = typeof contactId === "string" && contactId
    ? await prisma.contact.findFirst({ where: { id: contactId, deletedAt: null, OR: [{ customerId }, { customerLinks: { some: { customerId } } }] }, select: { id: true, name: true } })
    : null;
  if (p) {
    const 认 = 选的?.id ?? p.contactId;
    const 判 = await 项目沟通闸(prisma, p, type, 认);
    if (!判.ok) return { ...判, customerId };
    const 人 = 判.contactId ? await prisma.contact.findFirst({ where: { id: 判.contactId }, select: { id: true, name: true } }) : null;
    return 人 ? { ok: true as const, contactId: 人.id, 联系人名: 人.name, customerId } : null;
  }
  // 和保存同一判法（customers/[id]/actions.ts 的 自己项目）：看不到客户、只负责项目的，只认项目主联系人
  const 只管项目 = !(await prisma.customer.findUnique({ where: { id: customerId }, select: { id: true } }));
  const 判 = await 联系人总闸(me, { customerId, projectId }, type, 只管项目);
  if (!判) return null;
  return 选的 ? { ok: true as const, contactId: 选的.id, 联系人名: 选的.name, customerId } : { ...判, customerId };
}
