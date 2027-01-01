/**
 * 删除申请里两条删除路共用的几件（T-1025）：直接删之前核走法和原因、同一笔事务里记「直接删除」并把压在上面的待处理申请作废、作废通知。
 * 不引用删除函数本身（lib/project/db.ts、customer-delete.ts 要引它，免得绕圈）；提交 / 同意 / 拒绝 / 撤回在 delete-request.ts。
 */
import { randomUUID } from "node:crypto";
import type { Prisma } from "@/generated/prisma";
import { 能力表, 新功能开着 } from "@/lib/capability";
import { 分段查 } from "@/lib/sql-chunk";
import { 看全部 } from "@/lib/team-scope";
import { 看已删 } from "@/lib/biz-core/soft-delete-core";
import { 有规矩 } from "@/lib/house-rules";
import { 权限组织 } from "@/lib/biz-core/org";
import type { 组织 } from "@/lib/project-core/org-core";
import type { 谁 } from "@/lib/biz-core/permissions";
import { 删除走法 } from "@/lib/biz-core/permissions-delete";
import { 核手填原因, type 原因门槛 } from "@/lib/biz-core/reason-text";
import { 读原因门槛 } from "@/lib/biz-core/reason-text-db";
import { 公海名打码 } from "@/lib/biz-core/phone-mask";
import { notify } from "./notify";
import { 记原因待归 } from "@/lib/biz-core/reason-enroll";

export const 删除申请状态 = { 待: "待处理", 同意: "已同意", 拒绝: "已拒绝", 撤回: "已撤回", 作废: "已作废", 直接: "直接删除" } as const;
export type 删除种类 = "customer" | "project";
export const 种类叫法: Record<删除种类, string> = { customer: "客户", project: "项目" };
export const 要走申请话 = "删除要系统管理员同意：请刷新页面，用「申请删除」重新发起";
export const 删除申请页 = "/delete-requests";

/** 只判版本、不看开关：开关关了以后旧申请照样要收、要能处理。删除申请这一块的版本判断只在这一处 */
export const 本版有删除申请 = (): boolean => 有规矩("回收站");
export const 删除申请开着 = (): boolean => 本版有删除申请() && 新功能开着(能力表.删除申请);
/** 直接删要核的原因门槛；开关关着 = null（不核、也不多读一次设置）。在事务外读 */
export const 直接删门槛 = async (): Promise<原因门槛 | null> => (删除申请开着() ? 读原因门槛() : null);

type 核结果 = { ok: true; 原因: string | null } | { ok: false; error: string };
/** 能不能直接删（能不能删由调用方先判）：开关关着一律过；开着时有一位走法是「申请」就整次拒，系统管理员必填原因 */
export function 核直接删(me: 谁, org: 组织 | null, 负责人们: readonly (string | null | undefined)[], 写: unknown, 门槛: 原因门槛 | null): 核结果 {
  if (!门槛) return { ok: true, 原因: null };
  if (负责人们.some((x) => 删除走法(me, org, x) !== "直接")) return { ok: false, error: 要走申请话 };
  const 核 = 核手填原因(写, 门槛, "删除");
  return 核.ok ? { ok: true, 原因: 核.值 } : 核;
}
export async function 直接删核原因(me: 谁, 负责人们: readonly (string | null | undefined)[], 写: unknown): Promise<核结果> {
  const 门槛 = await 直接删门槛();
  return 门槛 ? 核直接删(me, await 权限组织(), 负责人们, 写, 门槛) : { ok: true, 原因: null };
}

export type 作废行 = { id: string; byUserId: string; kind: string; targetName: string; note: string };

/**
 * 对象刚在这笔事务里删了：压在它们上面的待处理申请（删客户时含名下项目的）一起作废，回作废了哪些（提交后通知）。
 * 不看开关：开关关掉以后直接删，也要把旧申请收掉
 */
