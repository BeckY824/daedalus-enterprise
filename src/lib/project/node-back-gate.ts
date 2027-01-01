/**
 * 节点往回挪、会把「签订合同已完成」退成没完成时的服务端拦截（T-1270）。改节点 里问这里，财务板块关着一个库也不读。
 * 撤销（撤销条，带 是撤销）：没有到账、没有开票照旧撤得了；退回 / 手动改节点：合同金额已经有了就拒（和 node-back.ts 合同锁着 同一把尺）。不分角色。
 */
import type { Prisma } from "@/generated/prisma";
import { 取项目合同金额 } from "@/lib/project-core/contracts";
import { 改写合同列 } from "./contracts-db";
import { 过拦 } from "@/packs/guards";
import { 签订合同已完成 } from "@/lib/project-core/nodes";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";

export const 有账不能退话 = "已经有到账或开票，先处理再退回";
export const 合同锁退话 = "签订合同已经完成、合同金额已经有了，不能退回；改金额走「发起变更」";

type 项目 = Parameters<typeof 改写合同列>[0][number] & { id: string };
type 节点位 = { phase: string; node: string };

export async function 退回解锁拦(tx: Prisma.TransactionClient, p: 项目 & { currency: string }, 现: 节点位, 到: 节点位, 撤销: boolean): Promise<string | null> {
  if (!财务板块开着() || !签订合同已完成(现) || 签订合同已完成(到)) return null;
  const 账话 = await 过拦("节点退回", tx, p.id, { p, 话: 有账不能退话 });
  if (账话) return 账话;
  if (撤销) return null;
  const [行] = await 改写合同列([p], tx); // 多合同开着：合同金额认合同表合计
  return 取项目合同金额(行).数 == null ? null : 合同锁退话;
}
