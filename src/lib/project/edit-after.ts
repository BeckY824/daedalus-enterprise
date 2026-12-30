/** 改项目 提交以后补做的两件（负责人已经改成了，出错只记日志、不往外抛）。从 db.ts 搬出来 */
import type { EntTransferObjection } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { 项目直转后作废移交 } from "@/lib/enterprise/project-handover-void";
import { 自动记已退回后补 } from "@/lib/enterprise/objection-judge";

export async function 改项目后补(我: string, projectId: string, 换走: { 原: string; 新: string } | null, 自动退回: readonly EntTransferObjection[]): Promise<void> {
  // 上级、管理直接转走了正在移交的项目：那张移交单跟着作废，或只去掉这一个（T-1777）
  if (换走) await 项目直转后作废移交(我, projectId, 换走.原, 换走.新);
  if (!自动退回.length) return;
  // 12-22 审查 M1：自动记成「已退回」的补留痕和通知（同「已手工退回」按钮）
  try {
    const 名 = (await prisma.user.findUnique({ where: { id: 我 }, select: { name: true } }))?.name ?? "系统管理员";
    await 自动记已退回后补({ id: 我, name: 名 }, 自动退回);
  } catch (e) { console.warn("[异议] 自动记已退回后补没做完：", e); }
}
