/**
 * 客户页 / 项目页记沟通框「同客户上一条」读法（E-843）：两个服务端动作（customers/[id]/actions.ts 读同客户上一条、projects/actions.ts 读客户上一条）共用。
 * 客户我看得到才给（查客户走限定层，看不到 = 说不在了）；只回布尔「和同客户上一条一字不差」、不回上一条原文（原文受沟通可见收窄约束，不能发前端）。口径见 meaningless-dup.ts 内容是复制上一条
 */
import { prisma } from "@/lib/prisma";
import { 企业版 } from "@/lib/enterprise/switch";
import { 内容是复制上一条 } from "@/lib/enterprise/meaningless-dup";

export type 上一条结果 = { ok: true; 复制: boolean } | { ok: false; error: string };

export async function 读客户复制上一条(我: string, customerId: unknown, 内容: unknown): Promise<上一条结果> {
  if (typeof customerId !== "string" || !customerId) return { ok: false, error: "要记哪位客户？" };
  if (typeof 内容 !== "string") return { ok: false, error: "没有要比的内容" };
  if (!企业版()) return { ok: true, 复制: false };
  const c = await prisma.customer.findUnique({ where: { id: customerId }, select: { id: true } });
  if (!c) return { ok: false, error: "这位客户已经不在了，刷新看看" };
  return { ok: true, 复制: await 内容是复制上一条(prisma, { customerId, ownerId: 我, 内容: 内容.slice(0, 20000) }) };
}
