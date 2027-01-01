/**
 * 读手填原因归出来的类别（T-1086，设计 3.4）。不受开关控制：关了开关，已经归好、确认过的照旧认。
 * 有指纹对得上原文的类别行 = 只认它（待归纳、待确认、归不出都算没有类别）；没有类别行的老数据由调用方照旧按原文认。
 */
import type { Prisma } from "@/generated/prisma";
import { 分段查 } from "@/lib/sql-chunk";
import { 指纹 } from "@/lib/biz-core/ai-judge";
import type { 原因来源 } from "@/lib/biz-core/reason-text";

export const 待归纳类 = "待归纳";

/** 节点变更的 sourceId */
export const 留痕号 = (projectId: string, logId: string): string => `${projectId}:${logId}`;
/** 手填的结束原因在节点变更里的前缀：和老的「无效原因：」分开，按名字认重复线索的老读法认不到它 */
export const 无效说明前缀 = "无效说明：";
/** 人写的那句有换行时，后面跟这个看不见的记号，系统另起一行接的东西在它后面；单行的不加（和老数据一样按第一行认） */
const 原文止 = "\u2063";
export const 带止 = (原文: string): string => (原文.includes("\n") ? `${原文}${原文止}` : 原文);
export const 去止 = (理由: string): string => 理由.replaceAll(原文止, "");
const 人写段 = (reason: string | null): string => {
  const s = reason ?? "";
  const i = s.indexOf(原文止);
  return i >= 0 ? s.slice(0, i) : s.split("\n")[0];
};
/** 节点变更那一行里人写的那句（线索流失）：结束类的补充说明、原下一步都另起一行，系统加的「无效说明：」去掉一层 */
export const 留痕原文 = (reason: string | null): string | null => {
  const 头 = 人写段(reason);
  return (头.startsWith(无效说明前缀) ? 头.slice(无效说明前缀.length) : 头) || null;
};
/** 丢单的原因前面系统不加字：人写的开头是「无效说明：」也原样算 */
export const 丢单原文 = (reason: string | null): string | null => 人写段(reason) || null;
export type 生效类别 = { 名: string; id: string | null } | null;
export type 类别库 = { entReasonClass: Pick<Prisma.TransactionClient["entReasonClass"], "findMany"> };

/** 回的 Map 里只有有类别行的那几条：值 null = 还没归好 */
export async function 有效类别们(db: 类别库, 来源: 原因来源, 项们: readonly { sourceId: string; 原文: string | null | undefined }[]): Promise<Map<string, 生效类别>> {
  const 出 = new Map<string, 生效类别>();
  if (!项们.length) return 出;
  const 文 = new Map(项们.map((x) => [x.sourceId, x.原文]));
  const 行 = await 分段查([...文.keys()], (段) => db.entReasonClass.findMany({ where: { source: 来源, sourceId: { in: 段 } }, select: { sourceId: true, hash: true, status: true, category: true, categoryId: true } }));
  for (const r of 行) {
    const 原 = 文.get(r.sourceId);
    if (!原 || 指纹(原) !== r.hash) continue;
    出.set(r.sourceId, r.status === "已归" && r.category ? { 名: r.category, id: r.categoryId } : null);
  }
  return 出;
}
