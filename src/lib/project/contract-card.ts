/**
 * 项目详情「合同」卡的纯函数和话（金额第二刀 H 单）：不读库、不 import prisma，卡片组件（浏览器）和服务端都能用。
 * 取数在 contract-card-db.ts，写在 contracts-db.ts，页面在 projects/[id]/ProjectContractsCard.tsx。
 */
import type { 原因门槛 } from "@/lib/enterprise/reason-text";
import { 金额 } from "@/lib/currency";
import { 合计合同, 两位, type 合同行 } from "@/lib/project-core/contracts";

export const 刚有人改过话 = "刚有人改过这份合同，刷新后再改（你填的内容还在）";
export const 结算已确认提示 = "结算已确认，改合同不影响结算金额";
export const 作废原因必填话 = "作废要写原因";
/** 「N 份合同」只数生效的（作废的在合同区里照旧看得到） */
export const 生效份数 = (们: readonly unknown[]) => 们.filter((c) => (c as { status?: string }).status === "生效").length;
export const 合同格有合同话 = (n: number) => (n ? `这个项目有 ${n} 份合同，请在项目里改` : "这个项目的合同都作废了，请在项目里改");
export const 合同格跳转话 = "合同金额取自下面的合同，点这里去合同卡改";
export const 作废原因选项 = ["签错了", "客户取消", "重新签订", "金额调整"] as const;

export type 合同卡条 = 合同行 & { createdAt: string };
export type 合同卡数据 = {
  projectId: string;
  /** 按建的先后，不含排序；卡片用 合同排序 */
  合同们: 合同卡条[];
  /** 生效合同按币种分行合计（不同币种不相加）；没有生效合同 = 空 */
  合计: { 币种: string; 数: number }[];
  能写: boolean;
  /** 签约后改金额要走「发起变更」（T-1260）：有这项 = 新增 / 改 / 作废收起，只摆这一个钮；灰 = 不能点的原因，等 = 在走的那笔在等谁 */
  变更?: { 可发起: boolean; 灰?: string; 等?: string };
  /** 原因填写开着（T-1041）：作废原因改手填，带门槛；没这项 = 照旧点选 */
  原因门槛?: 原因门槛;
  结算已确认: boolean;
  /** 合同自动识别的入口（T-1131）：开关开着、能录合同、不是外贸项目才有 */
  识别?: { 已有阶段: boolean };
  /** 项目上登记的那一格（没有合同行时卡里说一句用） */
  项目格: { 数: number | null; 币: string | null };
};

/** 合同卡点「发起变更」→ 合同变更卡展开表单（两张卡各自懒载，走页面事件） */
export const 发起变更事件 = "contract-change:start";
export const 变更卡落点 = "contract-change-card";

/** 生效的在前（按建的先后），作废的灰显排最后 */
export function 合同排序<T extends { status: string; createdAt: string }>(们: readonly T[]): T[] {
  const 序 = (a: T, b: T) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0);
  return [...们.filter((c) => c.status === "生效").sort(序), ...们.filter((c) => c.status !== "生效").sort(序)];
}

/** 补充协议写「+ / −」（可负），主合同不带符号；千分位、币种符号走 金额() */
export function 合同金额字(c: { kind: string; amount: number; currency: string }): string {
  if (c.kind !== "补充协议") return 金额(c.amount, c.currency);
  return `${c.amount < 0 ? "−" : "+"} ${金额(Math.abs(c.amount), c.currency)}`;
}

/** 合计按币种分行：只算生效的 */
export function 合计分行(们: readonly 合同行[]): { 币种: string; 数: number }[] {
  return 合计合同(们, {}).分币种.map((x) => ({ 币种: x.币种, 数: 两位(x.数) }));
}
