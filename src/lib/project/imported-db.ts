/**
 * 查库判项目是不是「导入来的」（Even E-735 / E-737）。
 * 口径：(EntExternalRef(opportunity) ∪ EntImportRow(opportunity, create) ∪ 导入 source ∪ 一建出来就在订单阶段) 且没有「系统里推进订单」的节点留痕
 * （ProjectNodeLog：fromPhase 非空、≠ 订单、toPhase = 订单；导入建项目那条只有 toPhase 没有 fromPhase，不算）。
 * 一建出来就在订单阶段 = 脚本补录的历史订单，没有导入对照（系统里新建都从线索起，不会有这样一条建项目留痕）。
 * 不认 Project.importBatch，不用 Project.importedAt。
 */
import type { Prisma } from "@/generated/prisma";
import { 分段查 } from "../sql-chunk";
import { 是导入来源标记 } from "./imported";

export type 导入查库 = Pick<Prisma.TransactionClient, "entExternalRef" | "entImportRow" | "projectNodeLog">;
export type 导入判项目 = { id: string; source?: string | null };

const 推进订单留痕条件 = { toPhase: "订单", fromPhase: { not: null }, NOT: { fromPhase: "订单" } } satisfies Prisma.ProjectNodeLogWhereInput;

/** 建项目那条留痕直接落在订单 = 补录的历史订单 */
const 建在订单条件 = { kind: "node", fromPhase: null, toPhase: "订单" } satisfies Prisma.ProjectNodeLogWhereInput;

/** 批量判一批项目里哪些是导入来的（先看行上标记，剩下的再用 分段查 核对照表与导入记录，最后剔掉在系统里推进过订单的） */
export async function 导入项目ids(db: 导入查库, rows: readonly 导入判项目[]): Promise<Set<string>> {
  const 候选 = new Set<string>();
  const 余Set = new Set<string>();
  for (const r of rows) {
    if (是导入来源标记(r)) 候选.add(r.id);
    else 余Set.add(r.id);
  }
  const 余 = [...余Set];
  if (余.length) {
    for (const r of await 分段查(余, (段) => db.entExternalRef.findMany({ where: { entity: "opportunity", targetId: { in: 段 } }, select: { targetId: true } }))) {
      候选.add(r.targetId);
    }
    const 再余 = 余.filter((id) => !候选.has(id));
    if (再余.length) {
      for (const r of await 分段查(再余, (段) => db.entImportRow.findMany({ where: { entity: "opportunity", kind: "create", targetId: { in: 段 } }, select: { targetId: true } }))) {
        候选.add(r.targetId);
      }
    }
    const 末余 = 再余.filter((id) => !候选.has(id));
    if (末余.length) {
      for (const r of await 分段查(末余, (段) => db.projectNodeLog.findMany({ where: { projectId: { in: 段 }, ...建在订单条件 }, select: { projectId: true } }))) {
        候选.add(r.projectId);
      }
    }
  }
  if (!候选.size) return 候选;
  const 推进过 = await 分段查([...候选], (段) => db.projectNodeLog.findMany({ where: { projectId: { in: 段 }, ...推进订单留痕条件 }, select: { projectId: true } }));
  for (const r of 推进过) 候选.delete(r.projectId);
  return 候选;
}

/** 单条判项目是不是导入来的：先看行上标记（0 次查询），再查 EntExternalRef，再查 EntImportRow，再查是不是建在订单，最后查有没有推进订单留痕 */
export async function 是导入项目(db: 导入查库, p: 导入判项目): Promise<boolean> {
  const 标 =
    是导入来源标记(p) ||
    !!(await db.entExternalRef.findFirst({ where: { entity: "opportunity", targetId: p.id }, select: { id: true } })) ||
    !!(await db.entImportRow.findFirst({ where: { entity: "opportunity", kind: "create", targetId: p.id }, select: { id: true } })) ||
    !!(await db.projectNodeLog.findFirst({ where: { projectId: p.id, ...建在订单条件 }, select: { id: true } }));
  if (!标) return false;
  return !(await db.projectNodeLog.findFirst({ where: { projectId: p.id, ...推进订单留痕条件 }, select: { id: true } }));
}
