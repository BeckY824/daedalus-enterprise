import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { 企业版 } from "@/lib/enterprise/switch";
import { 权限组织 } from "@/lib/enterprise/org";
import { 只读角色 } from "@/lib/enterprise/permissions";
import { 待我批的放回, 每日上限 } from "@/lib/enterprise/release-cap";
import ReleaseApprovalView from "./ReleaseApprovalView";

export const dynamic = "force-dynamic";

/**
 * 「放回公海审批」页（E-612）：单人单日放回公海超过 20 条，第 21 条起挂在这里等直属上级批（直属上级没有 / 已离职 = 总管理批）。
 * 逐条或整批批准、驳回（驳回要写理由）；批准前线索仍在申请人名下。入口：放回审批的站内通知（同时推飞书）。只在企业版有；只读管理员没有这一页
 */
export default async function ReleaseApprovalPage() {
  const me = await requireUser();
  if (!企业版()) notFound();
  const org = await 权限组织();
  if (!org || 只读角色(me, org)) notFound();
  const 行们 = (await 待我批的放回(me, org)).map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }));
  return <ReleaseApprovalView 行们={行们} 上限={每日上限} />;
}
