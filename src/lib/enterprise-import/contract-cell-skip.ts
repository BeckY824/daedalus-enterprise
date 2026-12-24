/**
 * 导入写「合同金额 / 合同币种」那一格时的跳过判断（金额第二刀 H）：「多合同」开着且这个项目已有合同行 = 项目上那一格只读，
 * 导入（含冲突「采用原系统」）不写这两格，说明进「没写进去的」：「这个项目有 N 份合同，请在项目里改」。关着一句不查库。
 */
import { 多合同开着 } from "../project/contracts-switch";
import { 合同格有合同话 } from "../project/contract-card";

export const 合同格键们 = ["contractAmount", "contractCurrency"] as const;
type 库 = { entProjectContract: { count: (a: { where: { projectId: string; status?: string } }) => Promise<number> }; project: { findUnique: (a: { where: { id: string }; select: { id: true } }) => Promise<{ id: string } | null> } };

export async function 合同格要跳过(tx: unknown, id: string, 改动: Record<string, unknown>, 冲: Record<string, unknown>): Promise<boolean> {
  if (!多合同开着()) return false;
  if (!合同格键们.some((k) => k in 改动 || k in 冲)) return false;
  return (await (tx as 库).entProjectContract.count({ where: { projectId: id } })) > 0;
}

export async function 合同格没写话(tx: unknown, id: string): Promise<string> {
  return 合同格有合同话(await (tx as 库).entProjectContract.count({ where: { projectId: id, status: "生效" } }));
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
