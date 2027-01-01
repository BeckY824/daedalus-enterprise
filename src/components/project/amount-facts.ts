/**
 * 项目金额总览卡从项目详情里用到的那几格（T-1798）：财务包不借项目页的类型。
 * 结算、提成、回款、退款、可开票格的形状归财务包，由用的一方传进来。
 */
import type { 凭证卡数据 } from "@/lib/biz-core/proof-card";
import type { 合同卡数据 } from "@/lib/project/contract-card";
import type { 项目成交钱 } from "@/lib/project/profile-rules";
import type { 已开票格 } from "@/lib/project-core/invoiced-words";

export type 金额卡项目<结算, 提成, 回款项, 退款项, 可开票格> = {
  id: string; amount: number; currency: string; phase: string; 企业版: boolean;
  钱不给?: true;
  必填: { 还差: string[] } | null;
  成交钱?: 项目成交钱 & { 关着可开票?: 可开票格; 别币?: { 币种: string; 数: number }[] };
  可开票手改?: number | null;
  费用显?: { 居间费: boolean; 其他费用: boolean };
  结算?: 结算;
  提成: 提成 | null;
  回款们?: 回款项[];
  回款已退?: 退款项[];
  已开票?: 已开票格;
  合同卡?: 合同卡数据;
  凭证卡?: 凭证卡数据;
};
