/** 卡点的认领行换人、卡点脱离沟通。从 lib/project/blocker.ts 下沉：企业版也要用；函数体一字没改 */
import type { Prisma } from "@/generated/prisma";
import { 看已删 } from "@/lib/biz-core/soft-delete-core";
import { 看全部 } from "@/lib/team-scope";

export function 记(tx: Prisma.TransactionClient, blockerId: string, userId: string, action: string, extra: { fromUserId?: string | null; toUserId?: string | null; note?: string | null } = {}) {
  return tx.entBlockerLog.create({ data: { blockerId, userId, action, ...extra } });
}

/**
 * 把一批卡点上 从 的未完成认领行挪给 到：到 已经认领过的，删掉 从 那行，到 那行要是点过完成就退回未完成（多了一份活）。
 * 已解决的不动（锁定）。每条记一行流转。返回挪了几条卡点
 */
export async function 挪认领(
  tx: Prisma.TransactionClient, where: Prisma.EntBlockerWhereInput, 从: string, 到: string, 操作人: string, action: string, note: string | null,
  /** 这几个项目上的认领行不挪（内存里滤；F-057：名单可能上千，不塞 projectId notIn 过 SQLite 参数上限） */
  跳过项目?: ReadonlySet<string>,
): Promise<number> {
  if (从 === 到) return 0;
  const 全部行 = await tx.entBlockerClaim.findMany({ where: { userId: 从, done: false, blocker: { ...where, status: { not: "已解决" } } }, select: { id: true, blockerId: true, blocker: { select: { projectId: true } } } });
  const 行们 = 跳过项目?.size ? 全部行.filter((c) => !跳过项目.has(c.blocker.projectId)) : 全部行;
  for (const c of 行们) {
    const 有 = await tx.entBlockerClaim.findUnique({ where: { blockerId_userId: { blockerId: c.blockerId, userId: 到 } } });
    if (有) {
      await tx.entBlockerClaim.delete({ where: { id: c.id } });
      if (有.done) await tx.entBlockerClaim.update({ where: { id: 有.id }, data: { done: false, doneAt: null } });
    } else {
      await tx.entBlockerClaim.update({ where: { id: c.id }, data: { userId: 到 } });
    }
    await 记(tx, c.blockerId, 操作人, action, { fromUserId: 从, toUserId: 到, note });
  }
  return 行们.length;
}

export const 公海领走接手理由 = "项目从公海领走，接手原负责人的卡点";
export const 转让接手理由 = "项目换负责人，接手原负责人的卡点";
export const 移出组员接手理由 = "移出项目组，认领行转给项目负责人";
/* ───────────── 沟通删了卡点留着（B13） ───────────── */

let followUpId可空: boolean | null = null;
/** 老库的 EntBlocker.followUpId 是 NOT NULL + 级联（建表时那样，迁移改不了约束）；新装的库按 prisma 建，可空、SetNull */
async function 沟通列可空(tx: Prisma.TransactionClient): Promise<boolean> {
  if (followUpId可空 !== null) return followUpId可空;
  const 列 = await tx.$queryRawUnsafe<{ name: string; notnull: number | bigint }[]>(`PRAGMA table_info("EntBlocker")`);
  followUpId可空 = Number(列.find((c) => c.name === "followUpId")?.notnull ?? 1) === 0;
  return followUpId可空;
}
/** 测试用：换库之后重新探 */
export function 忘掉沟通列(): void { followUpId可空 = null; }

/**
 * 彻底删沟通记录之前调：这些沟通上的卡点脱开（followUpId 置空），卡点照旧在。
 * 老库置不了空：返回「还挂着卡点、这次不能彻底删」的沟通 id，调用方跳过它们（留在回收站里）
 */
export async function 卡点脱离沟通(tx: Prisma.TransactionClient, followUpIds: readonly string[]): Promise<Set<string>> {
  if (!followUpIds.length) return new Set();
  const 挂着 = await 看已删(() => 看全部(() => tx.entBlocker.findMany({ where: { followUpId: { in: [...followUpIds] } }, select: { followUpId: true } })));
  if (!挂着.length) return new Set();
  if (await 沟通列可空(tx)) {
    await 看已删(() => 看全部(() => tx.entBlocker.updateMany({ where: { followUpId: { in: [...followUpIds] } }, data: { followUpId: null } })));
    return new Set();
  }
  return new Set(挂着.map((b) => b.followUpId!).filter(Boolean));
}
