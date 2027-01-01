/**
 * 导入 / 同步 / 冲突处理 / 整批撤回与恢复里，无主客户出入公海时的潜客培育项目（M-公海-14，11-17）。记在这一批的 EntImportRow 上（entity = 培育行）：
 *   - 出公海（占位账号换成真负责人）：先记一行 kind = 待补（apply.ts 改 里），整批行都处理完再在一个事务里补（补待补的）——
 *     同一批后面的商机行给这位客户建了项目，就不再多补；补了的那行改成 kind = create、targetId = 新项目，没补的那行删掉
 *   - 回公海（整批撤回 / 恢复把负责人改回占位账号）：这一批补过的潜客培育项目，没动过（nurture.ts 潜客培育动没动）就删、连那行一起删；
 *     动过的留在原负责人名下、那行记 undo = 留下，名字回给调用方列进撤回结果（P-撤销-01 原样还）
 * 对不上项目的沟通补建（T-0668，E-1473 第 9 条）：同一批每位客户记一行（externalId = 客户，written = { 沟通: 挂了几条, 负责人 }）：
 * kind = create 是这批建的培育项目、attach 是挂到了原有的。整批撤回在沟通退完、退联系人和客户之前收掉没动过的（收回沟通补建）
 * 整批撤回 / 恢复只按 实体顺序 里的实体逐行退，不碰这几行
 */
import type { Prisma } from "@/generated/prisma";
import { 看全部 } from "../team-scope";
import { 零项目客户补潜客培育, 潜客培育动没动, 沟通挂潜客培育 } from "@/lib/biz-core/nurture";
import { 项目变了 } from "@/lib/biz-core/assign-write";
import { 要挂项目的类型 } from "@/lib/project-core/follow-needs-project-text";
import { 没处挂 } from "./values";

type Tx = Prisma.TransactionClient;

export const 培育行 = "nurture";
const 待补 = "pending";

/** 这位客户在这一批里出了公海：记一行待补（同一批记过就不再记） */
export async function 记出公海待补(tx: Tx, 批次Id: string, customerId: string): Promise<void> {
  if (await tx.entImportRow.findFirst({ where: { batchId: 批次Id, entity: 培育行, kind: 待补, externalId: customerId }, select: { id: true } })) return;
  await tx.entImportRow.create({ data: { batchId: 批次Id, entity: 培育行, kind: 待补, externalId: customerId, targetId: customerId, written: "{}" } });
}

/** 这位客户此刻是不是在客户公海（挂不上培育项目时分开说原因用） */
export async function 客户在公海(tx: Tx, customerId: string): Promise<boolean> {
  return 看全部(async () => !!(await tx.customerPool.findUnique({ where: { customerId }, select: { customerId: true } })));
}

/** 整批行都处理完：把这一批待补的客户一次补完（还是零项目、不在公海的才补），返回补了几个 */
export async function 补待补的(tx: Tx, 批次Id: string, 操作人: string): Promise<number> {
  const 行们 = await tx.entImportRow.findMany({ where: { batchId: 批次Id, entity: 培育行, kind: 待补 }, select: { id: true, externalId: true } });
  if (!行们.length) return 0;
  const 补了 = await 零项目客户补潜客培育(tx, 行们.map((r) => r.externalId), 操作人);
  for (const r of 行们) {
    const pid = 补了.get(r.externalId);
    if (pid) await tx.entImportRow.update({ where: { id: r.id }, data: { kind: "create", targetId: pid } });
    else await tx.entImportRow.delete({ where: { id: r.id } });
  }
  return 补了.size;
}

/**
 * 这位客户回了公海：这一批给他补过的潜客培育项目没动过就删（负责人 = 回公海前客户的负责人）；动过的、录过低价成交的留下，返回项目名（有低价 = 为后一种原因）。
 * 还没补的待补行一起删掉
 */
