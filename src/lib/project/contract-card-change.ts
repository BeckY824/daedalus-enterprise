/**
 * 合同卡签约后的唯一入口「发起变更」（T-1260，服务端）：哪些时候新增 / 改 / 作废收起，钮能不能点、为什么不能。
 * 只管怎么摆；写不写得进照旧由 contracts-db.ts、contract-change-db.ts 判。
 */
import { 分段查 } from "@/lib/sql-chunk";
import { prisma } from "@/lib/prisma";
import type { 组织 } from "@/lib/project-core/org-core";
import { 是系统管理员 } from "@/lib/enterprise/permissions";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";
import { 丢单话, 不能发起话, 先撤结算话 } from "@/lib/project-core/contract-words";
import { 合同口 } from "@/packs/contract-steps";
import { 签订合同已完成, 丢了 } from "@/lib/project-core/nodes";
import { 合计合同, type 合同行 } from "@/lib/project-core/contracts";
import type { 合同操作人 } from "./contracts-db";
import type { 合同卡数据 } from "./contract-card";

type 项目 = Parameters<typeof 合同口.能发起>[1];

const 等谁: Record<string, string> = {
  待审: "有一笔变更在等财务审",
  待重审: "有一笔变更签回金额不同，在等财务重审",
  已同意: "有一笔变更财务已同意，在等项目负责人或财务传签好件",
};

export async function 合同卡变更of(me: 合同操作人, org: 组织, 行: Omit<项目, "members"> & { 已加入?: string[] }, 行们: readonly 合同行[]): Promise<合同卡数据["变更"]> {
  const p = { ...行, members: (行.已加入 ?? []).map((userId) => ({ userId })) };
  if (!合同口.有改合同() || !财务板块开着() || !签订合同已完成(p)) return undefined;
  const 原 = 合计合同(行们, p);
  // 从没录过金额的：服务端放行直接录，发起变更反而不收
  if (原.数 == null) return undefined;
  // 补录 0 金额（T-1213）照旧
  const 能补 = (!p.pooledAt && p.ownerId === me.id) || 是系统管理员(me, org);
  if (!行们.length && 能补 && 合同口.是补零(p, { contractAmount: 1 }) && !(await 合同口.取消不补零(prisma, p))) return undefined;
  const 可发起 = 合同口.能发起(me, p, org);
  if (!可发起) return { 可发起, 灰: 不能发起话 };
  if (丢了(p)) return { 可发起, 灰: 丢单话 };
  if (p.settleStatus === "已确认") return { 可发起, 灰: 先撤结算话 };
  if (!行们.length && !(原.数 > 0)) return { 可发起, 灰: "合同金额是 0，发起变更不收，请项目负责人或系统管理员直接录第一份合同" };
  const 在走 = (await 分段查(Object.keys(等谁), (段) => prisma.entContractChange.findMany({ where: { projectId: p.id, status: { in: 段 } }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 1, select: { id: true, createdAt: true, status: true } }))).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1))[0];
  return 在走 ? { 可发起, 等: 等谁[在走.status] } : { 可发起 };
}
