/**
 * 发货申请按人分两套读（T-1056）：
 *   - 全套：负责人、财务、系统管理员（调用方先判能看这个项目、能看金额）
 *   - 岗位：生产管理、发运。用 select 点名取，金额、欠款、放行结论和原因、合同在查库那一步就不取
 */
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { 照限定, 看全部 } from "@/lib/team-scope";
import { 能看合同 } from "@/lib/project/contracts-db";
import { 能办 } from "@/lib/enterprise/finance-people";
import type { 谁 } from "@/lib/enterprise/permissions";
import type { 组织 } from "@/lib/enterprise/org-core";
import { 打得开项目 } from "./visible";
import { 项目不在公海 } from "@/lib/project/pool-cond";
import { 发货停了 } from "./shipment-gate";
import { 内容版本 } from "./content-version";

const 岗位列 = {
  id: true, seq: true, content: true, status: true, readyAt: true, requestedAt: true, expectedAt: true, method: true, address: true, receiverName: true, receiverPhone: true,
  arrangedAt: true, pickupAt: true, arrangeNote: true, trackingNo: true, shippedAt: true, signedAt: true,
  project: { select: { phase: true, result: true, customer: { select: { id: true, name: true } } } },
} satisfies Prisma.EntShipmentSelect;
type 库 = Pick<Prisma.TransactionClient, "entShipment">;

/** 生产、发运待办里挂哪些单：列表和点按钮同一个条件 */
const 待办条件 = (): Prisma.EntShipmentWhereInput => ({
  status: { notIn: ["已取消", "已签收"] }, project: { deletedAt: null },
  // 系统自动建、负责人还没提的：项目离开「生产备货」、结束、进公海了就不再挂在待办里
  OR: [{ requestedAt: { not: null } }, { status: { not: "待备货" } }, { project: { phase: "订单", node: "生产备货", result: null, ...项目不在公海 } }],
});
export const 在岗位待办里 = async (id: string, db: 库 = prisma): Promise<boolean> =>
  (await 看全部(() => db.entShipment.count({ where: { AND: [{ id }, 待办条件()] } }))) > 0;

/** 生产管理 / 发运的待办：不在名单里回空。「不同意」对岗位显示成「待放行」，不透出财务没放 */
export async function 岗位发货单们(岗位: "生产" | "发运", me: 谁, org: 组织 | null, db: 库 = prisma) {
  if (!能办(岗位, me, org)) return [];
  const 行们 = await 看全部(() => db.entShipment.findMany({
    where: 待办条件(), select: 岗位列, orderBy: [{ expectedAt: { sort: "asc", nulls: "last" } }, { id: "asc" }],
  }));
  // 离开订单阶段、标了异常结局的不再挂着（已发货的留着，等签收）
  return 行们.filter((x) => x.status === "已发货" || !发货停了(x.project)).map(({ project, status, ...r }) => ({ ...r, status: status === "不同意" ? "待放行" : status, 客户: project.customer?.name ?? null, 客户id: project.customer?.id ?? null, 版本: 内容版本(r) }));
}

/** 一个项目的全套发货单：按调用人的读范围查得到项目才给；不能看金额的不给欠款那几项和放行原因 */
export async function 项目发货单们(me: 谁, org: 组织 | null, projectId: string, db: Pick<Prisma.TransactionClient, "entShipment" | "project"> = prisma) {
  const p = await 照限定(() => db.project.findFirst({
    where: { id: projectId, deletedAt: null }, select: { id: true, ownerId: true, creatorId: true, pooledAt: true, members: { where: { inviteStatus: "JOINED" }, select: { userId: true } } },
  }));
  if (!p || !(await 打得开项目(me, org, projectId))) return [];
  const 行们 = (await db.entShipment.findMany({ where: { projectId }, orderBy: { seq: "asc" } })).map((r) => ({ ...r, 版本: 内容版本(r) }));
  if (能看合同(me, org, { ...p, 已加入: p.members.map((m) => m.userId) })) return 行们;
  return 行们.map((r) => ({ ...r, owedAmount: null, owedCurrency: null, promisedPayAt: null, chasedById: null, verdictReason: null }));
}
