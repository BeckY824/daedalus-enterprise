/**
 * 删客户的拦法和「在传进来的事务里删」（从 customers/actions.ts 原样搬出，T-1025）：直接删（deleteCustomers）和同意删除申请（delete-request.ts）共用一份。
 * 权限、操作日志、通知、刷新都在调用方；这里只查拦法、进回收站。
 */
import type { Prisma } from "@/generated/prisma";
import { 分段查 } from "@/lib/sql-chunk";
import { 看全部 } from "@/lib/team-scope";
import { 软删开着, 软删客户 } from "./soft-delete";
import { 有同事在推的客户, 同事在推不能删话, 同事在推项目说法 } from "@/lib/biz-core/colleague-projects";
import { 交接中的客户 } from "@/lib/biz-core/handover-db";
import { 客户显名, 显名列 } from "@/lib/biz-core/customer-title";
import { 公海名打码 } from "@/lib/biz-core/phone-mask";
import { 客户的项目数 } from "@/lib/project-core/db";

/** 拦法不过：抛它，整笔回滚；message 就是给人看的话 */
export class 客户删除阻塞 extends Error {}

/**
 * 管 = 企业版系统管理员（P-判定-03）：同事负责的项目也一起删，不挡。
 * 当负责人 = 按这个人当客户负责人判「同事」（同意删除申请时按申请人判：客户可能已被系统收回公海，负责人一格是占位账号）；不传 = 客户现在的负责人
 */
export async function 删除依赖错误(db: Prisma.TransactionClient, ids: string[], 客户叫法: string, 管 = false, 当负责人?: string): Promise<string | null> {
  // 提示里叫显名（全称选填，11-19）：name 换成显名，下面只拿来拼话
  const visible = (await 分段查(ids, (段) => db.customer.findMany({ where: { id: { in: 段 } }, select: { ...显名列, salesOwnerId: true, pool: { select: { customerId: true } } } }))).map((c) => ({ id: c.id, salesOwnerId: 当负责人 ?? c.salesOwnerId, name: 公海名打码(客户显名(c), !!c.pool) }));
  if (!visible.length) return null;
  // 企业版 P-删-10：转让交接等接手人确认的客户不能删（不然接手人确认时客户已在回收站）；系统管理员也一样，先撤回交接
  if (软删开着()) {
    const 中 = await 交接中的客户(visible.map((c) => c.id), db);
    if (中.size) {
      const 名 = visible.filter((c) => 中.has(c.id)).map((c) => `「${c.name}」`).join("、");
      return `${名}正在转让交接中（等审核或接手人确认），不能删；要删先撤回交接${visible.length > 1 ? "，整批已阻止" : ""}`;
    }
  }
  // 企业版 P-删-05（11-05）：名下有同事负责、还没结束的项目先挡；结束了的跟着客户进回收站
  if (软删开着() && !管) {
    const 有 = await 有同事在推的客户(db, visible);
    if (有.size) {
      // E-1016：被拦的同事项目写项目名和负责人（Even 12-08 选 A；原来只写「有同事负责…的项目」）
      const 被拦 = visible.filter((c) => 有.has(c.id));
      return 同事在推不能删话(被拦.map((c) => c.name), 客户叫法, await 同事在推项目说法(db, 被拦, 被拦.length > 1));
    }
  }
  // 项目模式（2026-10-23）：级联会把项目连同节点变更一起删掉，挂着项目的客户先拦；没开过项目模式的工作区这里查出来永远是空。
  // 企业版删客户是进回收站（P9）：项目跟着客户一起进、一起回来，不拦
  const 项目数 = 软删开着() ? new Map<string, number>() : await 看全部(() => 客户的项目数(visible.map((c) => c.id), db));
  if (项目数.size) {
    const 说 = visible.filter((c) => 项目数.has(c.id)).map((c) => `「${c.name}」名下还有 ${项目数.get(c.id)} 个项目`);
    return 说.length === 1 && visible.length === 1
      ? `${说[0]}，先删项目再删${客户叫法}`
      : `${说.join("；")}，整批已阻止。先删项目再删${客户叫法}`;
  }
  // 已授权的父档案可能被不可见的下游引用；检查依赖但只返回所选父档案姓名。
  const blocked = await 看全部(() => 分段查(visible.map((c) => c.id), (段) => db.customer.findMany({ where: { id: { in: 段 }, OR: [{ referrals: { some: {} } }, { attributedCustomers: { some: {} } }] }, select: { id: true } })));
  if (!blocked.length) return null;
  const idsBlocked = new Set(blocked.map(c => c.id));
  return `以下${客户叫法}仍是其他档案的推荐来源或业绩归属，删除会断开推荐链，整批已阻止：${visible.filter(c => idsBlocked.has(c.id)).map(c => c.name).join("、")}。请先调整下游档案的推荐人或业绩归属，再删除。`;
}

/** 在 tx 里删（进回收站）：拦法不过抛 客户删除阻塞；回删了几位（0 = 都已经不在了）。管 只给系统管理员直接删用，同意申请时不能传 true */
export async function 删客户内(tx: Prisma.TransactionClient, ids: string[], 选: { 客户叫法: string; 操作人: { id: string }; 管: boolean; 时刻: Date; 当负责人?: string }): Promise<number> {
  const 错 = await 删除依赖错误(tx, ids, 选.客户叫法, 选.管, 选.当负责人);
  if (错) throw new 客户删除阻塞(错);
  return 软删客户(tx, ids, 选.时刻, 选.操作人);
}
