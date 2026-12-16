/** 飞书直写的回执名字、收到时间文、本人私有客户判断、兜底卡（从 feishu-direct 搬出，只搬不改） */
import type { Proposal } from "@/lib/agent/proposals";
import { prisma } from "@/lib/prisma";
import { 在公海的客户们, 公海名打码 } from "./phone-mask";

/** 回执里的客户名：走发送人身份的带范围 prisma（看不见的不露），公海里整串是号码的客户名打码 */
export async function 回执客户名(客户id: string): Promise<string> {
  const c = await prisma.customer.findUnique({
    where: { id: 客户id },
    select: { name: true },
  });
  const 公海 = await 在公海的客户们([客户id]);
  return c ? 公海名打码(c.name, 公海.has(客户id)) : "该客户";
}

/** 写成后回执里的客户名 / 项目名 */
export async function 回执名字(客户id: string, 跟进id: string) {
  const 名 = await 回执客户名(客户id);
  const 链 = await prisma.followUpProject.findUnique({
    where: { followUpId: 跟进id },
    select: { project: { select: { name: true } } },
  });
  return { 客户名: 名, 项目名: 链?.project?.name ?? null };
}

/** 收到时间（固定东八区 YYYY-MM-DD HH:mm，不随服务器时区）：单条转发的包没有时间时用这个 */
export function 收到时间文(d: Date | null | undefined): string | undefined {
  if (!d || Number.isNaN(d.getTime())) return undefined;
  const 八 = new Date(d.getTime() + 8 * 3600_000);
  const 二 = (n: number) => String(n).padStart(2, "0");
  return `${八.getUTCFullYear()}-${二(八.getUTCMonth() + 1)}-${二(八.getUTCDate())} ${二(八.getUTCHours())}:${二(八.getUTCMinutes())}`;
}

/** 这位客户是不是「发送人本人负责、不在公海」（带范围的 prisma：看不到的客户当不是） */
export async function 本人私有客户(我id: string, 客户id: string): Promise<boolean> {
  const c = await prisma.customer.findFirst({ where: { id: 客户id, deletedAt: null }, select: { salesOwnerId: true } }).catch(() => null);
  if (!c || c.salesOwnerId !== 我id) return false;
  return !(await 在公海的客户们([客户id]).catch(() => new Set<string>())).has(客户id);
}

/** 没有模型卡时兜底的一张微信沟通卡（挑客户后写）：内容 = 解出来的原文 */
export function 兜底卡(
  文: string,
  customerId: string,
  customerName: string,
  projectId?: string,
): Proposal {
  return {
    id: "feishu-fallback",
    kind: "add_followup",
    customerId,
    customerName,
    ...(projectId ? { projectId } : {}),
    type: "WECHAT",
    title: "",
    content: 文.slice(0, 2000),
    occurredAt: "",
    reason: "飞书转来的聊天记录",
  } as unknown as Proposal;
}
