/**
 * T-1384：同一客户，AI 放行的短句连着只认第 1 条。
 * 往前找（写入时间更早、没删、是沟通、不限作者）：先遇到另一条 AI 放行短句 = 本条不认；先遇到正常有效沟通 = 认；别的无效沟通跳过。
 * 现算（不落库）：前面那条被删、改长，后面这条自动重新判。按客户批量查；这批里没有 AI 放行的短句就不查库。
 */
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/biz-core/chunk-400";
import { 不是同号留痕 } from "@/lib/project-core/same-number-mark";
import { 不算沟通的类型, 无效沟通原因of, type 判定词表, type 沟通附件 } from "@/lib/biz-core/tri-state-quota";

export type 认真行 = { id: string; customerId: string | null; createdAt: Date; type: string; title: string; content: string | null; source?: unknown; dup?: unknown };
type 库 = Partial<Pick<Prisma.TransactionClient, "followUp">>;

const 原因of = (f: 认真行, 词: 判定词表, 附件?: 沟通附件) => 无效沟通原因of(f.content, { 占位词: 词, AI生成: !!f.source, 重复上一条: !!f.dup, 写入: f.createdAt, 附件 });
/** 不看 AI 结论时是「太短」、AI 说认真 = 靠 AI 放行的短句 */
export const 是放行短句 = (f: 认真行, 词: 判定词表, 附件?: 沟通附件): boolean => {
  const { AI复核, ...无AI } = 附件 ?? {};
  return AI复核 === "有效" && 原因of(f, 词, 无AI) === "太短" && 原因of(f, 词, 附件) === null;
};
const 先后 = (a: 认真行, b: 认真行): number => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** 把连着的第 2 条起的放行短句在 出 里改成「连续」。读原样 = 不套本规则的附件读法 */
export async function 压短句连续(
  出: Map<string, 沟通附件>, 认真们: readonly 认真行[], 词: 判定词表, db: 库,
  读原样: (ids: string[]) => Promise<Map<string, 沟通附件>>,
): Promise<void> {
  // 这一步不看来源和重复（不为它多读两张表）：多挑出来的，下面按读全的行再判
  const 候选 = 认真们.filter((f) => f.customerId && 是放行短句(f, 词, 出.get(f.id)));
  if (!候选.length) return;
  const 客户们 = [...new Set(候选.map((f) => f.customerId!))];
  const 最晚 = new Date(Math.max(...候选.map((f) => f.createdAt.getTime())));
  // 不拿启用时刻当下限：开关关了再开，上一轮放行的短句早于新时刻，也要算进「连着」
  const 行们 = (await 看全部(() => 分段查(客户们, (段) => (db.followUp ?? prisma.followUp).findMany({ where: { customerId: { in: 段 }, deletedAt: null, ...不是同号留痕, createdAt: { lte: 最晚 } },
    select: { id: true, customerId: true, createdAt: true, type: true, title: true, content: true, source: { select: { followUpId: true } }, dup: { select: { followUpId: true } } },
  })))).filter((f) => !不算沟通的类型.includes(f.type)) as 认真行[];
  const 附件们 = await 读原样(行们.map((f) => f.id));
  行们.sort(先后);
  const 上一条有效是短句 = new Map<string, boolean>();
  const 压 = new Set<string>();
  for (const f of 行们) {
    const 附件 = 附件们.get(f.id);
    const 短 = 是放行短句(f, 词, 附件);
    if (短 && 上一条有效是短句.get(f.customerId!)) 压.add(f.id);
    if (短 || 原因of(f, 词, 附件) === null) 上一条有效是短句.set(f.customerId!, 短);
  }
  for (const f of 候选) if (压.has(f.id)) 出.set(f.id, { ...出.get(f.id), AI复核: "连续" });
}
