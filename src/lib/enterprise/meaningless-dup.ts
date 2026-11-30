/**
 * 有效沟通二期 ③「24 小时内和自己上一条沟通一字不差」（P-沟通-16）：保存沟通时判一次、存标记（EntFollowUpDup）。
 *
 * 为什么存标记而不是读的时候现判：拨钟、重置额度、客户详情、列表上的标、统计都要认它，读的地方太多，
 * 且「上一条」是保存那一刻的上一条（上一条后来被删、被改，不追着翻旧账）。判定本身是纯函数 tri-state-quota.ts 是重复上一条，
 * 判成重复的，无效沟通原因of 带上「重复上一条」选项 → 和拨钟、额度同一个函数，不另写一套。
 *
 * 上一条 = 同一作者（FollowUp.ownerId）、同一客户、写入时间更早的最近一条沟通；不含任务 / 提醒、同号再次录入留痕、已软删的。
 * 比的是写入时间（createdAt）：补录的旧日期不改变「是不是刚刚又粘了一遍」。放行能存，不拦
 */
import type { Prisma } from "@/generated/prisma";
import { 不算沟通的类型, 二期无效原因, 是重复上一条, 无效沟通原因of, type 无效沟通原因 } from "./tri-state-quota";
import { prisma } from "@/lib/prisma";
import { 读占位词 } from "./tri-state-db";
import { 不是同号留痕 } from "./same-number-mark";

type 库 = Pick<Prisma.TransactionClient, "followUp" | "entFollowUpDup">;

/** 判这条沟通是不是重复上一条，写 / 删标记；回判的结果（true = 重复）。任务、提醒、同号留痕不判 */
export async function 记重复标记(db: 库, followUpId: string): Promise<boolean> {
  const 本 = await db.followUp.findUnique({ where: { id: followUpId }, select: { id: true, type: true, title: true, content: true, customerId: true, ownerId: true, createdAt: true } });
  if (!本 || 不算沟通的类型.includes(本.type) || 本.title.startsWith("同号再次录入")) return false;
  const 上 = await db.followUp.findFirst({
    where: {
      customerId: 本.customerId, ownerId: 本.ownerId, deletedAt: null, id: { not: 本.id }, type: { notIn: [...不算沟通的类型] }, ...不是同号留痕,
      OR: [{ createdAt: { lt: 本.createdAt } }, { createdAt: 本.createdAt, id: { lt: 本.id } }],
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { id: true, content: true, createdAt: true },
  });
  const 重复 = !!上 && 是重复上一条(本.content, { 内容: 上.content, 时刻: 上.createdAt }, 本.createdAt);
  if (重复) await db.entFollowUpDup.upsert({ where: { followUpId }, create: { followUpId, prevId: 上!.id }, update: { prevId: 上!.id } });
  else await db.entFollowUpDup.deleteMany({ where: { followUpId } });
  return 重复;
}

/**
 * 一批沟通里哪些是「未计入」的（二期三条之一判成无效，列表上标「未计入」、悬停说原因）：id → 原因。
 * 和拨钟、额度同一个判定函数（无效沟通原因of，同一份词表、同一个标记）；一期那几条（占位词、只有链接）照旧不标，保持原样。
 * 一次两句读（沟通内容 + 是否 AI 起草 + 标记），词表一句
 */
export async function 未计入原因们(ids: readonly string[]): Promise<Map<string, 无效沟通原因>> {
  const 出 = new Map<string, 无效沟通原因>();
  if (!ids.length) return 出;
  const [行们, 词们] = await Promise.all([
    prisma.followUp.findMany({
      where: { id: { in: [...ids] }, type: { notIn: [...不算沟通的类型] } },
      select: { id: true, content: true, source: { select: { followUpId: true } }, dup: { select: { followUpId: true } } },
    }),
    读占位词(),
  ]);
  for (const f of 行们) {
    const 因 = 无效沟通原因of(f.content, { 占位词: 词们, AI生成: !!f.source, 重复上一条: !!f.dup });
    if (因 && 二期无效原因.includes(因)) 出.set(f.id, 因);
  }
  return 出;
}
