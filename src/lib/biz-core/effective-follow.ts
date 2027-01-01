/** 什么算有效沟通（纯判定，T-1798） */
import { 有内容的沟通, type 判定词表, type 沟通附件 } from "@/lib/biz-core/tri-state-quota";
import { 同号标题, 同号节点 } from "@/lib/project-core/same-number-mark";

/** 跟进任务、跟进提醒不是沟通（超时转的有效沟通不认它们） */
export const 不是沟通的类型: readonly string[] = ["TASK", "REMIND"];

/**
 * 超时未跟进自动转认的有效沟通（11-20 用户定，reply-overdue.ts 按时、按分配、之前跟过三处同一套，只此一份）：
 * 不是跟进任务 / 跟进提醒（TASK / REMIND）、不是同号再次录入的系统留痕（标题以 同号标题 开头，或挂项目的节点是 同号节点）、
 * 有内容（空的、占位式的不算，有内容的沟通）。记录人是不是负责人本人由调用方再判。
 * 节点 = 这条沟通挂在项目上的节点（没挂项目 = null）
 */
export function 是有效沟通(
  f: { type: string; title: string | null; content: string | null; dup?: unknown; createdAt?: Date; 附件?: 沟通附件 }, 节点: string | null | undefined, 占位词: 判定词表,
): boolean {
  return !不是沟通的类型.includes(f.type) && !(f.title ?? "").startsWith(同号标题) && 节点 !== 同号节点 && 有内容的沟通(f.content, { 占位词, 重复上一条: !!f.dup, 写入: f.createdAt, 附件: f.附件 });
}
