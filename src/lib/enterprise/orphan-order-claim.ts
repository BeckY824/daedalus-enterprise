/**
 * 占位账号名下的老订单认领（E-560 第 4 项）。
 *
 * 老订单：负责人是「（无负责人）」占位账号（lib/pool.ts 无负责人占位邮箱，不按名字认）、订单阶段、没删、不在公海、不在待分配。
 * 不让系统管理员随手指定负责人：只有销售管理、条线总管理能认领，列本人业务线的；系统管理员、普通销售、只读角色没有这一块。
 * 认领 = 在自己团队里挑一位销售（或自己）当新负责人，项目和客户转过去，没做完的待办、计划跟着搬，记换负责人和转让痕；
 * 提醒只发新负责人（actions 那边发）。没人认的原样挂着，不做作废（客户说作废要另定）。
 *
 * 不批量自动分：一次认领一个项目、一位新负责人。首页 AI 对话、批量操作都不接这件事。
 */
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 无负责人占位Id只读 } from "@/lib/no-owner-db";
import { 权限组织 } from "./org";
import { 实线下属, type 组织 } from "./org-core";
import { 企业版 } from "./switch";
import { 项目业务线 } from "./assign-line";
import { 条线的线, 条线范围of } from "./line-viewer";
import { 不能当负责人话, 只读角色, 只看的人, 是销售角色, 是系统管理员 } from "./permissions";
import { 查完再写, 库忙错误 } from "@/lib/check-then-write";
import { 转项目, 不跟着转的提醒 } from "@/lib/carry-over-db";
import { 记换负责人 } from "@/lib/owner-log-db";
import { 客户显名, 显名列 } from "./customer-title";

type 谁 = { id: string; role?: string | null };

export const 认领痕说明 = "认领历史订单（原无负责人）";

export type 待认领行 = {
  id: string; 项目名: string; customerId: string; 客户: string; 业务线: string;
  进订单时间: string | null; 创建人: string | null;
};
export type 认领结果 = { ok: true; 项目名: string; customerId: string } | { ok: false; error: string };

type 范围 = { 线: string | null; 人们: Set<string> };

/**
 * 我能认领吗、认领的范围：销售管理（团队 = 自己 + 实线下属整条链）、条线总管理（团队 = 本线的人）。
 * 系统管理员（含带标记设了线的）、只读角色、只看某人、没设角色的、普通销售都不行。线 = 我设的业务线，没设 = 不限线（同 业务线放行）
 */
export function 认领范围(me: 谁, org: 组织 | null): 范围 | null {
  if (!企业版() || !org || 是系统管理员(me, org) || 只读角色(me, org) || 只看的人(org, me.id)) return null;
  const m = org.成员.get(me.id);
  if (!m) return null;
  const 销管 = m.角色们.includes("sales_mgr");
  const 条线 = 条线的线(org, me.id);
  if (!销管 && !条线) return null;
  const 人们 = new Set<string>();
  if (销管) for (const x of [me.id, ...实线下属(org, me.id)]) 人们.add(x);
  if (条线) for (const x of 条线范围of(org, me.id)?.人们 ?? []) 人们.add(x);
  人们.add(me.id);
  // 只留能当负责人、而且是销售（或我自己）的
  for (const id of [...人们]) {
    if (id !== me.id && !是销售角色(org, id)) 人们.delete(id);
    else if (不能当负责人话(org, id)) 人们.delete(id);
  }
  return { 线: 条线 ?? m.line ?? null, 人们 };
}

const 老订单条件 = (占位: string): Prisma.ProjectWhereInput => ({
  ownerId: 占位, phase: "订单", pooledAt: null, deletedAt: null, awaitAssignAt: null,
  customer: { is: { deletedAt: null, pool: { is: null } } },
});

const 线放行 = (org: 组织, 范围线: string | null, p: { bizLine: string | null; ownerId: string }) => !范围线 || 项目业务线(p, org.成员) === 范围线;

