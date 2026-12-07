/**
 * 离职交接看板「多少天没有有效沟通」（E-945 二）。口径同客户钟 / 冷项目（M-公海-42 有效沟通、M-公海-54 沟通生效日）：
 * 不是跟进任务 / 提醒、不是同号再次录入的系统留痕、没删、有内容（占位词表）；一条沟通算哪天按生效日（沟通日期和写入时间取早的），晚于现在的不算。
 * 客户行 = 这位客户上最近一条有效沟通（挂项目的也带着客户 id）；项目行 = 挂在这个项目上最近一条。一条有效的都没有 = 没有天数，页面显示「—」，不按建档起算。
 * 纯函数（沉默天数、超了）和服务端读数分开；时钟都由调用方传入，不在这里取现在。
 */
import { prisma } from "@/lib/prisma";
import { beijingDay } from "@/lib/business-clock";
import { 差天 } from "./tri-state";
import { 页面占位词 } from "./tri-state-detail";
import { 有内容的沟通, 沟通生效时刻, 生效时刻余量 } from "./tri-state-quota";
import { 同号标题, 同号节点 } from "./same-number-mark";
import { 不是沟通的类型 } from "./reply-notice";

/** 「超 N 天」筛选的 N（E-945：90） */
export const 交接沉默筛选天数 = 90;

/** 最近有效沟通时刻（毫秒；没有 = null）到现在隔几个北京自然日；没有沟通 = null */
export function 沉默天数(最近: number | null | undefined, 现在: Date): number | null {
  if (最近 === null || 最近 === undefined) return null;
  return Math.max(0, 差天(beijingDay(new Date(最近)), beijingDay(现在)));
}

/** 超过 N 天（严格大于）；没有天数的不算超（没沟通过的另看） */
export const 超了 = (天: number | null | undefined, 阈 = 交接沉默筛选天数): boolean => typeof 天 === "number" && 天 > 阈;

const 批 = 400;
const 每批最多条 = 20000;

type 行 = { content: string | null; occurredAt: Date | null; createdAt: Date; type: string; title: string | null };

/** 把一批沟通行折成 键 → 最近有效沟通生效时刻（毫秒） */
export function 折最近有效(行们: readonly { 键: string; f: 行; 节点?: string | null }[], 词: Awaited<ReturnType<typeof 页面占位词>>, 现在: Date): Map<string, number> {
  const 出 = new Map<string, number>();
  for (const { 键, f } of 行们) {
    if (不是沟通的类型.includes(f.type) || (f.title ?? "").startsWith(同号标题)) continue;
    const t = 沟通生效时刻(f.occurredAt, f.createdAt).getTime();
    if (t > 现在.getTime() + 生效时刻余量) continue;
    if (t <= (出.get(键) ?? -Infinity)) continue;
    if (!有内容的沟通(f.content, { 占位词: 词, 写入: f.createdAt })) continue;
    出.set(键, t);
  }
  return 出;
}

/** 这些客户、这些项目各自最近一条有效沟通的生效时刻（毫秒）。没有有效沟通的不在结果里 */
export async function 读交接最近有效沟通(客户ids: readonly string[], 项目ids: readonly string[], 现在: Date): Promise<{ 客户: Map<string, number>; 项目: Map<string, number> }> {
  const 客户 = new Map<string, number>();
  const 项目 = new Map<string, number>();
  if (!客户ids.length && !项目ids.length) return { 客户, 项目 };
  const 词 = await 页面占位词();
  const 列 = { content: true, occurredAt: true, createdAt: true, type: true, title: true } as const;
  for (let i = 0; i < 客户ids.length; i += 批) {
    const 段 = 客户ids.slice(i, i + 批);
    const 们 = await prisma.followUp.findMany({ where: { customerId: { in: 段 }, deletedAt: null }, select: { ...列, customerId: true, projectNode: { select: { node: true } } }, orderBy: { createdAt: "desc" }, take: 每批最多条 });
    // 同号留痕节点的不算（同 不是同号留痕SQL）：挂项目的节点是 同号节点 的整条丢掉
    for (const [k, v] of 折最近有效(们.filter((f) => f.projectNode?.node !== 同号节点).map((f) => ({ 键: f.customerId!, f })), 词, 现在)) 客户.set(k, v);
  }
  for (let i = 0; i < 项目ids.length; i += 批) {
    const 段 = 项目ids.slice(i, i + 批);
    const 们 = await prisma.followUpProject.findMany({ where: { projectId: { in: 段 }, followUp: { deletedAt: null } }, select: { projectId: true, node: true, followUp: { select: 列 } }, orderBy: { followUp: { createdAt: "desc" } }, take: 每批最多条 });
    for (const [k, v] of 折最近有效(们.filter((x) => x.node !== 同号节点).map((x) => ({ 键: x.projectId, f: x.followUp })), 词, 现在)) 项目.set(k, v);
  }
  return { 客户, 项目 };
}
