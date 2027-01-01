/**
 * 导入写「合同金额 / 合同币种」那一格时的跳过判断（金额第二刀 H）：「多合同」开着且这个项目已有合同行 = 项目上那一格只读，
 * 导入（含冲突「采用原系统」）不写这两格，说明进「没写进去的」：「这个项目有 N 份合同，请在项目里改」。关着一句不查库。
 */
import { 多合同开着 } from "@/lib/project-core/contracts-switch";
import { 合同格有合同话 } from "../project/contract-card";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";
import { 项目口 } from "@/packs/project-steps";
import { 要走改合同话 } from "@/lib/project-core/settle-words";

export const 合同格键们 = ["contractAmount", "contractCurrency"] as const;
type 项目行 = { phase: string; node: string; currency: string; contractAmount: number | null; contractCurrency: string | null };
type 库 = { entProjectContract: { count: (a: { where: { projectId: string; status?: string } }) => Promise<number> }; project: { findUnique: (a: { where: { id: string }; select: Record<keyof 项目行, true> }) => Promise<项目行 | null> } };

/** 财务板块开着、签订合同已完成、这次导入会改掉原来的合同金额或币种：导入不写，要走「发起变更」 */
async function 要走变更(tx: unknown, id: string, 值: Record<string, unknown>): Promise<boolean> {
  if (!财务板块开着()) return false;
  const p = await (tx as 库).project.findUnique({ where: { id }, select: { phase: true, node: true, currency: true, contractAmount: true, contractCurrency: true } });
  if (!p) return false;
  const 后 = {
    contractAmount: "contractAmount" in 值 ? (值.contractAmount == null || 值.contractAmount === "" ? null : Number(值.contractAmount)) : p.contractAmount,
    contractCurrency: "contractCurrency" in 值 ? ((值.contractCurrency as string | null) || null) : p.contractCurrency,
  };
  return 项目口.项目钱要走改合同(p, 后, true) !== null;
}

export async function 合同格要跳过(tx: unknown, id: string, 改动: Record<string, unknown>, 冲: Record<string, unknown>): Promise<boolean> {
  if (!合同格键们.some((k) => k in 改动 || k in 冲)) return false;
  if (多合同开着() && (await (tx as 库).entProjectContract.count({ where: { projectId: id } })) > 0) return true;
  return 要走变更(tx, id, { ...冲, ...改动 });
}

export async function 合同格没写话(tx: unknown, id: string): Promise<string> {
  // 有过合同的只数生效的几份（T-1076，全作废另一句话）；一份都没有的是财务板块拦下的，说走「发起变更」
  const 库里 = (tx as 库).entProjectContract;
  if (多合同开着() && (await 库里.count({ where: { projectId: id } })) > 0) return 合同格有合同话(await 库里.count({ where: { projectId: id, status: "生效" } }));
  return 要走改合同话;
}

type 格们 = Record<string, unknown>;
/** 导入 / 采用原系统共用：要跳过就把这两格从 改动 / 冲 / before 里去掉、「上次已写」留旧值、说明记进「没写进去的」，回 true（调用方再把「金额没写」置真） */
export async function 跳过合同格(
  tx: unknown, id: string,
  m: { 改动: 格们; 冲: 格们; before: 格们; 上次: 格们; 新上次: 格们 },
  记: (话: string) => Promise<void>,
): Promise<boolean> {
  if (!(await 合同格要跳过(tx, id, m.改动, m.冲))) return false;
  for (const k of 合同格键们) {
    delete m.改动[k];
    delete m.冲[k];
    delete m.before[k];
    if (k in m.上次) m.新上次[k] = m.上次[k];
    else delete m.新上次[k];
  }
  await 记(await 合同格没写话(tx, id));
  return true;
}
