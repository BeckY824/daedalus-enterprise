/**
 * 整批撤回 / 恢复（revert.ts）用的小件：给人看的话、几格值的比对，和「客户因移交没了结留下、它的项目跟着留下」的判断（T-0933、T-0935）。
 *
 * 项目和客户不在同一笔事务里（撤回先项目后客户，恢复先客户后项目），中间有人发起或收回移交，两边现查的结果会不一样，客户和项目就拆成两个人。
 * 所以先处理的那边因移交留下时在行上记一笔（EntImportRow.undo），后处理的那边认这一笔，不只看那一刻还有没有移交；
 * 撤回时项目已经撤了、客户才碰上移交的，在客户那笔事务里把这几个项目改回来一起留下。
 */
import type { Prisma } from "@/generated/prisma";
import { 写不进, 规, type 值表 } from "./values";

type Tx = Prisma.TransactionClient;
type 记的行 = Prisma.EntImportRowGetPayload<object>;
type 回收行 = Prisma.EntTrashGetPayload<object>;

/** 这一条不动（给人看的原因） */
export class 不动 extends Error {}
/** 因为移交没了结不动：行上另记一笔，同一位客户的项目 / 客户认它 */
export class 移交留 extends 不动 {}
/** EntImportRow.undo：撤回时因移交留下（同「留下」，恢复完清掉）/ 恢复时因移交没恢复（同「撤了」，仍算撤着） */
export const 移交留下 = "移交留下", 移交没恢复 = "移交没恢复";

/** 整批撤回时这一批的客户已并入别的客户（合并客户）：跳过，报告里写这一句 */
export const 已并入未撤话 = (留下名: string) => `已并入 → 「${留下名}」，未撤（要撤先在「${留下名}」上撤回合并）`;
/** 整批撤回时这一批的项目已并入别的项目 / 有别的项目并进来（项目合并 2a）：跳过，报告里写这一句 */
export const 项目已并入未撤话 = (留下名: string) => `已并入 → 「${留下名 || "另一个项目"}」，未撤（要撤先撤回那次项目合并）`;
export const 项目有并入未撤话 = (被并名: string) => `「${被并名 || "另一个项目"}」并进了这个项目，未撤（要撤先撤回那次项目合并）`;
/** 客户因移交留下、它前面已撤的项目改不回来（撤回之后又改过、填过结算、订单金额锁住……）：接在客户那条原因后面 */
export const 项目没跟上话 = (项目名: string, 原因: string) => `；项目「${项目名}」前面已经撤回，没能改回来跟客户一起留下：${原因}`;
export function 留下名of(detail: string): string {
  try { const v = (JSON.parse(detail) as { 留下名?: unknown }).留下名; return typeof v === "string" ? v : ""; } catch { return ""; }
}

export function 解<T>(s: string | null | undefined, 缺: T): T {
  if (!s) return 缺;
  try {
    return JSON.parse(s) as T;
  } catch {
    return 缺;
  }
}
/** 现值在 期望 的每一格上都一样 */
export function 一致(现值: 值表, 期望: 值表): boolean {
  return Object.keys(期望).every((k) => 规(现值[k]) === 规(期望[k]));
}
export function 拣(v: 值表, 键: string[]): 值表 {
  return Object.fromEntries(键.filter((k) => k in v).map((k) => [k, v[k]]));
}

/** 项目所属客户，和这一批里改过它负责人的那几行（换之前归谁、换成谁） */
async function 客户换人行(tx: Tx, 批次Id: string, 项目Id: string) {
  const p = await tx.project.findUnique({ where: { id: 项目Id }, select: { ownerId: true, customerId: true, customer: { select: { salesOwnerId: true } } } });
  if (!p?.customerId) return null;
  const 行们 = await tx.entImportRow.findMany({ where: { batchId: 批次Id, entity: "customer", targetId: p.customerId, kind: "update" }, select: { before: true, written: true, undo: true } });
  const 换 = 行们.map((r) => ({ undo: r.undo, 原: 解<值表>(r.before, {}), 新: 解<值表>(r.written, {}) })).filter((r) => "salesOwnerId" in r.原 && "salesOwnerId" in r.新);
  return { 项目归: p.ownerId, 客户归: p.customer?.salesOwnerId, 换: 换.map((r) => ({ undo: r.undo, 原: r.原.salesOwnerId, 新: r.新.salesOwnerId })) };
}

