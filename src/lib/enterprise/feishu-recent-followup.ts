import { prisma } from "@/lib/prisma";

/** 按入站消息认刚写成的跟进：本人名下、这位客户、正文一样、占位之后建的、没挂在别的入站行上。认不出返回 null */
export async function 认刚写成的跟进(我id: string, 入站id: string, 客户id: string, 正文: string, 占于: Date): Promise<string | null> {
  const 们 = await prisma.followUp.findMany({ where: { ownerId: 我id, customerId: 客户id, content: 正文, deletedAt: null, createdAt: { gte: 占于 } }, select: { id: true }, orderBy: { createdAt: "desc" }, take: 5 });
  for (const f of 们) {
    const 占着 = await prisma.inboundCommunicationIngest.findFirst({ where: { followUpId: f.id, id: { not: 入站id } }, select: { id: true } });
    if (!占着) return f.id;
  }
  return null;
}
