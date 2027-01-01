/**
 * 项目页节点卡「更多」里的「退回上一步」能退到哪（M-节点-11）：同一大阶段里往前一个节点。
 * 只管「位置上退不退得了」，谁能退由调用方判（和 db.ts 改节点 同一套）；方向规矩用现成的 改节点问题，不另写。
 * 不摆的：有结局的（走「改回进程」）、阶段第一个节点（跨阶段不能退）、隐藏潜客培育开着时退回潜客培育（M-节点-12 ④）、
 * 会解开合同金额锁的（财务板块开着、合同金额已有时，从「首款到账」退回「签订合同」就能绕过财务直接改金额）。
 */
import { 改节点问题, 本套位置, 是阶段, type 位置 } from "@/lib/project-core/nodes";
import { 同名们, 企业版字典, type 阶段字典 } from "@/lib/project-core/stage-dict";
import { 取项目合同金额 } from "@/lib/project-core/contracts";
import { 合同格列, type 项目合同格 } from "./order-amount";
import { 签订合同已完成 } from "@/lib/project-core/nodes";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";

type 合同项目 = 项目合同格 & { currency: string };
/** 查库判 合同锁着 要取的列 */
export const 合同锁列 = { phase: true, node: true, result: true, currency: true, ...合同格列 } as const;

/** 现在退一步会把「签订合同已完成」退成没完成，而合同金额已经有了 */
export function 合同锁着(p: 位置 & 合同项目): boolean {
  if (!财务板块开着() || !是阶段(p.phase) || 取项目合同金额(p).数 == null) return false;
  const 现 = 本套位置(p, 企业版字典), 列 = 企业版字典.节点们[p.phase];
  const 到 = 列[列.indexOf(现.node) - 1];
  return !!到 && 签订合同已完成(现) && !签订合同已完成({ phase: p.phase, node: 到 });
}

export function 上一步节点(当前: 位置, 字典: 阶段字典, 隐藏潜客培育: boolean, 合同?: 合同项目): string | null {
  if (当前.result || !是阶段(当前.phase)) return null;
  if (合同 && 合同锁着({ ...合同, ...当前 })) return null;
  const 现 = 本套位置(当前, 字典);
  const 列 = 字典.节点们[当前.phase];
  const 到 = 列[列.indexOf(现.node) - 1];
  if (!到 || (隐藏潜客培育 && 当前.phase === "线索" && 同名们(到).includes("潜客培育"))) return null;
  return 改节点问题({ phase: 现.phase, node: 到 }, { ...现, balanceSettled: false, acceptancePassed: false }, undefined, true, 字典) ? null : 到;
}
