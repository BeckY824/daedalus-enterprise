/**
 * 客户进公海之前，在写的那笔事务里再核一遍（T-0902）：负责人、能不能放都是在事务外读的，读完到写之间
 * 客户可能刚转给了别人、同事刚在名下新建了线索、刚发起交接、刚提交验证。照旧读的写下去只改一半：
 * 客户进了公海、新负责人被清掉，线索却留在新负责人名下。所以对不上的整位不动：
 * 人工操作（放进公海核心）拒绝并请刷新，自动的（重复咨询收回、恢复后停用负责人去向）跳过这位。三态夜扫、项目超时、离职放公海本来就在事务里重查，不走这里。
 * 事务里多 5 句查询（客户、公海行、在推项目、待确认交接、验证中），不随位数涨（500 位以内）。只给企业版用：别的版本放进公海不动负责人和项目，没有「只改一半」
 */
import type { Prisma } from "@/generated/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 在推项目条件 } from "@/lib/project-core/active";
import { 能进公海的阶段 } from "@/lib/project-core/db";
import { 客户验证中不能放公海 } from "@/lib/project-core/lead-verify-guard";
import { 交接中的客户 } from "@/lib/biz-core/handover-db";

export type 变动 = "换人" | "已在公海" | "不在了" | "订单" | "同事在推" | "交接中" | "验证中";

/** 这几种是客户已经不归原来那位了（或已进公海），不是「他名下有东西拦着」 */
export const 离开原主了 = (x: 变动): boolean => x === "换人" || x === "已在公海" || x === "不在了";

/** 人看的原因（不写谁、不写项目名：操作人不一定看得到） */
export const 变动话: Record<变动, string> = {
  换人: "负责人刚换了人",
  已在公海: "刚进了公海",
  不在了: "刚被删除或合并",
  订单: "名下刚有了没结束的订单阶段项目",
  同事在推: "名下刚有了同事在推的项目",
  交接中: "刚发起了转让交接",
  验证中: "名下刚有线索进入验证",
};

/** 要放的几位全变了：整句拒绝。全是刚进公海的（两人同时退）只说已经放回了。审批 = 批准后照申请人放的（写进申请的作废原因，不叫人刷新） */
export function 都变了话(们: 变动[], 客户叫: string, 审批: boolean): string {
  if (!审批 && 们.every((x) => x === "已在公海")) return `${们.length > 1 ? "选中的" : "这位"}${客户叫}刚被退回公海了，请刷新后再看`;
  const 因 = [...new Set(们)].map((x) => 变动话[x]).join("、");
  return 审批 ? `这位${客户叫}${因}，没有退回` : `${们.length > 1 ? "选中的" : "这位"}${客户叫}${因}，没有退回公海，请刷新后再看`;
}

/** 哪几位和事务外读到的不一样了：客户 id → 变在哪；没变的不在表里。们 = 事务外读到的（负责人是谁） */
export async function 进公海前复核(tx: Prisma.TransactionClient, 们: readonly { id: string; salesOwnerId: string }[]): Promise<Map<string, 变动>> {
  return 看全部(async () => {
    const 变 = new Map<string, 变动>();
    const 主 = new Map(们.map((c) => [c.id, c.salesOwnerId]));
    const ids = [...主.keys()];
    if (!ids.length) return 变;
    const 现在 = new Map((await 分段查(ids, (段) => tx.customer.findMany({ where: { id: { in: 段 } }, select: { id: true, salesOwnerId: true, pool: { select: { customerId: true } } } }))).map((c) => [c.id, c]));
    for (const [id, 原主] of 主) {
      const c = 现在.get(id);
      if (!c) 变.set(id, "不在了");
      else if (c.pool) 变.set(id, "已在公海");
      else if (c.salesOwnerId !== 原主) 变.set(id, "换人");
    }
    const 记 = (id: string, x: 变动) => { if (!变.has(id)) 变.set(id, x); };
    // 订单和同事在推同一句读回来分（口径同 pool-actions 退回拦截、colleague-projects 有同事在推的客户）
    for (const p of await 分段查(ids, (段) => tx.project.findMany({ where: { customerId: { in: 段 }, ...在推项目条件 }, select: { customerId: true, ownerId: true, phase: true } }))) {
      if (!(能进公海的阶段 as readonly string[]).includes(p.phase)) 记(p.customerId, "订单");
      else if (p.ownerId && p.ownerId !== 主.get(p.customerId)) 记(p.customerId, "同事在推");
    }
    for (const id of await 交接中的客户(ids, tx)) 记(id, "交接中");
    for (const id of (await 客户验证中不能放公海(tx, ids)).keys()) 记(id, "验证中");
    return 变;
  });
}
