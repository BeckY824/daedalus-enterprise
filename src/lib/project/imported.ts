/**
 * 判断项目是不是「导入来的」（Even E-735 / E-737：导入订单豁免节点必填用）。
 *
 * 口径：EntExternalRef(opportunity) ∪ EntImportRow(opportunity, create) ∪ Project.importBatch ∪ Project.source（导入来源），
 * 不用全库为 0 的 Project.importedAt。本文件纯函数不碰 prisma，客户端组件可引；查库在 imported-db.ts。
 */
import { 历史分析来源, 历史成交无合同来源 } from "./system-created";

/** Project.source 里属于导入 / 历史回填的取值（重复咨询、仅记录用是系统内自建的，不算导入） */
export const 导入项目来源们 = [历史分析来源, 历史成交无合同来源] as const;

/** 项目详情页对导入的历史订单显示的灰字说明 */
export const 导入项目灰字 = "导入的历史订单，节点必填不强制";

/** 只看项目行本身带的导入标记（importBatch / 导入 source），不碰表；不含 importedAt */
export function 是导入来源标记(p: { importBatch?: string | null; source?: string | null }): boolean {
  return !!p.importBatch?.trim() || (!!p.source && (导入项目来源们 as readonly string[]).includes(p.source));
}
