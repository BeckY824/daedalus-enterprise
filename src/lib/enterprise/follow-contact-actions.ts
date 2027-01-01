"use server";

/** AI 提议卡确认前问一句「这条会记成哪种」（T-0727）：判断就是保存时那道总闸，只读不写 */
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 能往项目记沟通 } from "@/lib/biz-core/follow-needs-project";
import { 公海名打码 } from "@/lib/biz-core/phone-mask";
import { 按客户打过码 } from "@/lib/biz-core/name-mask";
import { 权限组织 } from "@/lib/biz-core/org";
import { 联系人总闸, 选的人删了, 项目沟通闸 } from "@/lib/biz-core/follow-contact-gate";

export async function 读联系人闸(...a: Parameters<typeof 读联系人闸未打码>) {
  const 出 = await 读联系人闸未打码(...a);
  return 出 && 按客户打过码(出, 出.customerId, true); // 联系人名下发出口打码（T-1099）
}

async function 读联系人闸未打码(客户: string, type: string, contactId?: string, projectId?: string, /** X³ 项目卡：客户按项目查，项目主联系人认 */ 按项目?: boolean) {
  const me = await requireUser();
  const p = 按项目 && typeof projectId === "string" && projectId ? await prisma.project.findUnique({ where: { id: projectId }, select: { id: true, name: true, customerId: true, contactId: true, result: true, ownerId: true, pooledAt: true, awaitAssignAt: true } }) : null;
  const customerId = p?.customerId ?? 客户;
  if ((按项目 && !p) || typeof customerId !== "string" || !customerId) return null;
  const 选的 = typeof contactId === "string" && contactId
    ? await prisma.contact.findFirst({ where: { id: contactId, deletedAt: null, OR: [{ customerId }, { customerLinks: { some: { customerId } } }] }, select: { id: true, name: true } })
    : null;
  if (p) {
    const 删了 = 选的 ? null : await 选的人删了(prisma, p, type, contactId);
    if (删了) return { ...删了, customerId };
    const 认 = 选的?.id ?? p.contactId;
    const 判 = await 项目沟通闸(prisma, p, type, 认);
    if (!判.ok) return { ...判, customerId };
    // 项目上设的主联系人：只负责项目、看不到客户的人也要说得出会带上谁（和 联系人总闸 的只管项目同一口径）；人自己选的照限定查
    const 取人 = () => prisma.contact.findFirst({ where: { id: 判.contactId! }, select: { id: true, name: true } });
    // 只给真能往这个项目记沟通的人：公海项目谁都查得到、上级看得到下属的项目，都不能顺着拿到客户联系人的名字（组员本来就看得到客户，照限定查就够）
    const 破限 = 判.contactId === p.contactId && !p.pooledAt && !p.result && 能往项目记沟通(me, p, await 权限组织(), null);
    const 人 = !判.contactId ? null : 破限 ? await 看全部(取人) : await 取人();
    if (!人) return null;
    const 在公海 = !!(await 看全部(() => prisma.customerPool.findUnique({ where: { customerId }, select: { customerId: true } })));
    return { ok: true as const, contactId: 人.id, 联系人名: 公海名打码(人.name, 在公海), customerId };
  }
  // 和保存同一判法（customers/[id]/actions.ts 的 自己项目）：看不到客户、只负责项目的，只认项目主联系人
  const 只管项目 = !(await prisma.customer.findUnique({ where: { id: customerId }, select: { id: true } }));
  const 判 = await 联系人总闸(me, { customerId, projectId }, type, 只管项目);
  if (!判) return null;
  return 选的 ? { ok: true as const, contactId: 选的.id, 联系人名: 选的.name, customerId } : { ...判, customerId };
}
