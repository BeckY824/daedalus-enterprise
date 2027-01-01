/**
 * 判断项目是不是「导入来的」（Even E-735 / E-737：导入订单豁免节点必填用）。
 *
 * 口径（只豁免「导入时就在订单阶段」的项目）：
 *   (EntExternalRef(opportunity) ∪ EntImportRow(opportunity, create) ∪ Project.source 为历史分析 / 历史成交无合同)
 *   且 ProjectNodeLog 里没有「fromPhase 非空且 ≠ 订单、toPhase = 订单」的记录（导入后在系统里被推进订单的不豁免）。
 * 不认 Project.importBatch（补建潜客项目、仅记录用补建也会带批次名）、不用全库为 0 的 Project.importedAt。
 * 本文件纯函数不碰 prisma，客户端组件可引；查库在 imported-db.ts。
 */
import { 历史分析来源, 历史成交无合同来源 } from "@/lib/project-core/system-created";

/** Project.source 里属于导入 / 历史回填的取值（重复咨询、仅记录用是系统内自建的，不算导入） */
export const 导入项目来源们 = [历史分析来源, 历史成交无合同来源] as const;

/** 项目详情页对导入的历史订单显示的灰字说明 */
/** 历史留存划转写进节点变更的理由以它开头（T-0219）：legacy-transfer.ts 写、imported-db.ts 认，两边共用 */
export const 留存划转前缀 = "历史留存划转：";

export const 导入项目灰字 = "导入的历史订单，不用补节点必填";

/** 只看项目行本身带的导入标记（导入 source），不碰表；不含 importBatch、importedAt */
export function 是导入来源标记(p: { source?: string | null }): boolean {
  return !!p.source && (导入项目来源们 as readonly string[]).includes(p.source);
}
