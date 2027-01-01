/** 项目换负责人、放回、领走时记痕（搬自 project/db.ts） */
import { Prisma } from "@/generated/prisma";
import { 分片 } from "@/lib/sql-chunk";
import { 退放 } from "@/lib/biz-core/pool-word";
import { 看全部 } from "@/lib/team-scope";
import { 卡点随项目换人 } from "@/lib/biz-core/blocker-move";
import { 公海领走接手理由, 转让接手理由 } from "@/lib/biz-core/blocker-owner";
import { 转让痕 } from "@/lib/project-core/db";

/**
 * 转让负责人留一行痕：和改节点同一张表，kind = transfer；节点没动，from / to 节点照抄当时的。
 * 手动转让（改项目）和客户转让带着走（carry-over-db）都走这里；放回公海、从公海领取也走这里，kind 换成 pool-release / pool-claim。
 * 有从有到（不是放回公海）时原负责人没完成的卡点认领行一起给到的人（B5，卡点随项目换人；不是企业版什么都不做）
 */
export async function 记转让(
  tx: Prisma.TransactionClient,
  p: { id: string; phase: string; node: string; result: string | null },
  操作人: string, 从: string | null, 到: string | null,
  kind: "transfer" | "pool-release" | "pool-claim" = "transfer",
  reason: string | null = null,
  at?: Date,
) {
  await tx.projectNodeLog.create({ data: 转让痕(p, 操作人, 从, 到, kind, reason, at) });
  if (kind === "pool-release") await 记放回人(tx, [{ id: p.id, 从 }]);
  if (kind !== "pool-release" && 从 && 到 && 从 !== 到) {
    await 卡点随项目换人(tx, p.id, 从, 到, 操作人, kind === "pool-claim" ? 公海领走接手理由 : 转让接手理由);
  }
}

/**
 * 项目放进公海时把原负责人存在 Project.poolPrevOwnerId（迁移 20261203220000）：和 pool-release 留痕同一笔事务里写，每次进公海覆盖。
 * 只在在公海里时有意义，出公海不清；空串（没负责人）和 null 一样存 null。每处写 pool-release 留痕的地方都要调它或走 记转让
 * （守卫 tests/pool-prev-owner-write-guard.test.ts）；一次放很多个（停用成员）按原负责人分组 updateMany
 */
export async function 记放回人(tx: Pick<Prisma.TransactionClient, "project">, 们: { id: string; 从: string | null }[]): Promise<void> {
  const 组 = new Map<string | null, Set<string>>();
  for (const x of 们) {
    const 人 = x.从 || null;
    let 集 = 组.get(人);
    if (!集) 组.set(人, (集 = new Set()));
    集.add(x.id);
  }
  for (const [人, 集] of 组) {
    const ids = [...集];
    // 看全部：限定层回避条件会挡住刚进公海的行（updateMany 加上公海回避，0 行不报错）。回避认列，包 2 不按留痕兜底
    for (const 段 of 分片(ids)) {
      const 改 = await 看全部(() => tx.project.updateMany({ where: { id: { in: 段 } }, data: { poolPrevOwnerId: 人 } }));
      if (改.count !== 段.length) throw new Error(`记${退放()}人：应改 ${段.length} 行，实际 ${改.count} 行（整笔回滚）`);
    }
  }
}
