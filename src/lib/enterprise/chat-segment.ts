/**
 * 同一段聊天贴两次、转两次（T-1431）：出卡时查本人 24 小时内有没有写成过，有就在卡上放一句提示；不挡确认、不取消。
 * 段号 = 本人这次发的原话去掉空白后的 sha256；去空白后不足 20 个字不算。模型碰不到它。
 * T-1674 甲：网页两种记沟通卡确认时服务端再判一次（重记话），算同一段且没点「还是再记一条」就不写。
 * 行纹 = 原话按行取的短 hash，多带几句也认得出；段批 = 同一次出的几张卡同一个号，互相不算重复。
 */
import { createHash, randomUUID } from "node:crypto";
import { 有规矩 } from "@/lib/house-rules";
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

const 行最短 = 6, 行上限 = 200;
export function 行纹of(原话: string): string[] {
  const 纹 = new Set<string>();
  for (const 行 of 原话.split(/[\r\n]+/)) {
    const 净 = 行.replace(/[\s\u200b]+/g, "");
    if ([...净].length >= 行最短) 纹.add(createHash("sha256").update(净).digest("hex").slice(0, 12));
    if (纹.size >= 行上限) break;
  }
  return [...纹];
}
export type 段料 = { 段号?: string; 行纹?: string[]; 段批?: string };
/** 客户端交回的三样：哪样格式不对丢哪样；行纹丢了退回只认段号 */
export function 认段料(v: { 段号?: unknown; 行纹?: unknown; 段批?: unknown } | undefined): 段料 {
  const 纹 = v?.行纹, 批 = v?.段批;
  return {
    段号: 认段号(v?.段号),
    行纹: Array.isArray(纹) && 纹.length <= 行上限 && 纹.every((x) => typeof x === "string" && /^[0-9a-f]{12}$/.test(x)) ? [...new Set<string>(纹)] : undefined,
    段批: typeof 批 === "string" && /^[0-9a-f-]{36}$/.test(批) ? 批 : undefined,
  };
}

type 写过 = { 时: Date; 客户: string; /** 大半记过时，这次多出的行数 */ 多出?: number };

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
async function 那句(userId: string, x: 写过, 现在: Date, 有名时接 = ""): Promise<string> {
  const 时 = 几点(x.时, 现在);
  const 名 = await 可见客户名(userId, x.客户);
  const 名段 = 名 ? `（${名}）` : "";
  const 尾 = 名 ? 有名时接 : "";
  return x.多出 ? `这段大半在 ${时} 已经记过${名段}，多出 ${x.多出} 行` : `这段 ${时} 已经记过${名段}${尾}`;
}

/** 首页 / 项目页 X³：本人 24 小时内写成过的（撤销了的记号已删，那条沟通删掉了的不算）。段号相同，或共同行够 3 行且占少的那边 80% */
export async function 记过话(userId: string, 料: 段料, 现在: Date = new Date()): Promise<string | undefined> {
  if (!料.段号) return;
  const 行们 = await prisma.entAiCardOnce.findMany({
    where: { userId, at: { gt: new Date(现在.getTime() - 一天) }, result: { contains: `"段号":"` } },
    orderBy: { at: "desc" },
    select: { result: true, at: true },
  });
  const 新 = 料.行纹 ?? [];
  for (const 行 of 行们) {
    const 到 = JSON.parse(行.result) as 段料 & { 记录: string; 客户: string; 进程?: boolean };
    if (料.段批 && 到.段批 === 料.段批) continue;
    const 旧 = new Set(到.行纹 ?? []);
    const 共 = 新.filter((x) => 旧.has(x)).length;
    const 一样 = 到.段号 === 料.段号;
    // 用整数比，免得 0.8 的浮点误差
    if (!一样 && !(共 >= 3 && 共 * 5 >= Math.min(新.length, 旧.size) * 4)) continue;
    if (await 记录还在(到.记录, !!到.进程)) return 那句(userId, { 时: 行.at, 客户: 到.客户, 多出: !一样 && 共 * 5 < 新.length * 4 ? 新.length - 共 : 0 }, 现在);
  }
}

const 判重开 = () => 有规矩("麦麦");
/** 确认写入时再判一次；不是企业版不判 */
export const 重记话 = async (userId: string, 料: 段料, 现在?: Date) => (判重开() ? 记过话(userId, 料, 现在) : undefined);

/** 出卡时给两种记沟通卡带上段号、行纹和提示 */
export async function 带段号<T extends { kind: string }>(卡们: T[], userId: string, 原话: string | undefined, 现在: Date = new Date()): Promise<(T & 段料 & { 记过?: string })[]> {
  const 段号 = 原话 === undefined ? undefined : 段号of(原话);
  if (!段号 || !卡们.some(是沟通卡)) return 卡们;
  const 料: 段料 = { 段号, ...(判重开() ? { 行纹: 行纹of(原话!), 段批: randomUUID() } : {}) };
  const 记过 = await 记过话(userId, 料, 现在);
  return 卡们.map((c) => (是沟通卡(c) ? { ...c, ...料, ...(记过 ? { 记过 } : {}) } : c));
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
    if (跟进) return 那句(入.我.id, { 时: 跟进.createdAt, 客户: 跟进.customerId }, 现在, "，再点会再记一条");
  }
}
