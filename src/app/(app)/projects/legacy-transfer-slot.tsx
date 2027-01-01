import type { ReactNode } from "react";
import { beijingDay } from "@/lib/business-clock";
import { 权限组织 } from "@/lib/enterprise/org";
import type { 组织 } from "@/lib/project-core/org-core";
import type { 谁 } from "@/lib/enterprise/permissions";
import { 待我审的划转, 项目页划转状态 } from "@/lib/enterprise/legacy-transfer";
import { 生效组织规则 } from "@/lib/project-core/org-rules-store";
import { 字典of } from "@/lib/project-core/nodes";
import { LegacyTransferCard, type 划转态, type 划转行 } from "./LegacyTransfer";

const 日 = (d: Date | null) => (d ? beijingDay(d) : null);
const 字典 = async () => 字典of(true, (await 生效组织规则()).阶段.出口叫法);

/** 项目页顶上的「历史留存」那一格（T-0219）：服务端读好递给详情组件（同 cold-choice-slot）；不是留存项目 = null。读不出来不挡整页 */
export async function 划转口(me: 谁, projectId: string, 嵌入 = false): Promise<ReactNode> {
  const org = await 权限组织();
  if (!org) return null;
  const r = await 项目页划转状态(me, org, projectId, await 字典(), new Date()).catch((e) => { console.error("[历史留存划转] 项目页没读出来", e); return null; });
  if (!r) return null;
  const { 待审核: 待, 原签约日期, ...其余 } = r;
  const 态: 划转态 = { ...其余, 原签约日期: 日(原签约日期), 待审核: 待 ? { ...待, 签约日期: 日(待.签约日期), 申请时间: 待.申请时间.toISOString() } : null };
  return <LegacyTransferCard projectId={projectId} 态={态} 嵌入={嵌入} />;
}

/** 等我审的划转申请（审核页、首页待办同一份）；读不出来当没有，不挡整页 */
export async function 待我审的划转行(me: 谁, org: 组织 | null): Promise<划转行[]> {
  if (!org) return [];
  const 们 = await 待我审的划转(me, org, await 字典(), new Date()).catch((e) => { console.error("[历史留存划转] 待审的没读出来", e); return []; });
  return 们.map((r) => ({ ...r, 签约日期: 日(r.签约日期), 申请时间: r.申请时间.toISOString() }));
}
