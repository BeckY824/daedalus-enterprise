/**
 * 手填原因的「收、登记」（T-1798 从 enterprise/reason-class-run.ts 沉下来）：业务事务里调 记原因待归（和原文同一笔写），提交后调 请归原因。
 * 怎么归（问 AI、补跑、通知）留在企业版，归类器由它自己登记进来。没登记上就什么都不做，类别行留着，每分钟那一遍补。
 */
import type { Prisma } from "@/generated/prisma";
import { 原因登记写 } from "@/lib/reason-write-scope";
import { 指纹 } from "@/lib/biz-core/ai-judge";
import type { 原因来源 } from "@/lib/biz-core/reason-text";

export const 类别状态 = { 待: "待归纳", 归: "已归", 不出: "归不出", 确认: "待确认" } as const;

/** 记操作日志用的那个东西（来源登记 的 对象 也是这一份） */
const 按项目对象 = (id: string) => ({ 实体: "Project", id: id.split(":")[0] });
export const 来源对象: Record<原因来源, (sourceId: string) => { 实体: string; id: string }> = {
  转让: (sid) => ({ 实体: "Customer", id: sid.split(":")[0] }),
  改发票金额: (sid) => ({ 实体: "EntProjectInvoice", id: sid.split(":")[0] }),
  撤销回款: (sid) => ({ 实体: "EntProjectPayment", id: sid.split(":")[0] }),
  作废合同: (sid) => ({ 实体: "EntProjectContract", id: sid.split(":")[0] }),
  豁免: (sid) => ({ 实体: "EntLeadGiveUp", id: sid.split(":")[0] }),
  删除: (id) => ({ 实体: "EntDeleteRequest", id }),
  判无效: (id) => (id.startsWith("cust:") ? { 实体: "Customer", id: id.slice("cust:".length) } : 按项目对象(id)),
  客户退公海: (id) => ({ 实体: "Customer", id }),
  凭证退回: (sid) => ({ 实体: "Attachment", id: sid.split(":")[0] }),
  发票作废: (sid) => ({ 实体: "EntProjectInvoice", id: sid.split(":")[0] }),
  终止或丢单: 按项目对象,
  项目退公海: 按项目对象,
};

/**
 * 业务事务里调：写下（或改写）原因时把类别行置成待归纳，原来的类别作废。原文 = 存进库的那句。
 * 人定过类别、交上来还是同一句：保留人定的。改了字才重归，原先谁定的记进操作日志
 */
export const 记原因待归 = (tx: Prisma.TransactionClient, 行: { 来源: 原因来源; sourceId: string; 原文: string; authorId: string | null }): Promise<string> => 原因登记写(() => 登待归(tx, 行)); // 只读的财务办得了的事，原因也登得上
async function 登待归(tx: Prisma.TransactionClient, 行: { 来源: 原因来源; sourceId: string; 原文: string; authorId: string | null }): Promise<string> {
  const 键 = { source_sourceId: { source: 行.来源, sourceId: 行.sourceId } };
  const 旧 = await tx.entReasonClass.findUnique({ where: 键, select: { id: true, hash: true, by: true, category: true, editedById: true } });
  if (旧?.by === "人") {
    if (旧.hash === 指纹(行.原文)) {
      await tx.entReasonClass.update({ where: { id: 旧.id }, data: { authorId: 行.authorId } });
      return 旧.id;
    }
    await 记重归(tx, 行, 旧);
  }
  const 值 = { hash: 指纹(行.原文), status: 类别状态.待, category: null, categoryId: null, aiCategory: null, model: null, by: null, authorId: 行.authorId, editedById: null, editedAt: null, tries: 0, triedAt: null };
  return (await tx.entReasonClass.upsert({ where: 键, create: { source: 行.来源, sourceId: 行.sourceId, ...值 }, update: 值, select: { id: true } })).id;
}

async function 记重归(tx: Prisma.TransactionClient, 行: { 来源: 原因来源; sourceId: string; authorId: string | null }, 旧: { category: string | null; editedById: string | null }): Promise<void> {
  const 名of = async (id: string | null) => (id ? (await tx.user.findUnique({ where: { id }, select: { name: true } }))?.name : null) ?? "";
  await tx.auditLog.create({ data: {
    userId: 行.authorId ?? "system", userName: 行.authorId ? await 名of(行.authorId) : "系统", action: "reason-class-redo", entity: 来源对象[行.来源]?.(行.sourceId).实体 ?? 行.来源, entityId: 来源对象[行.来源]?.(行.sourceId).id ?? 行.sourceId,
    summary: `原因改了字，重新归类；原先${await 名of(旧.editedById)}定的是「${旧.category ?? ""}」`,
    detail: JSON.stringify({ 来源: 行.来源, 原类别: 旧.category, 原定的人: 旧.editedById }),
  } });
}

type 归类器 = (ids: readonly string[]) => void;
/** 存在 globalThis 上：Next 把 instrumentation 和各路由打成不同的包时也共用同一份 */
const g = globalThis as unknown as { __reasonClassifier?: 归类器 };
/** 仅 enterprise/reason-class-run.ts 调；传 null = 摘掉（测试用） */
export function 登记归类器(f: 归类器 | null): void {
  g.__reasonClassifier = f ?? undefined;
}
/** 业务事务提交之后调，不用等，从不抛 */
export function 请归原因(ids: readonly string[]): void {
  try {
    g.__reasonClassifier?.(ids);
  } catch (e) {
    console.warn("[原因归类] 出错，下一分钟再补：", e instanceof Error ? e.name : "未知");
  }
}
