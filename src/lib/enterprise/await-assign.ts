/**
 * 新建线索后「待分配」（2026-11-01 清单 A7 / A10）：项目建好留在新线索、没有负责人，等市场管理 / 销售管理 / 总管理员手动分。
 *
 * Project.ownerId 不能空，待分配时还是建的人占着那一格；awaitAssignAt 记下「从这一刻起待分配」，
 * 新线索列表按它摆成「待分配」，自动分配挑人时不把建的人当现负责人跳过。凡换负责人就清掉（P-转-21，lib/project-core/owner-write.ts 换负责人）。
 *
 * - 分配方式选自动分配、业务线是「暂不分配」：建好直接待分配，不发提醒（本来就是要等人分）。
 *   分配方式选「暂不分配」不来这里：建的人自己负责、落在潜客培育（P-转-03、X-90，after-create-assign.ts）
 * - 自动分配没分出去（这条业务线没人可分）：待分配，并提醒市场管理、销售管理、总管理员（A10）
 *
 * 只有企业版；开关关着什么都不写
 */
import { 分段查 } from "@/lib/sql-chunk";
import { 待分配不能动 } from "@/lib/biz-core/await-assign-text";
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 有规矩 } from "@/lib/house-rules";
import { 占着待分配 } from "@/lib/biz-core/permissions";
import { 发待分配提醒, 满额提醒收件人 } from "./lead-full-notice";
import type { 组织 } from "@/lib/project-core/org-core";

export async function 标待分配(
  projectId: string,
  提醒: { org: 组织; 名: string; 谁建的: string; 为什么: string } | null,
  今 = new Date(),
): Promise<boolean> {
  if (!有规矩("线索分配")) return false;
  // 写不套点击人的写范围（看全部）：入口已查过他能不能分；条线总管理对条线里非下属的新线索可读不可写，套着就悄悄写不进（11-21 审查）
  const 标上 = (await 看全部(() => prisma.project.updateMany({ where: { id: projectId, phase: "线索", result: null, pooledAt: null }, data: { awaitAssignAt: 今 } }))).count === 1;
  if (!标上) return false;
  // 提醒没发出去不能连累已经建好的项目
  if (提醒) await 发待分配提醒(提醒.org, [{ id: projectId, 名: 提醒.名 }], 提醒.谁建的, 提醒.为什么, 今).catch((e) => console.error("[待分配提醒] 没发出去", e));
  return true;
}

/**
 * 这家客户是不是被一条待分配的线索占着（X-87）：客户负责人就是那条待分配线索里占着负责人一格的建的人。
 * 是 = 这家客户其实还没有负责人，同号协同按没有负责人办（写进客户、通知能分配的人、不邀请不通知建的人）。回那条项目
 */
export async function 待分配占着(db: Prisma.TransactionClient | typeof prisma, customerId: string, salesOwnerId: string): Promise<{ id: string } | null> {
  return db.project.findFirst({
    where: { customerId, ownerId: salesOwnerId, awaitAssignAt: { not: null }, phase: "线索", result: null, pooledAt: null, deletedAt: null },
    orderBy: { awaitAssignAt: "desc" },
    select: { id: true },
  });
}

/**
 * 待分配期间占着负责人一格的人（建的人）只能看和改字段，不能初判、推进、删除（P-转-21、X-68，11-10 定）。
 * 是 = 拦。认的是占位的人（ownerId），不是 creatorId：离职交接后接手人占着的待分配同样拦。
 * 能分配的人、系统管理员不是占位的人，照各自原来的权限；进了公海（pooledAt）的不算待分配
 */
export function 待分配占位(me: { id: string }, p: { ownerId: string; awaitAssignAt?: Date | null; pooledAt?: Date | null }): boolean {
  return 占着待分配(me, p);
}
export { 待分配不能动 };
/** 待分配占位人发起客户转让被拦时的原因话（12-01 清单第 3 项） */
export const 待分配不能转让 = "这位客户下有你先占着的待分配新线索，分给负责人以前不能转让这位客户";
/** 接手人确认时被拦：原负责人还占着待分配新线索 */
export const 待分配转让不能生效 = "原负责人在这位客户下还有待分配的新线索，分出去之前这笔转让不能生效";

/**
 * 这几位客户里，哪几位下面有我占着的待分配项目（P-转-21、29M：待分配期间建的人不能转让）。
 * 客户转让（批量、编辑、就地改、客户页）和接手人确认都按它拦；放回公海不拦（放回即清待分配标记，见 permissions.ts 能放回公海）。
 * 看全部：限定层按负责人滤，占位人自己的项目本来看得到，但查漏了就放过去了，所以不限定
 */
export async function 待分配占位的客户(db: Prisma.TransactionClient | typeof prisma, 人: string, customerIds: string[]): Promise<Set<string>> {
  if (!有规矩("线索分配") || !customerIds.length) return new Set();
  // 带「不为空」的 IN 过 999 位 Prisma 拆不了批：每段 500 位查
  const 们 = await 分段查(customerIds, (段) => 看全部(() => db.project.findMany({ where: { customerId: { in: 段 }, ownerId: 人, awaitAssignAt: { not: null }, pooledAt: null, deletedAt: null }, select: { customerId: true } })));
  return new Set(们.map((p) => p.customerId));
}

/**
 * 待分配占位的客户 的内存版：用调用方已读出的这位客户名下的项目判（客户详情页，省一次查库）。同一口径：项目 ownerId=我、awaitAssignAt 有值、不在公海、没删。
 * 服务端拦截仍走查库版
 */
export function 占着待分配的项目在内(人: string, 项目们: readonly { ownerId: string; awaitAssignAt?: Date | null; pooledAt?: Date | null; deletedAt?: Date | null }[]): boolean {
  if (!有规矩("线索分配")) return false;
  return 项目们.some((p) => p.ownerId === 人 && !!p.awaitAssignAt && !p.pooledAt && !p.deletedAt);
}

/** 能分配待分配线索的人：市场管理、销售管理、总管理员（同待分配提醒的收件人，A7 / A10） */
export function 能分配的人们(org: 组织): string[] {
  return 满额提醒收件人(org, "待分配");
}
