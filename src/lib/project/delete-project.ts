/** 删项目的拦法和「在传进来的事务里删」（从 db.ts 搬出，T-1025）：直接删（删项目）和同意删除申请（delete-request.ts）共用一份。权限、日志、通知都在调用方 */
import type { Prisma } from "@/generated/prisma";
import { 看全部 } from "@/lib/team-scope";
import type { 谁 } from "@/lib/biz-core/permissions";
import { 软删一条 } from "@/lib/enterprise/soft-delete";
import { 项目变了 } from "@/lib/enterprise/assign-write";
import { 移交中的项目, 项目移交中话 } from "@/lib/enterprise/handover-db";
import { 跟着项目重算, type 客户状态自动 } from "@/lib/enterprise/cust-status-auto-db";
import { 待分配占位, 待分配不能动 } from "@/lib/enterprise/await-assign";
import { 步叫法 } from "@/lib/project-core/lead-verify-words";
import { 放弃没发出的录音 } from "@/lib/biz-core/pool-owner";
import { 项目们撤培育计划 } from "@/lib/project-core/nurture-plan";

export type 删项目行 = { id: string; name: string; customerId: string; ownerId: string; pooledAt: Date | null; awaitAssignAt: Date | null };

export const 最后项目话 = "这是客户名下最后一个项目，不能单删；要删就删客户";

/** 企业版删项目的拦法（待分配、交接中、验证中、最后一个项目）；不拦 null。按谁判 = 待分配占位认谁：直接删是动手的人，删除申请是申请人 */
export async function 项目删除拦(tx: Prisma.TransactionClient, p: 删项目行, 按谁判: 谁): Promise<string | null> {
  // 待分配期间占着负责人一格的建的人不能删（P-转-21、X-68）；系统管理员照删
  if (待分配占位(按谁判, p)) return 待分配不能动;
  // 状态拦（X-74、P-删-10）：交接中客户的项目、验证中的线索不能删；客户只剩这一个项目不能单删（M-公海-14 不再有零项目客户）
  const 移交种 = (await 移交中的项目([p], tx)).get(p.id);
  if (移交种) return `${项目移交中话(移交种)}，先撤回交接或等接手人确认再删`;
  const 验 = await 看全部(() => tx.entLeadVerify.findUnique({ where: { projectId: p.id }, select: { pending: true } }));
  if (验?.pending) return `这条线索在验证中（等${步叫法[验.pending] ?? 验.pending}），不能删；验证走完再删`;
  if (!(await 看全部(() => tx.project.count({ where: { customerId: p.customerId, id: { not: p.id } } })))) return 最后项目话;
  return null;
}

/** 在 tx 里把一个项目放进回收站（拦法、权限调用方先查过）；回 false = 已经不在了。提交后调用方要 忘掉企业版范围 */
export async function 删项目内(tx: Prisma.TransactionClient, 操作人: 谁, 状态开: Awaited<ReturnType<typeof 客户状态自动>>, p: { id: string; customerId: string }, 时刻 = new Date()): Promise<boolean> {
  if (!(await 软删一条(tx, "Project", p.id, 时刻))) return false;
  // 进回收站：判 MQL 不合格自动建、没完成的培育计划一起撤（E-396；从回收站恢复项目不重建）
  await 项目们撤培育计划(tx, 操作人, [p.id]);
  // 录音点评（PR6）：进回收站的项目上没发出的录音一起放弃（文件、通知清理一轮接着做）
  await 放弃没发出的录音(tx, [p.id], 时刻); // 同一个时刻：回收站恢复时按它放回
  // 进了回收站的项目不算进客户状态
  await 跟着项目重算(tx, 状态开, [p.customerId]);
  await 项目变了(tx, [p.customerId]); // 1213A-B4：项目删了，客户分配方式按剩下的项目重算（剩下没有有值的 = 保持原值）
  return true;
}
