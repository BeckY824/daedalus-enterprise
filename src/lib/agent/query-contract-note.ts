/**
 * 首页 AI 通用查询：「多合同」开着时，按「合同金额」筛选 / 排序用合同合计（query-contract-sum.ts）；做不到的（按合同金额分组）
 * 仍按项目上登记的那一格，而列出来的合同金额是合计（G 单），两者可能对不上，AI 必须把这一点明说。关着返回空串。
 */
import { 多合同开着 } from "@/lib/project-core/contracts-switch";
import { 发票合计生效 } from "@/lib/project-core/proof-switch";
import { 认字段, type 查询规格 } from "./query";
import { 按合计查 } from "./query-contract-sum";
import type { BusinessConfig } from "../business-config";

export const 合同金额筛选说明 = "（注意：多合同已开启，这里按项目上登记的合同金额筛选 / 排序，不是多份合同的合计；列出的合同金额是合计，两者可能对不上）";

export const 已开票金额筛选说明 = "（注意：「凭证」已开启，这里按项目上手填的已开票金额筛选 / 排序，不是发票合计；列出的已开票金额是发票合计，两者可能对不上）";

/** 同上，已开票金额版：发票合计生效时，按「已开票金额」筛选 / 排序 / 分组用的是项目上手填那一格，列出来的是发票合计；关着返回空串 */
export function 已开票金额说明(s: 查询规格, b?: BusinessConfig): string {
  if (s.表 !== "项目" || !发票合计生效()) return "";
  const 用到 = (名: string | undefined) => !!名 && 认字段(s.表, 名, b).列 === "invoicedAmount";
  return s.条件.some((c) => 用到(c.字段)) || 用到(s.排序?.字段) || 用到(s.分组) ? 已开票金额筛选说明 : "";
}

export function 合同金额说明(s: 查询规格, b?: BusinessConfig): string {
  if (s.表 !== "项目" || !多合同开着() || 按合计查(s, b)) return "";
  const 用到 = (名: string | undefined) => !!名 && 认字段(s.表, 名, b).列 === "contractAmount";
  return s.条件.some((c) => 用到(c.字段)) || 用到(s.排序?.字段) || 用到(s.分组) ? 合同金额筛选说明 : "";
}
