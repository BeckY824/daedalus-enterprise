/**
 * 退回公海、判无效、终止、丢单、标无效的原因收手写整句（T-1086，E-1602）：开关 reason-write 开着时各入口服务端走这里，关着照旧认字典。
 * 原文照存原来的位置（退回带「回收原因：」前缀），同一事务里登一行待归类（记原因待归）。
 */
import type { Prisma } from "@/generated/prisma";
import { 选的原因 } from "@/lib/biz-core/dict";
import type { 字典种类 } from "@/lib/biz-core/dict-kinds";
import { 手填原因缺话, 核手填原因, type 原因来源 } from "@/lib/biz-core/reason-text";
import { 原因填写开着, 读原因门槛 } from "@/lib/biz-core/reason-text-db";
import { 记原因待归, 请归原因 } from "@/lib/biz-core/reason-enroll";
import { 留痕号 } from "./reason-class-read";
import { 拆退回原因 } from "@/lib/biz-core/release-reason";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";

export { 请归原因 };
export type 手写结束原因 = { 来源: "判无效" | "终止或丢单"; 原文: string };

export const 收手写 = (): boolean => 原因填写开着(); // 原因填写开着() 走能力注册表，非企业版恒 false

export type 收到原因 = { ok: true; 值: string | null; 手写: boolean } | { ok: false; error: string };
/** 挂起的退回申请记一笔「原因是手写的」（存在 EntReleaseCap.opts）：批准时开关关了也照原文放 */
export const 带手写标 = <T extends object>(opts: T | null | undefined | ((targetId: string) => T | null | undefined), 手写: boolean) => {
  const 取 = (targetId: string) => (typeof opts === "function" ? (opts as (id: string) => T | null | undefined)(targetId) : opts);
  if (手写) return (targetId: string) => ({ ...取(targetId), 手写原因: true });
  return typeof opts === "function" ? (targetId: string) => 取(targetId) ?? null : (opts ?? null);
};
function 申请是手写(opts: string | null): boolean {
  try { return (JSON.parse(opts ?? "null") as { 手写原因?: unknown } | null)?.手写原因 === true; } catch { return false; }
}

/** 审批通过后再放的那一句是提交时怎么收的：手写原文、字典项都在提交时核过，照放不再核（等批期间那项停用、改名了也批得过去）。两种都不看开关现在开没开 */
export type 已审原因 = "手写" | "字典";
export const 申请原因种 = (opts: string | null): 已审原因 => (申请是手写(opts) ? "手写" : "字典");

/** 项目退公海开关开着必写（E-1602）：只在人点的入口拦（放回项目公海、三选一放回），系统自动放回不带原因照放。回缺的那句；null = 放行 */
export async function 项目退回缺原因(v: unknown): Promise<string | null> {
  if (!收手写() || (typeof v === "string" && v.trim())) return null;
  return 手填原因缺话("", await 读原因门槛(), "项目退公海");
}

/** 事务外调。没写 = null（必填不必填由入口定）。已审 = 审批通过后照申请人再放（申请原因种） */
export async function 收原因(种: 字典种类, 来源: 原因来源, v: unknown, 已审?: 已审原因): Promise<收到原因> {
  if (已审 === "手写" && typeof v === "string" && v) return { ok: true, 值: v, 手写: true };
  const 照字典 = async (): Promise<收到原因> => { const r = await 选的原因(种, v); return r.ok ? { ...r, 手写: false } : r; };
  if (已审 === "字典" && typeof v === "string" && v.trim()) return { ok: true, 值: v.trim(), 手写: false };
  if (已审 === "字典" || !收手写()) return 照字典();
  if (typeof v !== "string" || !v.trim()) return { ok: true, 值: null, 手写: false };
  const r = 核手填原因(v, await 读原因门槛(), 来源);
  return r.ok ? { ...r, 手写: true } : r;
}

/** 同一事务里：这几个项目刚写下的放回留痕，原因是这一句的各登一行待归类。回类别行 id */
export async function 登项目退回(tx: Prisma.TransactionClient, 项目ids: readonly string[], 自: Date, 原文: string, authorId: string): Promise<string[]> {
  if (!项目ids.length) return [];
  // 看全部：刚放回的项目操作人多半已经看不到（原负责人回避，超过 100 个时按列现查，同一事务里就查不到了）
  const 行 = await 看全部(() => 分段查([...项目ids], (段) => tx.projectNodeLog.findMany({ where: { projectId: { in: 段 }, kind: "pool-release", at: { gte: 自 } }, select: { id: true, projectId: true, reason: true } })));
  const 出: string[] = [];
  for (const l of 行) if (拆退回原因(l.reason) === 原文) 出.push(await 记原因待归(tx, { 来源: "项目退公海", sourceId: 留痕号(l.projectId, l.id), 原文, authorId }));
  return 出;
}

/** 客户退公海：每位客户登一行，跟着一起放回的项目各登一行 */
export async function 登客户退回(tx: Prisma.TransactionClient, 客户ids: readonly string[], 项目ids: readonly string[], 自: Date, 原文: string, authorId: string): Promise<string[]> {
  const 出: string[] = [];
  for (const id of 客户ids) 出.push(await 记原因待归(tx, { 来源: "客户退公海", sourceId: id, 原文, authorId }));
  return [...出, ...(await 登项目退回(tx, 项目ids, 自, 原文, authorId))];
}

/** 项目退公海：单项目客户跟着进公海时，客户和它名下一起带走的项目各登一行 */
export async function 登放回原因(tx: Prisma.TransactionClient, p: { id: string; customerId: string }, 客户也进了: boolean, 自: Date, 原文: string, authorId: string): Promise<string[]> {
  if (!客户也进了) return 登项目退回(tx, [p.id], 自, 原文, authorId);
  const 同批 = await 看全部(() => tx.project.findMany({ where: { customerId: p.customerId }, select: { id: true } }));
  return 登客户退回(tx, [p.customerId], 同批.map((x) => x.id), 自, 原文, authorId);
}

/** 线索流失 / 丢单：和刚写下的那行节点变更同一笔登待归类 */
export async function 登结束原因(tx: Prisma.TransactionClient, 原因: 手写结束原因, projectId: string, toResult: string, authorId: string): Promise<string | null> {
  const 痕 = await tx.projectNodeLog.findFirst({ where: { projectId, toResult }, orderBy: [{ at: "desc" }, { id: "desc" }], select: { id: true } });
  return 痕 ? 记原因待归(tx, { ...原因, sourceId: 留痕号(projectId, 痕.id), authorId }) : null;
}
