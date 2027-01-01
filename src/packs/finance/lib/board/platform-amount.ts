/**
 * 负责人「填订单金额」写入时的两件事（platform-db.ts 的 填订单金额 在同一个事务里调）：
 * 过了「签订合同」就没有比价节点了，写进去之前先比参考底价；
 * 没有合同金额的单，成交额、在跟金额、数据页读的是项目的「预计成交金额」，一起改成订单金额。
 */
import { 改项目 } from "@/lib/pack-write/project";
import { 记操作 } from "@/lib/pack-write/notice";
import { 看全部 } from "@/lib/team-scope"; import { 事务里读 } from "@/lib/pack-read";
import { 节点序号 } from "@/lib/project-core/nodes";
import { 企业版字典 } from "@/lib/project-core/stage-dict";
import { 合同格列 } from "@/lib/project/order-amount";
import { 查低价, 单笔 } from "@/packs/finance/lib/board/price-db";
import { 平台单照比话 } from "@/lib/project/finance-board/price-words";
import type { 包库型 } from "@/lib/pack-db";

type Tx = 包库型<"财务">;

/** 回拦截话 = 别写。还没过「签订合同」的放行，推进时再比（price-advance.ts） */
export async function 过节点订单低价话(tx: Tx, projectId: string, amount: number, currency: string): Promise<string | null> {
  return 看全部(async () => {
    const p = await 事务里读("财务", "项目", tx).project.findUnique({ where: { id: projectId }, select: { phase: true, node: true } });
    if (!p || 节点序号(p, 企业版字典) <= 节点序号({ phase: "商机", node: "签订合同" }, 企业版字典)) return null;
    const 低 = await 查低价(tx, projectId, 单笔(amount, currency));
    return 低 ? `${低}${平台单照比话}` : null;
  });
}

/** 有生效合同、或项目上那格合同金额填过的不动；「金额待核」的标和手改一样不替人摘 */
export async function 订单金额带到预计(tx: Tx, me: { id: string; name: string }, projectId: string, amount: number, currency: string): Promise<void> {
  await 看全部(async () => {
    const p = await 事务里读("财务", "项目", tx).project.findUnique({ where: { id: projectId }, select: { name: true, amount: true, currency: true, ...合同格列 } });
    if (!p || p.contractAmount != null || (p.amount === amount && p.currency === currency)) return;
    if (await 事务里读("财务", "金额", tx).entProjectContract.count({ where: { projectId, status: "生效" } })) return;
    await 改项目("财务", tx, projectId, { amount, currency });
    await 记操作("财务", tx, {
        userId: me.id, userName: me.name, action: "platform-amount-sync", entity: "Project", entityId: projectId,
        summary: `预计成交金额跟着平台单订单金额改了（${p.name}）`,
        detail: JSON.stringify({ 改前: { 预计成交金额: p.amount, 币种: p.currency }, 改后: { 预计成交金额: amount, 币种: currency } }),
      });
  });
}
