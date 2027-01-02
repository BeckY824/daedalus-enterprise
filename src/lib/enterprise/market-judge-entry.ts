/**
 * 市场判定（E-951）接进建线索入口的公共一步：开关开 + 操作人是市场成员 → 入参必带判定，校验过了在建项目同一事务里记一行；
 * 开关关或不是市场成员（只看角色，org-core 角色们算市场成员：市场管理 / 渠运、不兼销售 / 销售管理；设了「只看某人」的照判；兼职不用判，E-1349 / E-1353）= 不认、不拦、不记，行为完全不变。口径见 market-judge-core.ts
 */
import type { Prisma } from "@/generated/prisma";
import { 读组织 } from "@/lib/biz-core/org";
import { 角色们算市场成员 } from "@/lib/project-core/org-core";
import { 市场判定开着, 记市场判定 } from "@/lib/biz-core/market-judge";
import { 认市场判定, 判不合格, type 认好的判定 } from "@/lib/biz-core/market-judge-core";
import { 终止进程 } from "@/lib/project/db";
import { recordAudit } from "@/lib/audit";
import { 收原因, 收手写 } from "@/lib/biz-core/reason-write";
import { 无效说明前缀 } from "./reason-class";
import { 带止 } from "@/lib/biz-core/reason-class-read";

type 谁 = Parameters<typeof 终止进程>[0] & Parameters<typeof recordAudit>[0]["user"];

/** 这个人要不要判（开关开 + 角色是纯市场；只看角色，「只看某人」不影响）。首页背调、闸共用 */
export async function 要判市场(userId: string | null | undefined): Promise<boolean> {
  if (!userId || !(await 市场判定开着())) return false;
  return 角色们算市场成员((await 读组织()).成员.get(userId)?.角色们 ?? []);
}

/** T-0551：市场成员选「终止」= 线索流失，没有下一步：首条沟通的下一步（时间、计划）不必填。只认要判的人（同 市场判定闸）；终止本身对不对（原因、占位词、分配方式）仍由闸核 */
export async function 终止免下一步(me: { id: string }, 交: unknown): Promise<boolean> {
  if (!交 || typeof 交 !== "object" || (交 as Record<string, unknown>).去向 !== "终止") return false;
  return 要判市场(me.id);
}

/** 建档前（事务外）：这次要不要判、判得对不对。判 = null 表示不用判（开关关 / 不是市场成员 / 不是企业版） */
export async function 市场判定闸(
  me: { id: string }, 交: unknown, a: { 分配方式: number; 下一步已填: boolean; 指定给自己?: boolean },
): Promise<{ ok: true; 判: 认好的判定 | null } | { ok: false; error: string }> {
  if (!(await 要判市场(me.id))) return { ok: true, 判: null };
  const r = 认市场判定(true, 交 && typeof 交 === "object" ? (交 as Record<string, unknown>) : null, a);
  // T-1086：开关开着，终止原因和判无效同一套（手写整句），建档前就核
  if (!r.ok || r.判?.去向 !== "终止" || !收手写()) return r;
  const 收 = await 收原因("invalid", "判无效", r.判.原因);
  return 收.ok ? { ok: true, 判: { ...r.判, 原因: 收.值 } } : 收;
}

/** 建项目同一个事务里记一行（时钟由调用方传） */
export async function 落市场判定(tx: Pick<Prisma.TransactionClient, "entLeadVerifyLog">, 判: 认好的判定 | null, a: { projectId: string; userId: string; at: Date }): Promise<void> {
  if (!判) return;
  await 记市场判定(tx, { ...a, 判 });
}

/**
 * 建好之后（事务外）：判不合格选终止的，按现有「终止进程」（线索流失、原因必填，权限同项目负责人）落结局；
 * 市场成员建的暂不分配项目负责人就是他自己。没成功回一句话，调用方附在提示里（项目已建好、判定已记）
 */
export async function 市场判定终止(me: 谁, 判: 认好的判定 | null, projectId: string | null | undefined): Promise<string | null> {
  if (!判 || 判.结论 !== 判不合格 || 判.去向 !== "终止" || !projectId) return null;
  // T-1086：手写的换「无效说明：」前缀、同一事务登待归类（同终止进程里手写的线索流失）
  const 手写 = 收手写() && 判.原因 ? { 来源: "判无效" as const, 原文: 判.原因 } : null;
  const r = await 终止进程(me, projectId, { 备注: 手写 ? `${无效说明前缀}${带止(手写.原文)}` : 判.原因 ?? null }, { 市场判定终止: true, ...(手写 ? { 手写原因: 手写 } : {}) });
  if (!r.ok) return `线索已建好并记了不合格，但终止没成功：${r.error}；请到项目页点「终止进程」`;
  if (r.变了) await recordAudit({ user: me, action: "update", entity: "Project", entityId: projectId, summary: "终止进程：市场判定不合格，直接终止", detail: { 终止进程: true, 市场判定: true, 备注: 判.原因 ?? null } });
  return null;
}
