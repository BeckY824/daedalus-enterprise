/**
 * 查库判项目是不是「导入来的」（Even E-735 / E-737）。
 * 口径：EntExternalRef(opportunity) ∪ EntImportRow(opportunity, create) ∪ Project.importBatch ∪ 导入 source，不用 Project.importedAt。
 */
import type { Prisma } from "@/generated/prisma";
import { 分段查 } from "../sql-chunk";
import { 是导入来源标记 } from "./imported";

export type 导入查库 = Pick<Prisma.TransactionClient, "entExternalRef" | "entImportRow">;
export type 导入判项目 = { id: string; importBatch?: string | null; source?: string | null };

/** 批量判一批项目里哪些是导入来的（先看行上标记，剩下的再用 分段查 核对照表与导入记录） */
export async function 导入项目ids(db: 导入查库, rows: readonly 导入判项目[]): Promise<Set<string>> {
  const 出 = new Set<string>();
  const 余Set = new Set<string>();
  for (const r of rows) {
    if (是导入来源标记(r)) 出.add(r.id);
    else 余Set.add(r.id);
  }
  const 余 = [...余Set];
  if (!余.length) return 出;
  for (const r of await 分段查(余, (段) => db.entExternalRef.findMany({ where: { entity: "opportunity", targetId: { in: 段 } }, select: { targetId: true } }))) {
    出.add(r.targetId);
  }
  const 再余 = 余.filter((id) => !出.has(id));
  if (!再余.length) return 出;
  for (const r of await 分段查(再余, (段) => db.entImportRow.findMany({ where: { entity: "opportunity", kind: "create", targetId: { in: 段 } }, select: { targetId: true } }))) {
    出.add(r.targetId);
  }
  return 出;
}

/** 单条判项目是不是导入来的：先看行上标记（0 次查询），再查 EntExternalRef，最后查 EntImportRow */
export async function 是导入项目(db: 导入查库, p: 导入判项目): Promise<boolean> {
  if (是导入来源标记(p)) return true;
  if (await db.entExternalRef.findFirst({ where: { entity: "opportunity", targetId: p.id }, select: { id: true } })) return true;
  return !!(await db.entImportRow.findFirst({ where: { entity: "opportunity", kind: "create", targetId: p.id }, select: { id: true } }));
}
