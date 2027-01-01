/** AI 建客户卡点第二次时，只补没走到的那次分配（从 ai-card-after 拆出来，T-1798） */
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 记分配完, 分配走完了, type 记下的卡 } from "@/lib/biz-core/ai-card-once";
import { 建好再分 } from "@/lib/flows/after-create-assign";
import { 新建后定线 } from "@/lib/enterprise/flow-line";
import type { 分配方向 } from "@/lib/biz-core/customer-region";
import type { 项目线 } from "@/lib/biz-core/assign-line";
import type { 分配方式序号 } from "@/lib/biz-core/dict";
import { 项目不在公海 } from "@/lib/project-core/pool-cond";

/** 客户建好了、分配没走到的：只补分配。回补充的一句话；不用补回空串 */
export async function 补分配(me: Parameters<typeof 建好再分>[0], key: string, 上: 记下的卡): Promise<string> {
  const 分 = 上.分配;
  if (!分) return "";
  try {
    if (await 分配走完了(me.id, key)) return "";
    // 已经分走、进了待分配 / 定时、进了公海的：分过了，不再动
    const p = await 看全部(async () => prisma.project.findFirst({ where: { id: 上.记录, ownerId: me.id, awaitAssignAt: null, scheduledAssignAt: null, ...项目不在公海 }, select: { id: true } }));
    let 话 = "";
    if (p) {
      await 新建后定线(上.记录, me.id);
      const r = await 建好再分(me, { i: 分.i as 分配方式序号, 名: 分.名 }, 上.记录, 分.项目名, 分.业务线 as 项目线 | null, 分.定时 ? { at: new Date(分.定时.at), 接手人: 分.定时.接手人 } : null, 分.方向 as 分配方向 | undefined);
      话 = r?.提示 ?? "";
    }
    await 记分配完(me.id, key);
    return 话;
  } catch {
    return "分配没做成，再点一次只补分配";
  }
}
