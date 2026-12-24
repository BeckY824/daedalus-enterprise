/**
 * 发货申请按人分两套读（T-1056）：
 *   - 全套：负责人、财务、系统管理员（调用方先判能看这个项目、能看金额）
 *   - 岗位：生产管理、发运。用 select 点名取，金额、欠款、放行结论和原因、合同在查库那一步就不取
 */
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 能办 } from "@/lib/enterprise/finance-people";
import type { 谁 } from "@/lib/enterprise/permissions";
import type { 组织 } from "@/lib/enterprise/org-core";

const 岗位列 = {
  id: true, seq: true, content: true, status: true, readyAt: true, requestedAt: true, expectedAt: true, method: true, address: true, receiverName: true, receiverPhone: true,
  arrangedAt: true, pickupAt: true, arrangeNote: true, trackingNo: true, shippedAt: true, signedAt: true,
  project: { select: { name: true, customer: { select: { name: true } } } },
} satisfies Prisma.EntShipmentSelect;
type 库 = Pick<Prisma.TransactionClient, "entShipment">;

/** 生产管理 / 发运的待办：不在名单里回空。「不同意」对岗位显示成「待放行」，不透出财务没放 */
export async function 岗位发货单们(岗位: "生产" | "发运", me: 谁, org: 组织 | null, db: 库 = prisma) {
  if (!能办(岗位, me, org)) return [];
  const 行们 = await 看全部(() => db.entShipment.findMany({
    where: { status: { notIn: ["已取消", "已签收"] }, project: { deletedAt: null } }, select: 岗位列, orderBy: [{ expectedAt: "asc" }, { id: "asc" }],
  }));
  return 行们.map(({ project, status, ...r }) => ({ ...r, status: status === "不同意" ? "待放行" : status, 项目: project.name, 客户: project.customer?.name ?? null }));
}

/** 一个项目的全套发货单：按调用人的平时读范围，不越权；调用方先判能看金额 */
export const 项目发货单们 = (projectId: string, db: 库 = prisma) => db.entShipment.findMany({ where: { projectId }, orderBy: { seq: "asc" } });
