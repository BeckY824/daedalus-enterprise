/**
 * 改业务角色前先报名下还有什么（T-1503）：原来有销售角色、改完没有了，而名下还有在手客户 / 没结束的项目 / 没完成的待办，先回这一句等人确认。
 * 为什么问：改成市场的，之后再转客户时待办不跟着走（P-转-10）；改成教练、只读的，自己办不了这些活。改成总管理照样能办，调用方不问。公海里的客户、公海和已结束的项目不算，删掉的客户连同它的项目、待办也不算
 */
import type { Prisma } from "@/generated/prisma";
import { 项目不在公海 } from "@/lib/project-core/pool-cond";
import { 看全部 } from "@/lib/team-scope";

export type 名下提醒 = { 话: string; 去处?: { 字: string; 链接: string } };

/** 名下什么都没有回 null。带项目 = 开着项目模式（调用方在事务外读好）；改成市场 = 新角色算市场，待办那半句只对这种说 */
export async function 改角色名下提醒(tx: Prisma.TransactionClient, 人: { id: string; name: string }, 带项目: boolean, 改成市场: boolean): Promise<名下提醒 | null> {
  const ownerId = 人.id;
  const { 客户, 项目, 待办 } = await 看全部(async () => ({
    客户: await tx.customer.count({ where: { salesOwnerId: ownerId, pool: { is: null }, deletedAt: null } }),
    项目: 带项目 ? await tx.project.count({ where: { ownerId, ...项目不在公海, result: null, customer: { deletedAt: null } } }) : 0,
    待办: await tx.task.count({ where: { ownerId, done: false, customer: { deletedAt: null } } }),
  }));
  const 有 = [客户 && `${客户} 位客户`, 项目 && `${项目} 个项目`, 待办 && `${待办} 条待办`].filter(Boolean);
  if (!有.length) return null;
  const 参 = `ownerId=${encodeURIComponent(ownerId)}`;
  return {
    话: `${人.name}名下还有 ${有.join("、")}。${改成市场 ? (待办 ? "改了角色后，再转客户时这些待办不会跟着走，" : "") : "改了角色后，TA 自己办不了这些，"}建议先转走再改。`,
    // 没有客户时不带去空的客户列表：有项目去项目列表，只剩待办就不带
    去处: 客户 ? { 字: "看他名下的客户", 链接: `/customers?${参}` } : 项目 ? { 字: "看他名下的项目", 链接: `/projects?${参}` } : undefined,
  };
}
