/**
 * 沟通附件（沟通记录上的截图、录音）谁能删（客户 E-490 第 6 条「30 分钟内本人可删，超时找系统管理员」，P-删-11）：
 *   - 上传人本人：上传（写进系统）后 30 分钟内
 *   - 系统管理员：任何时候
 *   - 其他人一律不行，项目 / 客户的负责人（含身为负责人的管理）也不行；超时后只剩系统管理员
 * 沟通附件以外的附件（项目、联系人、线索）不走这条，仍按 P-删-04（能编辑这一行的人才能删）。
 * 30 分钟按附件入库时刻（createdAt，服务器时间）算。服务端 api/attachments/access.ts 认沟通 和页面（projects/[id]/load.ts 给每个附件带 可删）同一处。
 */
import type { 组织 } from "./org-core";
import { 是系统管理员 } from "./permissions";

import { 沟通附件本人删分钟 } from "../attachment-rules";
export { 沟通附件本人删分钟 };
export const 沟通附件超时话 = `上传超过 ${沟通附件本人删分钟} 分钟了，只有系统管理员能删，请找系统管理员`;
export const 沟通附件非本人话 = `沟通里的附件只有上传的人（${沟通附件本人删分钟} 分钟内）或系统管理员能删`;

export type 删权 = { 可删: true; 依据: "系统管理员" | "上传人本人" } | { 可删: false; 话: string };

export function 沟通附件删截止(a: { createdAt: Date }): Date {
  return new Date(a.createdAt.getTime() + 沟通附件本人删分钟 * 60_000);
}

/** 纯函数（测试直接用）。userId = 上传的人（老附件可能没有，没有就只剩系统管理员） */
export function 沟通附件删权of(me: { id: string }, org: 组织 | null, a: { userId: string | null; createdAt: Date }, 现在: Date = new Date()): 删权 {
  if (是系统管理员(me, org)) return { 可删: true, 依据: "系统管理员" };
  if (!a.userId || a.userId !== me.id) return { 可删: false, 话: 沟通附件非本人话 };
  if (现在.getTime() > 沟通附件删截止(a).getTime()) return { 可删: false, 话: 沟通附件超时话 };
  return { 可删: true, 依据: "上传人本人" };
}
