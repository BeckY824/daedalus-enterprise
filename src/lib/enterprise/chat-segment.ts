/**
 * 同一段聊天贴两次、转两次（T-1431）：出卡时查本人 24 小时内有没有写成过，有就在卡上放一句提示；不挡确认、不取消。
 * 段号 = 本人这次发的原话去掉空白后的 sha256；去空白后不足 20 个字不算。模型碰不到它。
 */
import { createHash } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { 时刻转北京墙钟 } from "@/lib/project-core/time-fields";
import { 看全部, 看得到 } from "@/lib/team-scope";
import type { SessionUser } from "@/lib/auth";
import { 公海名打码 } from "@/lib/pool-phone-mask";
import { 名字打码器 } from "@/lib/enterprise/name-mask";

const 一天 = 24 * 3600_000;
const 最短 = 20;

export function 段号of(原话: string): string | undefined {
  const 净 = 原话.replace(/[\s\u200b]+/g, "");
  return [...净].length < 最短 ? undefined : createHash("sha256").update(净).digest("hex");
}
/** 客户端交回的只当一个串：格式不对就丢掉，不报错 */
export const 认段号 = (v: unknown): string | undefined => (typeof v === "string" && /^[0-9a-f]{64}$/.test(v) ? v : undefined);

type 写过 = { 时: Date; 客户: string };

/** 北京时间 HH:MM；不是今天的写「昨天 HH:MM」（只查 24 小时，跨天只可能是昨天） */
function 几点(时: Date, 现在: Date): string {
  const [日, 钟] = 时刻转北京墙钟(时)!.split(/[T ]/);
  return `${日 === 时刻转北京墙钟(现在)!.slice(0, 10) ? "" : "昨天 "}${钟.slice(0, 5)}`;
}

/** 本人负责的客户，或在公海，才给名字（看得到：企业版互看读下「查得到」比这宽，不用它） */
async function 可见客户名(userId: string, id: string): Promise<string | undefined> {
  const c = id && (await 看全部(async () => await prisma.customer.findFirst({ where: { id, deletedAt: null }, select: { name: true, salesOwnerId: true, pool: { select: { customerId: true } } } })));
  if (c && 看得到(c, userId)) return (await 名字打码器(userId)).名(公海名打码(c.name, !!c.pool), id);
}
/** 只核删没删：客户转走后本人读不到那条，也照样提示（不带客户名） */
async function 记录还在(id: string, 进程: boolean): Promise<boolean> {
  return 看全部(async () => !!(await (进程 ? prisma.entProjectNote.findFirst({ where: { id }, select: { id: true } }) : prisma.followUp.findFirst({ where: { id, deletedAt: null }, select: { id: true } }))));
}

/** 客户名按现有打码规矩出；不该给名字的只写时间 */
async function 那句(userId: string, x: 写过, 现在: Date): Promise<string> {
  const 时 = 几点(x.时, 现在);
  const 名 = await 可见客户名(userId, x.客户);
  return 名 ? `这段 ${时} 已经记过（${名}），再点会再记一条` : `这段 ${时} 已经记过`;
}

/** 首页 / 项目页 X³：按记号查（撤销了的记号已删）；那条沟通删掉了的不算 */
export async function 记过话(userId: string, 段号: string, 现在: Date = new Date()): Promise<string | undefined> {
  const 行们 = await prisma.entAiCardOnce.findMany({
    where: { userId, at: { gt: new Date(现在.getTime() - 一天) }, result: { contains: `"段号":"${段号}"` } },
    orderBy: { at: "desc" },
    select: { result: true, at: true },
  });
  for (const 行 of 行们) {
    const 到 = JSON.parse(行.result) as { 记录: string; 客户: string; 进程?: boolean };
    if (await 记录还在(到.记录, !!到.进程)) return 那句(userId, { 时: 行.at, 客户: 到.客户 }, 现在);
  }
}

/** 出卡时给两种记沟通卡带上段号和提示 */
export async function 带段号<T extends { kind: string }>(卡们: T[], userId: string, 原话: string | undefined, 现在: Date = new Date()): Promise<(T & { 段号?: string; 记过?: string })[]> {
  const 段号 = 原话 === undefined ? undefined : 段号of(原话);
  if (!段号 || !卡们.some(是沟通卡)) return 卡们;
  const 记过 = await 记过话(userId, 段号, 现在);
  return 卡们.map((c) => (是沟通卡(c) ? { ...c, 段号, ...(记过 ? { 记过 } : {}) } : c));
}
const 是沟通卡 = (c: { kind: string }) => c.kind === "add_followup" || c.kind === "project_followup";

/** 飞书确认卡：同一人 24 小时内转来、正文（草稿里的 文）相同、并且已经写成沟通的 */
export async function 飞书记过话(入: { 入站id: string; 发送人: string; 我: SessionUser; 文: string; 现在?: Date }): Promise<string | undefined> {
  const 段号 = 段号of(入.文), 现在 = 入.现在 ?? new Date();
  if (!段号) return;
  const 行们 = await prisma.inboundCommunicationIngest.findMany({
    where: { channel: "feishu", senderExternalId: 入.发送人, id: { not: 入.入站id }, followUpId: { not: null }, receivedAt: { gt: new Date(现在.getTime() - 一天) } },
    orderBy: { receivedAt: "desc" },
    select: { followUpId: true, draftJson: true },
  });
  for (const 行 of 行们) {
    let 文: unknown;
    try { 文 = (JSON.parse(行.draftJson ?? "{}") as { 文?: unknown }).文; } catch { continue; }
    if (typeof 文 !== "string" || 段号of(文) !== 段号) continue;
    const 跟进 = await 看全部(async () => await prisma.followUp.findFirst({ where: { id: 行.followUpId!, deletedAt: null }, select: { customerId: true, createdAt: true } }));
    if (跟进) return 那句(入.我.id, { 时: 跟进.createdAt, 客户: 跟进.customerId }, 现在);
  }
}