/** 项目所属客户在这一批里换过负责人、撤回（恢复）要换成别人：没换过（或这批里没有这位客户的行）就不会因移交留下，项目照旧撤 / 恢复（T-0933、T-0935） */
export async function 客户这批要换负责人(tx: Tx, 批次Id: string, 项目Id: string, 换成: "原" | "新"): Promise<boolean> {
  const c = await 客户换人行(tx, 批次Id, 项目Id);
  return !!c && c.换.some((r) => r[换成] !== c.客户归);
}

/** 恢复：所属客户这一批因移交没恢复负责人，而这个项目本来跟客户同一个人（现在是，或恢复后该是）→ 项目也不恢复 */
export async function 项目该随客户不恢复(tx: Tx, 批次Id: string, 项目Id: string, 要换成: 值表[string]): Promise<boolean> {
  const c = await 客户换人行(tx, 批次Id, 项目Id);
  if (!c || 要换成 === c.项目归) return false;
  return c.换.some((r) => r.undo === 移交没恢复 && r.新 !== c.客户归 && (r.新 === 要换成 || c.项目归 === c.客户归));
}

/** 这一批改过的、挂在这位客户下面的项目行 */
async function 客户的项目行(tx: Tx, 批次Id: string, 客户Id: string, undo: string, 归?: string) {
  const ids = (await tx.project.findMany({ where: { customerId: 客户Id, ...(归 === undefined ? {} : { ownerId: 归 }) }, select: { id: true } })).map((p) => p.id);
  const 行们 = await tx.entImportRow.findMany({ where: { batchId: 批次Id, entity: "opportunity", kind: "update", undo } });
  const 有 = new Set(ids);
  return 行们.filter((r) => 有.has(r.targetId));
}

/** 撤回：这位客户同一负责人的项目前面已经因移交留下了（移交这会儿可能收回了）→ 客户也留下 */
export async function 项目已因移交留下(tx: Tx, 批次Id: string, 客户Id: string, 现负责人: string): Promise<boolean> {
  return (await 客户的项目行(tx, 批次Id, 客户Id, 移交留下, 现负责人)).length > 0;
}

/**
 * 撤回：客户因移交留下，可它的项目前面已经撤了（移交是中间才发起的）→ 原来跟客户同一个人的改回导入后的样子，这几行算留下。
 * 恢复 = revert.ts 恢复一条，它自己会核「撤回之后又改过」：对不上的不硬改，仍算撤了，放进 没跟上（调用方写进报告）。
 * 写不进 都在改项目动笔之前抛，和 不动 一样接住，不让整趟回滚
 */
export async function 项目改回跟客户(tx: Tx, 批次Id: string, 客户Id: string, 恢复: (t: 回收行, row: 记的行) => Promise<unknown>): Promise<{ 改回: 记的行[]; 没跟上: { 行: 记的行; 原因: string }[] }> {
  const 现 = (await tx.customer.findUnique({ where: { id: 客户Id }, select: { salesOwnerId: true } }))?.salesOwnerId;
  const 改回: 记的行[] = [], 没跟上: { 行: 记的行; 原因: string }[] = [];
  for (const row of await 客户的项目行(tx, 批次Id, 客户Id, "撤了")) {
    const t = await tx.entTrash.findFirst({ where: { batchId: 批次Id, rowId: row.id, restoredAt: null } });
    if (!t || !("ownerId" in (解<{ 还原?: 值表 }>(t.data, {}).还原 ?? {})) || 解<值表>(row.written, {}).ownerId !== 现) continue;
    try {
      await 恢复(t, row);
    } catch (e) {
      if (!(e instanceof 不动 || e instanceof 写不进)) throw e;
      没跟上.push({ 行: row, 原因: e.message });
      continue;
    }
    await tx.entTrash.delete({ where: { id: t.id } });
    await tx.entImportRow.update({ where: { id: row.id }, data: { undo: 移交留下 } });
    改回.push(row);
  }
  return { 改回, 没跟上 };
}
