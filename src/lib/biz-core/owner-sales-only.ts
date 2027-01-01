/**
 * 已分出的客户 / 项目，负责人只能是销售（T-0226，E-1107 第 19、20 题，Even 12-09 裁决）。
 *
 * 口径：市场把客户 / 项目分出去之后，除「潜客培育」外的阶段，负责人只能是销售角色（sales、sales_mgr），不能是市场或别的角色。
 * 「已分出」的项目 = 没删、不在公海、不是待分配（还占在建的人手里）、没结局、且不是停在 线索 · 潜客培育。
 *   潜客培育（含后售培育）是建的人自己跟，不算分出；待分配 / 公海没有真负责人，也不算。
 * 「已分出」的客户 = 名下有至少一个已分出的项目（客户负责人跟着项目走，P-转-03）。
 *
 * 只拦「新写入」：写入口把负责人换成非销售时拒绝；上线时库里已有的违规行不自动改，只由 scripts/check-owner-sales-only.mjs 列出。
 * 同一条口径有两份：这里（服务端各写入口）和 scripts/check-owner-sales-only.mjs（只读核查），tests/owner-sales-only.test.ts 核两边一致。
 * 不是企业版（org = null）不拦。
 */
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 同名们 } from "@/lib/project-core/stage-dict";
import { 权限组织 } from "@/lib/biz-core/org";
import { 是销售角色 } from "@/lib/biz-core/permissions";
import type { 组织 } from "@/lib/project-core/org-core";

export const 分出后只能销售话 = "这条已经由市场分出去了，负责人只能是销售或销售管理，不能是市场或别的角色";
export const 客户分出后只能销售话 = "这位客户名下已有分出去的项目，负责人只能是销售或销售管理，不能是市场或别的角色";

/** 已分出的项目（where 形态）。不含「没删」以外的客户条件 */
export const 已分出的项目 = {
  deletedAt: null,
  pooledAt: null,
  awaitAssignAt: null,
  result: null,
  NOT: 同名们("潜客培育").map((n) => ({ phase: "线索", node: n })),
} satisfies Prisma.ProjectWhereInput;

/** 公海分配（领出公海）用：公海里的项目一出公海就是已分出，所以不看 pooledAt */
export const 出公海后算已分出的项目 = {
  deletedAt: null,
  awaitAssignAt: null,
  result: null,
  NOT: 同名们("潜客培育").map((n) => ({ phase: "线索", node: n })),
} satisfies Prisma.ProjectWhereInput;

/** 同 已分出的项目 的纯函数版（给已读出的行用） */
export function 是已分出的项目(p: { phase: string; node: string; result: string | null; pooledAt?: Date | null; awaitAssignAt?: Date | null; deletedAt?: Date | null }): boolean {
  return !p.deletedAt && !p.pooledAt && !p.awaitAssignAt && p.result == null && !(p.phase === "线索" && 同名们("潜客培育").includes(p.node));
}

type Db = Prisma.TransactionClient | typeof prisma;

/** 纯判：接手人在组织里是不是销售角色（不是企业版 = 都算） */
export function 接手人是销售(org: 组织 | null, userId: string): boolean {
  return !org || 是销售角色(org, userId);
}

/**
 * 把这些项目的负责人换成 userId 前过一道：任一条是已分出的、而 userId 不是销售 → 回拒绝的话；放行 = null。
 * 项目已经归 userId 的不算「换」，不拦（不改变现状）
 */
export async function 项目分出后只能销售(userId: string, projectIds: string[], db: Db = prisma, org?: 组织 | null, 含公海 = false): Promise<string | null> {
  const o = org === undefined ? await 权限组织() : org;
  if (!o || !projectIds.length || 接手人是销售(o, userId)) return null;
  const 行们 = await 分段查(projectIds, (段) => 看全部(() => db.project.findMany({ where: { id: { in: 段 }, ownerId: { not: userId }, ...(含公海 ? 出公海后算已分出的项目 : 已分出的项目) }, select: { id: true } })));
  return 行们.length ? 分出后只能销售话 : null;
}

/**
 * 把这些客户的负责人换成 userId 前过一道：任一位名下有已分出的项目、而 userId 不是销售 → 回拒绝的话；放行 = null。
 * 客户已经归 userId 的不算「换」，不拦
 */
export async function 客户分出后只能销售(userId: string, customerIds: string[], db: Db = prisma, org?: 组织 | null, 含公海 = false): Promise<string | null> {
  const o = org === undefined ? await 权限组织() : org;
  if (!o || !customerIds.length || 接手人是销售(o, userId)) return null;
  const 行们 = await 分段查(customerIds, (段) => 看全部(() => db.customer.findMany({ where: { id: { in: 段 }, salesOwnerId: { not: userId }, deletedAt: null, projects: { some: 含公海 ? 出公海后算已分出的项目 : 已分出的项目 } }, select: { id: true } })));
  return 行们.length ? 客户分出后只能销售话 : null;
}

/** 这个人名下有没有已分出的客户 / 项目（离职交接按「名下全部」发起、平均移交挑接手人时用） */
export async function 名下有已分出的(fromId: string, db: Db = prisma): Promise<boolean> {
  const 项目 = await 看全部(() => db.project.count({ where: { ownerId: fromId, ...已分出的项目 } }));
  if (项目 > 0) return true;
  return (await 看全部(() => db.customer.count({ where: { salesOwnerId: fromId, deletedAt: null, projects: { some: 已分出的项目 } } }))) > 0;
}

/**
 * 交接（转让申请移交、离职交接）要把这批东西交给 toId 前的一道。范围按要交的东西给：客户 id、项目 id，或「名下全部」（fromId）。
 * toId 是销售 = 放行；不是销售而这批里有已分出的 = 回拒绝的话
 */
export async function 交接分出后只能销售(toId: string, 范围: { 客户?: readonly string[]; 项目?: readonly string[]; 名下全部?: string }, db: Db = prisma): Promise<string | null> {
  const org = await 权限组织();
  if (!org || 接手人是销售(org, toId)) return null;
  if (范围.名下全部 && (await 名下有已分出的(范围.名下全部, db))) return 分出后只能销售话;
  return (await 客户分出后只能销售(toId, [...(范围.客户 ?? [])], db, org)) ?? (await 项目分出后只能销售(toId, [...(范围.项目 ?? [])], db, org));
}