export async function 回公海收回培育(tx: Tx, 批次Id: string, customerId: string, 原负责人: string): Promise<{ 留下: { 名: string; 有低价: boolean }[]; 删了: number }> {
  await tx.entImportRow.deleteMany({ where: { batchId: 批次Id, entity: 培育行, kind: 待补, externalId: customerId } });
  const 行们 = await tx.entImportRow.findMany({ where: { batchId: 批次Id, entity: 培育行, kind: "create", externalId: customerId, undo: null }, select: { id: true, targetId: true } });
  const 留下: { 名: string; 有低价: boolean }[] = [];
  let 删了 = 0;
  for (const r of 行们) {
    const 状 = await 潜客培育动没动(tx, r.targetId, { customerId, 负责人: 原负责人 });
    if (状 === "动过" || 状 === "有低价") {
      await tx.entImportRow.update({ where: { id: r.id }, data: { undo: "留下" } });
      const 名 = (await 看全部(() => tx.project.findUnique({ where: { id: r.targetId }, select: { name: true } })))?.name ?? r.targetId;
      留下.push({ 名, 有低价: 状 === "有低价" });
      continue;
    }
    if (状 === "没动过") 删了 += (await 看全部(() => tx.project.deleteMany({ where: { id: r.targetId } }))).count;
    await tx.entImportRow.delete({ where: { id: r.id } });
  }
  return { 留下, 删了 };
}

type 沟通记 = { 沟通?: number; 负责人?: string };

/**
 * 这一批里对不上项目的沟通挂到哪（T-0668）：客户名下在推的潜客培育项目，没有就建一个（名下有别的项目也建），并记进这一批。
 * 客户不在、在客户公海里回 null（照「没对上项目」不导）
 */
export async function 导入沟通挂潜客培育(tx: Tx, 批次Id: string, customerId: string, 操作人?: string | null): Promise<{ projectId: string; node: string } | null> {
  const 旧 = await tx.entImportRow.findMany({ where: { batchId: 批次Id, entity: 培育行, externalId: customerId, kind: { in: ["create", "attach"] } } });
  const 到 = await 沟通挂潜客培育(tx, customerId, 操作人, { 照建: true });
  if (!到) return null;
  const 行 = 旧.find((r) => r.targetId === 到.projectId);
  if (行) {
    const 记 = JSON.parse(行.written ?? "{}") as 沟通记;
    await tx.entImportRow.update({ where: { id: 行.id }, data: { written: JSON.stringify({ ...记, 沟通: (记.沟通 ?? 0) + 1 }) } });
  } else {
    const p = await 看全部(() => tx.project.findUnique({ where: { id: 到.projectId }, select: { ownerId: true } }));
    await tx.entImportRow.create({ data: { batchId: 批次Id, entity: 培育行, kind: 到.新建 ? "create" : "attach", externalId: customerId, targetId: 到.projectId, written: JSON.stringify({ 沟通: 1, 负责人: p?.ownerId ?? "" }) } });
  }
  return { projectId: 到.projectId, node: 到.node };
}

/** 这一批为对不上项目的沟通建了几个培育项目、挂了几条（试跑和正式写同一个算法）；一条都没有回 undefined */
export async function 沟通补建数(tx: Pick<Tx, "entImportRow">, 批次Id: string): Promise<{ 项目: number; 沟通: number } | undefined> {
  const 行们 = await tx.entImportRow.findMany({ where: { batchId: 批次Id, entity: 培育行, kind: { in: ["create", "attach"] } }, select: { kind: true, written: true } });
  let 项目 = 0;
  let 沟通 = 0;
  for (const r of 行们) {
    const n = (JSON.parse(r.written ?? "{}") as 沟通记).沟通;
    if (!n) continue; // 出公海补的那种不带这一格
    沟通 += n;
    if (r.kind === "create") 项目++;
  }
  return 沟通 ? { 项目, 沟通 } : undefined;
}

/** 整批撤回要收的行（出公海补的那种 written 不带「沟通」）；分段取，收过的删掉或记 undo，不会再取到 */
export const 待收沟通补建 = (批次Id: string) => ({ batchId: 批次Id, entity: 培育行, kind: { in: ["create", "attach"] }, undo: null, written: { contains: "沟通" } });

