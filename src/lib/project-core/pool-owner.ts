/** 从 lib/project/pool-owner 拆出来、企业版也要用的那几个：只靠底层，说明见原文件 */
import type { Prisma } from "@/generated/prisma";
import { 有规矩 } from "@/lib/house-rules";
import { 公海规则 } from "@/lib/project-core/pool-rules";
import { 看全部 } from "@/lib/team-scope";

/** 项目在公海里时 ownerId 写这个 */
export export const 公海无负责人 = "";

/** 企业版、且规则要进公海清负责人 */
export export function 进公海清负责人(): boolean {
  return 有规矩("公海") && 公海规则.进公海清负责人;
}

/** 企业版、且规则不让历史负责人看公海里的这个项目 */
export export function 原负责人回避(): boolean {
  return 有规矩("公海") && !公海规则.原负责人看得到公海项目;
}

type 读痕 = Pick<Prisma.TransactionClient, "projectNodeLog">;

/**
 * 按 id 查的大名单一批多少个：SQLite 一句最多 999 个参数，留足范围层那些条件的位置（11-02）。
 * 过限交给 Prisma 自己拆不靠谱：条件带否定拆不了（P2029），orderBy 字段没 select 拆完合不上（panic「no entry found for key」）
 */
export export const 一批id数 = 400;

/** 几个项目各自的历史负责人（最近一条 pool-release 的 fromOwnerId）。没放回过的不在里面 */
export async function 历史负责人们(db: 读痕, projectIds: string[]): Promise<Map<string, string>> {
  const 们 = new Map<string, string>();
  const ids = [...new Set(projectIds)];
  // 同一个项目的留痕都在同一批，每批自己排好序就够。一批一批来：db 可能是事务
  for (let i = 0; i < ids.length; i += 一批id数) {
    const 行 = await 看全部(() => db.projectNodeLog.findMany({
      where: { projectId: { in: ids.slice(i, i + 一批id数) }, kind: "pool-release" },
      orderBy: [{ at: "desc" }, { id: "desc" }],
      select: { projectId: true, fromOwnerId: true },
    }));
    const 看过 = new Set<string>();
    for (const l of 行) {
      if (看过.has(l.projectId)) continue;
      看过.add(l.projectId);
      if (l.fromOwnerId) 们.set(l.projectId, l.fromOwnerId);
    }
  }
  return 们;
}

/** 一个项目的历史负责人；没放回过 / 留痕没记人返回 null */
export async function 历史负责人(db: 读痕, projectId: string): Promise<string | null> {
  return (await 历史负责人们(db, [projectId])).get(projectId) ?? null;
}
