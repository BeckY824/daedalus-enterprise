import { 名字打码页 } from "@/lib/enterprise/name-mask";
import "../../customers/[id]/detail-1210.css"; import { requireUser } from "@/lib/auth";
import { 权限组织 } from "@/lib/enterprise/org";
import { 只读角色 } from "@/lib/enterprise/permissions";
import { 待我批的放回, 每日上限, 退回记录, 退回记录范围 } from "@/lib/enterprise/release-cap";
import NoAccessPage from "@/components/NoAccessPage";
import ReleaseApprovalView from "./ReleaseApprovalView";
import { 待我审的划转行 } from "../../projects/legacy-transfer-slot";
import { LegacyTransferList } from "../../projects/LegacyTransfer";

export const dynamic = "force-dynamic";

/**
 * 「放回公海审批」页（E-612）：限额时期（原 20 条 / 人 / 日）超出的挂在这里等直属上级批（直属上级没有 / 已离职 = 总管理批）。
 * 逐条或整批批准、驳回（驳回要写理由）；批准前线索仍在申请人名下。历史留存项目划转的待审申请（T-0219）也在这一页，有才出。入口：放回审批的站内通知（同时推飞书）。只在企业版有；只读管理员没有这一页
 */
async function ReleaseApprovalPage() {
  const me = await requireUser();
  const org = await 权限组织(); // 不是企业版 = null：说「功能还没打开」
  if (!org) return <NoAccessPage 类型="未打开" />;
  if (只读角色(me, org)) return <NoAccessPage 类型="无权限" 找谁="系统管理员" />;
  const 行们 = (await 待我批的放回(me, org)).map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }));
  // E-990：不限量后仍可查「谁哪天退回了几条」（只读）：系统管理员看全部，条线总管理只看本线的人，其他角色没有
  const 范围 = 退回记录范围(me, org);
  const 记录 = 范围 ? await 退回记录(30, new Date(), 范围 === "全部" ? undefined : 范围) : null;
  const 划转们 = await 待我审的划转行(me, org);
  return <ReleaseApprovalView 划转={划转们.length ? <LegacyTransferList 行们={划转们} /> : null} 行们={行们} 上限={await 每日上限()} 记录={记录} />;
}

export default 名字打码页(ReleaseApprovalPage);
