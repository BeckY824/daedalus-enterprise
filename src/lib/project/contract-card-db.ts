/**
 * 项目详情「合同」卡取数（金额第二刀 H 单，服务端）：只在 多合同开着 时由 load.ts 调，关着不调、不多查一句。
 * 看不到金额的人（遮角色 / 金额遮 / 创建人只读视图）= null，整块不给；没有合同行又不能写的人也不给（没东西可看）。
 */
import { 原因填写开着, 读原因门槛 } from "@/lib/biz-core/reason-text-db";
import { 包没装 } from "@/lib/packs-off";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma";
import { 看已删 } from "@/lib/soft-delete-core";
import type { 组织 } from "@/lib/project-core/org-core";
import { 多合同开着 } from "@/lib/project-core/contracts-switch";
import { 对象的线 } from "@/lib/biz-core/owner-same-line-core";
import { 合同识别开着 } from "./contract-ocr-switch";
import { 能看合同, 能写合同, type 合同操作人, type 合同项目 } from "./contracts-db";
import { 合同卡变更of } from "./contract-card-change";
import { 合计分行, 合同格有合同话, type 合同卡数据 } from "./contract-card";

export async function 合同卡数据of(
  me: 合同操作人,
  org: 组织 | null,
  p: 合同项目 & Parameters<typeof 合同卡变更of>[2],
): Promise<合同卡数据 | null> {
  if (!多合同开着() || !org || !能看合同(me, org, p)) return null;
  const 行们 = await 看已删(() => prisma.entProjectContract.findMany({ where: { projectId: p.id }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] }));
  const 能写 = 能写合同(me, org, p);
  if (!行们.length && !能写) return null;
  const 合同们 = 行们.map((c) => ({ id: c.id, contractNo: c.contractNo, kind: c.kind, amount: c.amount, currency: c.currency, status: c.status, createdAt: c.createdAt.toISOString() }));
  const 变更 = await 合同卡变更of(me, org, p, 合同们);
  return {
    ...(变更 ? { 变更 } : {}),
    ...(能写 && 合同识别开着() ? await 识别入口(org, p.id) : {}),
    projectId: p.id,
    合同们,
    合计: 合计分行(合同们),
    能写,
    ...(原因填写开着() ? { 原因门槛: await 读原因门槛() } : {}),
    结算已确认: !包没装("财务") && p.settleStatus === "已确认", // 没装财务：卡里不提结算（以前确认过的状态还留在库里）
    项目格: { 数: p.contractAmount, 币: p.contractAmount == null ? null : (p.contractCurrency || p.currency) },
  };
}

/** 外贸项目以 PI 为准（E-1652），不给识别入口 */
async function 识别入口(org: 组织, id: string): Promise<Pick<合同卡数据, "识别">> {
  const x = await prisma.project.findUnique({ where: { id }, select: { bizLine: true, ownerId: true, pooledAt: true } });
  if (!x || 对象的线({ bizLine: x.bizLine, ownerId: x.ownerId, 在公海: !!x.pooledAt }, org) === "外贸") return {};
  return { 识别: { 已有阶段: (await prisma.entPaymentStage.count({ where: { projectId: id, voidedAt: null } })) > 0 } };
}

/** 改项目用：多合同开着、项目已有合同行，却要改项目上的合同金额 / 币种 → 回一句话（金额第二刀 H）；关着、没改这两格、没有合同行都回 null，关着一句不查 */
export async function 合同格被占话(tx: Prisma.TransactionClient, projectId: string, 变了: readonly string[]): Promise<string | null> {
  if (!多合同开着() || !(变了.includes("contractAmount") || 变了.includes("contractCurrency"))) return null;
  const 份 = await tx.entProjectContract.count({ where: { projectId } });
  return 份 > 0 ? 合同格有合同话(await tx.entProjectContract.count({ where: { projectId, status: "生效" } })) : null;
}
