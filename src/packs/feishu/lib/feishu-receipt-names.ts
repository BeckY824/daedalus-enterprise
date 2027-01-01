/** 飞书直写的回执名字、收到时间文、本人私有客户判断、兜底卡（从 feishu-direct 搬出，只搬不改） */
import { 读客户, 读沟通原文 } from "@/lib/pack-read";
import type { Proposal } from "@/lib/agent/proposals";
import { 包库 } from "@/lib/pack-db";
import { 名字打码器 } from "@/lib/enterprise/name-mask";
import { 在公海的客户们, 公海名打码 } from "@/lib/enterprise/phone-mask";

const prisma = 包库("飞书");

/** 回执里的客户名：走发送人身份的带范围 prisma（看不见的不露）；公海里整串是号码的打码，名字里夹的号按发送人打（T-1193）。
 * 送模型 = 这个名字只喂给 AI 出要点 / 待办（出来的字会写进库），不按人打 */
export async function 回执客户名(客户id: string, 送模型 = false): Promise<string> {
  const c = await 读客户("飞书").customer.findUnique({
    where: { id: 客户id },
    select: { name: true },
  });
  const 公海 = await 在公海的客户们([客户id]);
  if (!c) return "该客户";
  const 名 = 公海名打码(c.name, 公海.has(客户id));
  return 送模型 ? 名 : (await 名字打码器()).名(名, 客户id);
}

/** 写成后回执里的客户名 / 项目名 */
export async function 回执名字(客户id: string, 跟进id: string) {
  const 名 = await 回执客户名(客户id);
  const 链 = await 读沟通原文("飞书").followUpProject.findUnique({
    where: { followUpId: 跟进id },
    select: { project: { select: { name: true } } },
  });
  const 项 = 链?.project?.name;
  return { 客户名: 名, 项目名: 项 ? (await 名字打码器()).名(项, 客户id) : null };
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
  const c = await 读客户("飞书").customer.findFirst({ where: { id: 客户id, deletedAt: null }, select: { salesOwnerId: true } }).catch(() => null);
  if (!c || c.salesOwnerId !== 我id) return false;
  return !(await 在公海的客户们([客户id]).catch(() => new Set<string>())).has(客户id);
}

/** 没有模型卡时兜底的一张沟通卡（挑客户后写；方式默认微信，人自己打字明说打了电话的是手机通话，T-1576）：内容 = 解出来的原文 */
export function 兜底卡(
  文: string,
  customerId: string,
  customerName: string,
  projectId?: string,
  收到?: Date,
  方式: "PHONE" | "WECHAT" = "WECHAT",
): Proposal {
  return {
    id: "feishu-fallback",
    kind: "add_followup",
    customerId,
    customerName,
    ...(projectId ? { projectId } : {}),
    type: 方式,
    title: "",
    content: 文.slice(0, 2000),
    // 隔天才挑客户的记收到消息那天，不记点的那刻（T-1409）
    occurredAt: 收到?.toISOString() ?? "",
    reason: "飞书转来的聊天记录",
  } as unknown as Proposal;
}
