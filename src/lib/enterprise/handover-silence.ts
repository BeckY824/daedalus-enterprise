/**
 * 离职交接看板「多少天没有有效沟通」（E-945 二）。口径同客户钟（客户侧直接用 tri-state-db.ts 最近沟通日们：已处理 AI 生成 / 重复上一条 / 附件都认）/ 冷项目（M-公海-42 有效沟通、M-公海-54 沟通生效日）：
 * 不是跟进任务 / 提醒、不是同号再次录入的系统留痕、没删、有内容（占位词表）；一条沟通算哪天按生效日（沟通日期和写入时间取早的），晚于现在的不算。
 * 客户行 = 这位客户上最近一条有效沟通（挂项目的也带着客户 id）；项目行 = 挂在这个项目上的，按项目分组每项目看最近 20 条（同客户钟「先看几条」），同一套判。一条有效的都没有 = 没有天数，页面显示「—」，不按建档起算。
 * 纯函数（沉默天数、超了）和服务端读数分开；时钟都由调用方传入，不在这里取现在。
 */
import { prisma } from "@/lib/prisma";
import { beijingDay } from "@/lib/business-clock";
import { 差天 } from "./tri-state";
import { 最近沟通日们, 最近沟通先看条数, 读占位词, 读沟通附件们, 转时刻 } from "./tri-state-db";
import { 有内容的沟通, 沟通生效时刻, 沟通生效时刻SQL, 生效时刻余量, 不算沟通的类型, type 判定词表, type 沟通附件 } from "./tri-state-quota";
import { 同号标题, 同号节点, 不是同号留痕SQL } from "./same-number-mark";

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

type 行 = { content: string | null; occurredAt: Date | null; createdAt: Date; type: string; title: string | null; src?: boolean; dup?: boolean; 附件?: 沟通附件 };

/** 把一批沟通行折成 键 → 最近有效沟通生效时刻（毫秒）；有效与否同客户钟（AI 生成、重复上一条、附件都认） */
export function 折最近有效(行们: readonly { 键: string; f: 行; 节点?: string | null }[], 词: 判定词表, 现在: Date): Map<string, number> {
  const 出 = new Map<string, number>();
  for (const { 键, f, 节点 } of 行们) {
    if (不算沟通的类型.includes(f.type) || (f.title ?? "").startsWith(同号标题) || 节点 === 同号节点) continue;
    const t = 沟通生效时刻(f.occurredAt, f.createdAt).getTime();
    if (t > 现在.getTime() + 生效时刻余量) continue;
    if (t <= (出.get(键) ?? -Infinity)) continue;
    if (!有内容的沟通(f.content, { 占位词: 词, AI生成: !!f.src, 重复上一条: !!f.dup, 写入: f.createdAt, 附件: f.附件 })) continue;
    出.set(键, t);
  }
  return 出;
}

/** 北京日（YYYY-MM-DD）→ 当天 0 点的毫秒（沉默天数只看北京自然日） */
const 日起 = (日: string): number => new Date(`${日}T00:00:00+08:00`).getTime();

/** 这些客户、这些项目各自最近一条有效沟通的生效时刻（毫秒）。没有有效沟通的不在结果里 */
export async function 读交接最近有效沟通(客户ids: readonly string[], 项目ids: readonly string[], 现在: Date): Promise<{ 客户: Map<string, number>; 项目: Map<string, number> }> {
  const 客户 = new Map<string, number>();
  const 项目 = new Map<string, number>();
  if (!客户ids.length && !项目ids.length) return { 客户, 项目 };
  const 词 = await 读占位词();
  // 客户：直接用客户钟那份（最近沟通日们，tri-state-db.ts），同一把尺
  for (let i = 0; i < 客户ids.length; i += 批) {
    for (const [k, v] of await 最近沟通日们(prisma, 客户ids.slice(i, i + 批), 现在, 词)) 客户.set(k, 日起(v.日));
  }
  // 项目：同样写法，按项目分组每项目取最近 20 条（沟通生效日倒排），带上 AI 生成 / 重复上一条 / 附件
  for (let i = 0; i < 项目ids.length; i += 批) {
    const 段 = 项目ids.slice(i, i + 批);
    type 原 = { pid: string; fid: string; content: string; src: unknown; at: unknown; cat: unknown; type: string; title: string | null; node: string | null; dup: unknown };
    const 条件 = `f."deletedAt" IS NULL AND ${词.首条 ? `(f.content <> '' OR EXISTS (SELECT 1 FROM "Attachment" a WHERE a."followUpId" = f.id))` : `f.content <> ''`} AND ${不是同号留痕SQL("f")}`;
    const 们 = await prisma.$queryRawUnsafe<原[]>(
      `SELECT * FROM (SELECT fp."projectId" AS pid, fp.node AS node, f.id AS fid, f.content AS content, f.type AS type, f.title AS title, EXISTS (SELECT 1 FROM "FollowUpSource" s WHERE s."followUpId" = f.id) AS src, EXISTS (SELECT 1 FROM "EntFollowUpDup" d WHERE d."followUpId" = f.id) AS dup, f."occurredAt" AS at, f."createdAt" AS cat,
        ROW_NUMBER() OVER (PARTITION BY fp."projectId" ORDER BY ${沟通生效时刻SQL("f")} DESC, f.id DESC) AS rn
      FROM "FollowUpProject" fp JOIN "FollowUp" f ON f.id = fp."followUpId" WHERE fp."projectId" IN (${段.map(() => "?").join(", ")}) AND ${条件}) WHERE rn <= ${最近沟通先看条数}`,
      ...段,
    );
    const 附们 = await 读沟通附件们(们.map((x) => x.fid), 词, prisma);
    const 行们 = 们.flatMap((x) => {
      const 写 = 转时刻(x.cat);
      if (!写) return [];
      return [{ 键: x.pid, 节点: x.node, f: { content: x.content, occurredAt: 转时刻(x.at), createdAt: 写, type: x.type, title: x.title, src: Number(x.src) === 1 || x.src === true, dup: Number(x.dup) === 1, 附件: 附们.get(x.fid) } }];
    });
    for (const [k, v] of 折最近有效(行们, 词, 现在)) 项目.set(k, v);
  }
  return { 客户, 项目 };
}
