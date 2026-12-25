/** 岗位账号的「全空」条件，从 team-scope.ts 搬出（T-1056，只为它不再变长） */
import { Prisma } from "@/generated/prisma";
import { 财务板块表 } from "@/lib/project/finance-board/write-scopes";

/** 这张表随便一个字符串列（有的表主键不叫 id） */
const 一个字符列 = (model: string): string => Prisma.dmmf.datamodel.models.find((m) => m.name === model)!.fields.find((f) => f.kind === "scalar" && f.type === "String" && !f.isList)!.name;
/** 全空：平时会加限定的表（有限定）、合同、回款、财务板块那几张换成查不到任何一条；别的（账号、设置、通知）照旧 */
// 不能写 { OR: [] }：并限定 把它套进 AND，Prisma 会整个丢掉、变成不限（见 soft-delete-core.ts 写库总闸）
export const 全空条件于 = (model: string, 有限定: boolean): Record<string, unknown> | null =>
  (有限定 || model === "EntProjectContract" || model === "EntProjectPayment" || 财务板块表.has(model) ? { [一个字符列(model)]: { in: [] } } : null);