/** 名单 + 候选（本人范围内）。没资格回空 */
export async function 待认领老订单(me: 谁): Promise<{ 行: 待认领行[]; 候选: { id: string; name: string }[] }> {
  const org = await 权限组织();
  const 范 = 认领范围(me, org);
  const 占位 = 范 ? await 无负责人占位Id只读(prisma) : null;
  if (!org || !范 || !占位) return { 行: [], 候选: [] };
  const 们 = await 看全部(() => prisma.project.findMany({
    where: 老订单条件(占位), orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { id: true, name: true, customerId: true, bizLine: true, ownerId: true, creatorId: true, customer: { select: 显名列 } },
  }));
  const 要 = 们.filter((p) => 线放行(org, 范.线, p));
  const 进订单 = new Map<string, Date>();
  if (要.length) {
    const 痕 = await prisma.projectNodeLog.findMany({ where: { projectId: { in: 要.map((p) => p.id) }, toPhase: "订单" }, orderBy: [{ at: "desc" }], select: { projectId: true, at: true } });
    for (const l of 痕) if (!进订单.has(l.projectId)) 进订单.set(l.projectId, l.at);
  }
  const 人名 = new Map((await prisma.user.findMany({ where: { id: { in: [...new Set(要.map((p) => p.creatorId))] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  const 候选 = await prisma.user.findMany({ where: { id: { in: [...范.人们] }, active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } });
  return {
    行: 要.map((p) => ({
      id: p.id, 项目名: p.name, customerId: p.customerId, 客户: 客户显名(p.customer), 业务线: 项目业务线(p, org.成员),
      进订单时间: 进订单.get(p.id)?.toISOString() ?? null, 创建人: 人名.get(p.creatorId) ?? null,
    })),
    候选,
  };
}

/** 项目列表页头入口：null = 不摆（没资格，或眼下没有要认领的）；数字 = 待认领几个 */
export async function 待认领入口(me: 谁): Promise<number | null> {
  const org = await 权限组织();
  const 范 = 认领范围(me, org);
  if (!org || !范) return null;
  const 占位 = await 无负责人占位Id只读(prisma);
  if (!占位) return null;
  const n = (await 看全部(() => prisma.project.findMany({ where: 老订单条件(占位), select: { bizLine: true, ownerId: true } }))).filter((p) => 线放行(org, 范.线, p)).length;
  return n > 0 ? n : null;
}

/**
 * 认领一个老订单：项目和客户（客户也挂占位账号时）一起转给 新，同一个事务里记换负责人、转让痕，名下没做完的待办、计划跟着搬。
 * 通知、操作日志由调用方（projects/orphan-claim/actions.ts）在提交后做
 */
export async function 认领老订单写(me: 谁, projectId: string, 新: string): Promise<认领结果> {
  const org = await 权限组织();
  const 范 = 认领范围(me, org);
  if (!org || !范) return { ok: false, error: "只有销售管理或条线总管理能认领老订单" };
  if (typeof projectId !== "string" || !projectId || typeof 新 !== "string" || !新) return { ok: false, error: "先选新负责人" };
  const 占位 = await 无负责人占位Id只读(prisma);
  if (!占位) return { ok: false, error: "这个订单已经有人认领了，刷新看看" };
  const p = await 看全部(() => prisma.project.findFirst({
    where: { id: projectId, ...老订单条件(占位) },
    select: { id: true, name: true, customerId: true, bizLine: true, ownerId: true, customer: { select: { salesOwnerId: true, lastFollowAt: true } } },
  }));
  if (!p) return { ok: false, error: "这个订单已经有人认领了，刷新看看" };
  if (!线放行(org, 范.线, p)) return { ok: false, error: "这个订单不在你的业务线里，认不了" };
  if (!范.人们.has(新)) return { ok: false, error: "新负责人要在你自己的团队里，选自己或团队里的销售" };
  const 线 = org.成员.get(新)?.line ?? null;
  if (线 && 线 !== 项目业务线(p, org.成员)) return { ok: false, error: "新负责人不在这个订单的业务线里" };

  let 做: boolean;
  try {
    做 = await 看全部(() => 查完再写(async (tx) => {
    // 事务里再核一遍：被别人先认了就不动
    const 还在 = await tx.project.count({ where: { id: p.id, ownerId: 占位, phase: "订单", awaitAssignAt: null, pooledAt: null, deletedAt: null } });
    if (!还在) return false;
    // 只转这一个项目（同客户别线订单、线索 / 商机阶段的占位项目、待分配的不跟着转）
    await 转项目(tx, { id: p.id, ownerId: 占位, pooledAt: null, deletedAt: null }, 新, me.id, true, 认领痕说明);
    // 客户也挂占位账号才转客户（客户已经有真负责人的，只转项目）
    const 换 = await tx.customer.updateMany({ where: { id: p.customerId, salesOwnerId: 占位 }, data: { salesOwnerId: 新 } });
    if (换.count) {
      await 记换负责人(tx, [{ customerId: p.customerId, from: 占位, to: 新 }], me.id, "assign", new Map([[p.customerId, { 原因: 认领痕说明, 最近跟进: p.customer.lastFollowAt ?? null, 重复咨询: null }]]));
      await tx.followPlan.updateMany({ where: { customerId: p.customerId, ownerId: 占位, done: false }, data: { ownerId: 新 } });
      await tx.task.updateMany({ where: { customerId: p.customerId, ownerId: 占位, done: false, AND: 不跟着转的提醒("assign") }, data: { ownerId: 新 } });
    }
    return true;
  }, { timeout: 30_000 }));
  } catch (e) {
    // 抢锁超时 / 事务超时：什么都没改，给友好提示（照 check-then-write）
    if (e instanceof 库忙错误) return { ok: false, error: e.message };
    throw e;
  }
  if (!做) return { ok: false, error: "这个订单已经有人认领了，刷新看看" };
  return { ok: true, 项目名: p.name, customerId: p.customerId };
}
