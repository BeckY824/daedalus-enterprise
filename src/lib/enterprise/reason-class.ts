/**
 * 手填原因的类别（T-1041）：每种来源的类别名单，和按来源回原处读原文的登记处。原文不进 EntReasonClass，那张表只存指纹。
 * 接一种新来源：在 来源登记 加一条。没登记的来源不问 AI，也不能改类别。
 */
import { 分段查 } from "@/lib/sql-chunk";
import type { Prisma } from "@/generated/prisma";
import { 放弃原因们 } from "./lead-giveup-core";
import { 企业字典, 可选项 } from "./dict";
import type { 字典种类 } from "./dict-kinds";
import { 发票作废原因选项, 发票改金额原因选项, 撤销确认原因选项, 退回原因选项 } from "@/lib/project/proof-card";
import { 作废原因选项 } from "@/lib/project/contract-card";
import type { 原因来源 } from "./reason-text";

export const 类别状态 = { 待: "待归纳", 归: "已归", 不出: "归不出", 确认: "待确认" } as const;
export type 类别项 = { 名: string; id: string | null };

/** 丢单字典空着时用的六项（M-节点-13） */
export const 默认丢单类别 = ["价格超预算", "选了别家", "项目取消或延期", "需求不匹配", "联系不上", "其他"] as const;
export const 删除类别 = ["建错了", "重复了", "测试数据", "要不到联系方式", "其他"] as const;
const 字典来源: Partial<Record<原因来源, 字典种类>> = { 判无效: "invalid", 终止或丢单: "lost", 客户退公海: "recycle", 项目退公海: "recycle", 转让: "transfer" };
const 固定来源: Partial<Record<原因来源, readonly string[]>> = {
  删除: 删除类别, 终止或丢单: 默认丢单类别, 豁免: 放弃原因们, 凭证退回: 退回原因选项, 发票作废: 发票作废原因选项, 改发票金额: 发票改金额原因选项, 撤销回款: 撤销确认原因选项, 作废合同: 作废原因选项,
};

/** 这种来源能归到哪几类（字典里启用着的）。事务外读 */
export async function 类别名单(来源: 原因来源): Promise<类别项[]> {
  const 种 = 字典来源[来源];
  if (种) {
    const 名们 = await 可选项(种);
    const 行 = await 企业字典(种);
    if (名们.length) return 名们.map((名) => ({ 名, id: 行.find((r) => r.active && r.name === 名)?.id ?? null }));
  }
  return (固定来源[来源] ?? []).map((名) => ({ 名, id: null }));
}

export type 原处 = { 原文: string | null; 客户: string | null };
export type 来源读法 = {
  /** 按 sourceId 读现在的原文和它属于哪位客户；ids 不超过 500 个 */
  读: (db: Prisma.TransactionClient, ids: string[]) => Promise<Map<string, 原处>>;
  实体: string;
  链接: (sourceId: string) => string;
};
export const 来源登记: Partial<Record<原因来源, 来源读法>> = {
  // sourceId = 删除申请行的 id（直接删也记一行）
  删除: {
    读: async (db, ids) => new Map((await 分段查(ids, (段) => db.entDeleteRequest.findMany({ where: { id: { in: 段 } }, select: { id: true, reason: true, customerId: true } }))).map((r) => [r.id, { 原文: r.reason, 客户: r.customerId }])),
    实体: "EntDeleteRequest",
    链接: () => "/delete-requests", // delete-request-core 的 删除申请页；那边引着本文件，这里不反引
  },
  // sourceId = 项目编号
  判无效: {
    读: async (db, ids) => new Map((await 分段查(ids, (段) => db.entLeadVerify.findMany({ where: { projectId: { in: 段 } }, select: { projectId: true, invalidReason: true, project: { select: { customerId: true } } } }))).map((r) => [r.projectId, { 原文: r.invalidReason, 客户: r.project.customerId }])),
    实体: "Project",
    链接: (id) => `/projects/${id}`,
  },
};
export const 接上的来源 = (): 原因来源[] => Object.keys(来源登记) as 原因来源[];