/** 整批撤回：沟通退完后收掉这批为它们建的培育项目（一段）。没动过的删；动过的、录过低价成交的留下，返回客户和项目名。挂到原有项目的那种行只删记录 */
export async function 收回沟通补建(
  tx: Tx,
  行们: { id: string; kind: string; externalId: string; targetId: string; written: string | null }[],
): Promise<{ 留下: { customerId: string; 名: string; 有低价: boolean }[]; 删了: number }> {
  const 留下: { customerId: string; 名: string; 有低价: boolean }[] = [];
  const 删了的客户: string[] = [];
  for (const r of 行们) {
    const 记 = JSON.parse(r.written ?? "{}") as 沟通记;
    if (r.kind === "create") {
      const 状 = await 潜客培育动没动(tx, r.targetId, { customerId: r.externalId, 负责人: 记.负责人 ?? "" });
      if (状 === "动过" || 状 === "有低价") {
        await tx.entImportRow.update({ where: { id: r.id }, data: { undo: "留下" } });
        留下.push({ customerId: r.externalId, 名: (await 看全部(() => tx.project.findUnique({ where: { id: r.targetId }, select: { name: true } })))?.name ?? r.targetId, 有低价: 状 === "有低价" });
        continue;
      }
      if (状 === "没动过") {
        await 看全部(() => tx.project.deleteMany({ where: { id: r.targetId } }));
        删了的客户.push(r.externalId);
      }
    }
    await tx.entImportRow.delete({ where: { id: r.id } });
  }
  await 项目变了(tx, 删了的客户);
  return { 留下, 删了: 删了的客户.length };
}

/** 恢复时沟通改挂到了别的项目：导入记录里记的项目跟着改，下次撤回才认得是这批自己挂的 */
export async function 改记挂到(tx: Tx, 批次Id: string, followUpId: string, projectId: string): Promise<void> {
  for (const r of await tx.entImportRow.findMany({ where: { batchId: 批次Id, entity: "followup", targetId: followUpId }, select: { id: true, written: true } })) {
    const 写过 = JSON.parse(r.written ?? "{}") as Record<string, unknown>;
    if ("projectId" in 写过) await tx.entImportRow.update({ where: { id: r.id }, data: { written: JSON.stringify({ ...写过, projectId }) } });
  }
}

/**
 * 改已有沟通（再导入、冲突采用原系统、整批撤回 / 恢复，apply.ts 改）之前：要挂项目的沟通换了客户、或要写回的项目已经不在（含在回收站），
 * 挂的项目和客户对不上时改挂这位客户的潜客培育项目（T-0668），写进 改动.projectId。撤回时建的不记进被撤的这一批（紧接着的收回会把它当「动过」）。
 * 项目还在、本批撤到后面会把它退回沟通要去的客户（项目一起退）：不改挂
 */
export async function 沟通项目跟着客户(
  tx: Tx,
  改动: Record<string, unknown>,
  现值: Record<string, unknown>,
  批: { 批次Id: string; 补培育: boolean; 操作人?: string | null; 撤回导入?: boolean; 改挂沟通?: number; 项目一起退?: (projectId: string, 客户: string) => Promise<boolean> },
): Promise<void> {
  if (!批.补培育 || !要挂项目的类型(String(改动.type ?? 现值.type))) return;
  const 客户 = String(改动.customerId ?? 现值.customerId);
  const 换客户 = 客户 !== String(现值.customerId);
  if (!换客户 && (!("projectId" in 改动) || (改动.projectId ?? null) === (现值.projectId ?? null))) return;
  const 目标 = "projectId" in 改动 ? 改动.projectId : 现值.projectId;
  if (!目标 && !换客户) return;
  const p = 目标 ? await 看全部(() => tx.project.findUnique({ where: { id: String(目标) }, select: { customerId: true } })) : null;
  if (p?.customerId === 客户) return;
  if (p && !("projectId" in 改动) && (await 批.项目一起退?.(String(目标), 客户))) return;
  const 到 = 批.撤回导入 ? await 沟通挂潜客培育(tx, 客户, 批.操作人, { 照建: true }) : await 导入沟通挂潜客培育(tx, 批.批次Id, 客户, 批.操作人);
  if (!到) throw new 没处挂("这位客户不在了或在客户公海里，沟通没有项目可挂");
  改动.projectId = 到.projectId;
  if (目标 && !p) 批.改挂沟通 = (批.改挂沟通 ?? 0) + 1;
}
