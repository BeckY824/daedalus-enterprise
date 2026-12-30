/** 离职交接待确认那一行写什么；T-1363：发起后转走、进了公海的客户，确认时会跳过，先说清 */
import { prisma } from "@/lib/prisma";
import { 无负责人占位Id只读 } from "@/lib/no-owner-db";
import { 分段查 } from "@/lib/sql-chunk";
import { 读ids, 离职范围of, 是分线行, 分线记 } from "@/lib/enterprise/handover-db";
import { 离职段 } from "@/lib/enterprise/offboard-handover";

export const 列几位 = 10;

export function 读个数(s: string): Record<string, number> {
  try {
    const v = JSON.parse(s);
    if (!v || typeof v !== "object") return {};
    return Object.fromEntries(Object.entries(v).filter((e): e is [string, number] => typeof e[1] === "number"));
  } catch {
    return {};
  }
}

/** 每笔里会跳过的客户和原因（确认离职交接 只转还归原负责人、不在公海的）。要在 看全部 里调 */
export async function 离职会跳过(行: readonly { id: string; way: string | null; fromUserId: string; toUserId: string; customerIds: string }[]): Promise<Map<string, Map<string, string>>> {
  const 们 = 行.filter((h) => 离职范围of(h.way) !== "项目");
  const 现归 = new Map((await 分段查([...new Set(们.flatMap((h) => 读ids(h.customerIds)))], (段) => prisma.customer.findMany({ where: { id: { in: 段 } }, select: { id: true, salesOwnerId: true, pool: { select: { customerId: true } } } }))).map((c) => [c.id, c]));
  const 占位 = await 无负责人占位Id只读(prisma);
  return new Map(们.map((h) => [h.id, new Map(读ids(h.customerIds).flatMap((id): [string, string][] => {
    const c = 现归.get(id);
    return c?.pool ? [[id, "已进公海"]] : c && c.salesOwnerId !== h.fromUserId ? [[id, c.salesOwnerId === h.toUserId ? "已在接手人名下" : c.salesOwnerId && c.salesOwnerId !== 占位 ? "已转给别人" : "现在没有负责人"]] : [];
  }))]));
}

/** 离职交接交的是什么：「1 位客户：甲」「1 个项目：X」「全部：3 位客户、2 个项目」 */
export function 离职说(h: { way: string | null; counts: string; projectIds: string }, 客户名: Map<string, string>, 项目名: Map<string, string>, 客户ids: string[], 会跳: ReadonlyMap<string, string> = new Map()): string {
  const 范围 = 离职范围of(h.way);
  const 带注 = (id: string, 名: string) => (会跳.has(id) ? `${名}（${会跳.get(id)}，确认时会跳过）` : 名);
  const 列 = (ids: string[], 名: Map<string, string>) => {
    const 们 = ids.slice(0, 列几位).flatMap((id) => { const x = 名.get(id); return x ? [带注(id, x)] : []; });
    return 们.length ? `：${们.join("、")}${ids.length > 们.length ? ` 等 ${ids.length} 个` : ""}` : "";
  };
  const 没列出 = 会跳.size > 列几位 ? `，另有 ${会跳.size - 列几位} 位也会跳过` : "";
  if (范围 === "客户") return `${客户ids.length} 位客户${列(客户ids, 客户名)}${没列出}`;
  if (范围 === "项目") { const ids = 读ids(h.projectIds); return `${ids.length} 个项目${列(ids, 项目名)}`; }
  // 全部：只给个数，不点名（已归别的同事的客户，接手人本来看不到）
  const 数 = new Map<string, number>();
  for (const 因 of 会跳.values()) 数.set(因, (数.get(因) ?? 0) + 1);
  return `${是分线行(h.way) ? `${分线记(h.counts).线}这一笔` : "全部"}（${离职段(读个数(h.counts)) || "名下剩下的"}）${数.size ? `；其中 ${[...数].map(([因, n]) => `${n} 位${因}`).join("、")}，确认时会跳过` : ""}`;
}

/** 离职交接确认框里那句：确认后什么转给接手人（和 确认离职交接 实际做的一致） */
export function 离职确认说明(h: { way: string | null; counts: string }): string {
  if (是分线行(h.way)) {
    const { 线, 其余 } = 分线记(h.counts);
    return `确认后原负责人名下${线}线的客户（连同联系人、沟通记录、他自己负责的项目、没做完的待办和计划）${其余 ? "、没标业务线的客户、线索、渠道" : ""}转到你名下；${其余 ? "" : "线索、渠道不在这笔里；"}同事负责的项目负责人不变。`;
  }
  const 范围 = 离职范围of(h.way);
  if (范围 === "客户") return "确认后这位客户和名下的联系人、沟通记录，连同原负责人自己负责的项目、没做完的待办和计划，都转到你名下；同事负责的项目负责人不变（待分配的一起转给你）。客户备注里会留一行交接记录。";
  if (范围 === "项目") return "确认后这个项目的负责人改成你，卡点认领跟着转；客户负责人不变。";
  return "确认后原负责人名下的客户（连同联系人、沟通记录、他自己负责的项目、没做完的待办和计划）、线索、渠道都转到你名下；同事负责的项目负责人不变（待分配的一起转给你）。客户备注里会留一行交接记录。";
}
