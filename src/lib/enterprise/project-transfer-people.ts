// 项目详情页「项目转让 / 换负责人」下拉列哪些人（从 projects/[id]/load.ts 拆出）
import { 能申请跨线 } from "./cross-line-transfer";
import { 原负责人在市场手里 } from "./market-transfer";
import type { 组织 } from "@/lib/project-core/org-core";
import { 对象的线, 只留同线 } from "@/lib/biz-core/owner-same-line-core";

/** T-1752、T-1777：能申请跨线的人（负责人本人要过审核，上级、管理当场）两条线都列，和服务端同一个判断，转时在框里确认业务线；其余只列同线和现任 */
export function 转项目可选的人<T extends { id: string }>(候选: T[], org: 组织, 我: string, p: { ownerId: string; bizLine: string | null; pooledAt: Date | null }): T[] {
  if (!p.pooledAt && !原负责人在市场手里(org, p.ownerId) && 能申请跨线(org, 我, p.ownerId)) return 候选;
  const 线 = 对象的线({ bizLine: p.bizLine, ownerId: p.ownerId, 在公海: !!p.pooledAt }, org);
  return 候选.filter((u) => u.id === p.ownerId || 只留同线([u], org, 线).length > 0);
}