export async function 随删作废(tx: Prisma.TransactionClient, kind: 删除种类, ids: string[], 谁删: string, 现在: Date): Promise<作废行[]> {
  const 待 = { status: 删除申请状态.待 };
  if (!(await tx.entDeleteRequest.findFirst({ where: 待, select: { id: true } }))) return [];
  const 项目 = kind === "project" ? ids
    : (await 看全部(() => 看已删(() => 分段查(ids, (段) => tx.project.findMany({ where: { customerId: { in: 段 } }, select: { id: true } }))))).map((p) => p.id);
  const 查 = (k: 删除种类, 们: string[]) => 分段查(们, (段) => tx.entDeleteRequest.findMany({ where: { ...待, kind: k, targetId: { in: 段 } } }));
  const 行们 = [...(kind === "customer" ? await 查("customer", ids) : []), ...(await 查("project", 项目))];
  const 出: 作废行[] = [];
  for (const r of 行们) {
    const note = `已被 ${谁删 || "系统管理员"} 删除`;
    const n = await tx.entDeleteRequest.updateMany({ where: { id: r.id, ...待 }, data: { status: 删除申请状态.作废, note, decidedAt: 现在 } });
    if (n.count) 出.push({ id: r.id, byUserId: r.byUserId, kind: r.kind, targetName: r.targetName, note });
  }
  return 出;
}

/** 直接删的登记：有原因（开关开着）才记「直接删除」行、记原因待归（待归 = 类别行 id，提交后交给 请归原因）；旧申请不论开关都收掉 */
export async function 直接删登记(tx: Prisma.TransactionClient, me: { id: string; name?: string }, kind: 删除种类, 们: { id: string; customerId: string; 名: string }[], 原因: string | null, 现在: Date): Promise<{ 作废的: 作废行[]; 待归: string[] }> {
  const 待归: string[] = [];
  if (!本版有删除申请()) return { 作废的: [], 待归 };
  if (原因 !== null) {
    const batchId = randomUUID();
    for (const x of 们) {
      const 行 = await tx.entDeleteRequest.create({
        data: { batchId, kind, targetId: x.id, targetName: x.名, customerId: x.customerId, byUserId: me.id, reason: 原因, status: 删除申请状态.直接, decidedById: me.id, decidedAt: 现在, createdAt: 现在 },
      });
      待归.push(await 记原因待归(tx, { 来源: "删除", sourceId: 行.id, 原文: 原因, authorId: me.id }));
    }
  }
  return { 作废的: await 随删作废(tx, kind, 们.map((x) => x.id), me.name ?? "", 现在), 待归 };
}

/** 通知里的名字：对象可能已不在他名下 / 在公海，名字里带号码的一律打码 */
export const 申请名 = (r: { kind: string; targetName: string }) => `${种类叫法[r.kind as 删除种类] ?? "客户"}「${公海名打码(r.targetName, true)}」`;
export const 申请名单 = (们: readonly { kind: string; targetName: string }[]) => `${们.slice(0, 5).map(申请名).join("、")}${们.length > 5 ? ` 等 ${们.length} 条` : ""}`;

/** 作废了告诉申请人：一人一条，停用的不发。提交之后调，从不抛 */
export async function 通知申请作废(们: readonly 作废行[]): Promise<void> {
  if (!们.length) return;
  const org = await 权限组织().catch((e) => { console.error("[删除申请] 作废通知没发出", (e as Error | null)?.name); return null; });
  for (const 人 of new Set(们.map((r) => r.byUserId))) {
    if (!org?.成员.has(人)) continue;
    const 他的 = 们.filter((r) => r.byUserId === 人);
    await notify([人], {
      kind: "删除申请", title: `你的 ${他的.length} 条删除申请已作废`,
      body: `${他的.slice(0, 5).map((r) => `${申请名(r)}：${r.note}`).join("；")}${他的.length > 5 ? `；等 ${他的.length} 条` : ""}。还需要删除的，可以重新申请。`,
      link: 删除申请页, key: `delete-request-void:${他的[0].id}`,
    });
  }
}

/** 提交删除申请的结果（单个、批量同一个入口） */
export type 提交结果 =
  | { ok: true; batchId: string; 成的: { id: string; targetId: string; 名: string }[]; 没成的: { targetId: string; 名: string; 原因: string; /** 这位客户自己已经申请过（回执单独计数） */ 已申请?: true }[] }
  | { ok: false; error: string };
