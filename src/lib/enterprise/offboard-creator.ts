/** 停用下级建的客户 / 项目名单（T-0565 ①②，F-086）：读库的部分，单独成文件（visibility.ts 有行数基线；offboard-scope.ts 客户端也 import，不能带库） */
import type { PrismaClient } from "@/generated/prisma";
import { 分片 } from "@/lib/sql-chunk";

const 名单警戒 = 300;
const 名单硬上限 = 2000;

/**
 * 停用（离职）下级建的、还没被离职交接转走的客户 / 项目编号（T-0565 ①②，F-086）：
 * 客户 = 创建人是他、不在回收站、没有「从他转出的离职交接」换负责人记录（CustomerOwnerLog kind = deactivate），再加他建的项目挂着的客户（同样没被交接走）；
 * 项目 = 创建人是他、不在回收站、没有「从他转出、原因是离职交接」的转让痕。公海 / 回收站读时另判（同 并入留下）。db 是底层 defaultClient；按编号排序、过上限截断并告警（上限、警戒同 visibility.ts 并入留下：2000 / 300）
 */
export async function 停用下级建的(db: PrismaClient, 人们: readonly string[]): Promise<{ 客户: string[]; 项目: string[] }> {
  if (!人们.length) return { 客户: [], 项目: [] };
  const 客户 = new Set<string>();
  const 项目 = new Set<string>();
  for (const 他 of 人们) {
    const 没交接 = { ownerLogs: { none: { kind: "deactivate", fromOwnerId: 他 } } };
    const 建的客户 = await db.customerCreator.findMany({ where: { userId: 他, customer: { deletedAt: null, ...没交接 } }, select: { customerId: true } });
    for (const r of 建的客户) 客户.add(r.customerId);
    const 建的项目 = await db.project.findMany({
      where: { creatorId: 他, deletedAt: null, logs: { none: { kind: "transfer", fromOwnerId: 他, reason: { startsWith: "离职交接" } } } },
      select: { id: true, customerId: true },
    });
    for (const r of 建的项目) 项目.add(r.id);
    for (const 段 of 分片([...new Set(建的项目.map((r) => r.customerId))], 500)) {
      const 行 = await db.customer.findMany({ where: { id: { in: 段 }, deletedAt: null, ...没交接 }, select: { id: true } });
      for (const r of 行) 客户.add(r.id);
    }
  }
  const 出 = (s: Set<string>) => {
    const 全 = [...s].sort();
    if (全.length > 名单警戒) console.warn(`[范围] 停用下级建的名单 ${全.length} 个（警戒 ${名单警戒}），${全.length > 名单硬上限 ? `超过 ${名单硬上限}、只带前面这些` : "名单照带"}`);
    return 全.slice(0, 名单硬上限);
  };
  return { 客户: 出(客户), 项目: 出(项目) };
}
