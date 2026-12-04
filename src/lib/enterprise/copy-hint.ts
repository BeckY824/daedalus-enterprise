/**
 * 客户页 / 项目页记沟通框「同客户上一条」读法（E-843）：两个服务端动作（customers/[id]/actions.ts 读同客户上一条、projects/actions.ts 读客户上一条）共用。
 * 客户我看得到才给（查客户走限定层，看不到 = 说不在了）；没有可比的一条 = null。口径见 meaningless-dup.ts 读可比上一条内容
 */
import { prisma } from "@/lib/prisma";
import { 企业版 } from "@/lib/enterprise/switch";
import { 读可比上一条内容 } from "@/lib/enterprise/meaningless-dup";

export type 上一条结果 = { ok: true; 上一条: string | null } | { ok: false; error: string };

export async function 读客户上一条内容(我: string, customerId: unknown): Promise<上一条结果> {
  if (typeof customerId !== "string" || !customerId) return { ok: false, error: "要记哪位客户？" };
  if (!企业版()) return { ok: true, 上一条: null };
  const c = await prisma.customer.findUnique({ where: { id: customerId }, select: { id: true } });
  if (!c) return { ok: false, error: "这位客户已经不在了，刷新看看" };
  return { ok: true, 上一条: await 读可比上一条内容(prisma, { customerId, ownerId: 我 }) };
}
