/** 打法审过时审的人附了一句（T-1853）：只给提交人发一条；没写附言不调这里 */
import { prisma } from "@/lib/prisma";
import { notify } from "./notify";
import { 稳 } from "./notice-sources";
import { 附言尾 } from "@/lib/biz-core/reject-reason";
import { 通知文字打码 } from "@/lib/biz-core/notice-mask";
import { 看全部 } from "@/lib/team-scope";

type 哪版 = { playbookId: string; 标题: string; 第几版: number; editorId: string | null; authorId: string | null };

export async function 打法通过附言通知(审人: string, 版: 哪版, 附言: string): Promise<void> {
  await 稳("打法通过附言通知", async () => {
    // 提交人 = 送审那条操作记录上的人（行业层没有作者，改稿的和送审的可能不是一个）；查不到再退回作者 / 最后改稿人
    const 送 = await 看全部(() => prisma.auditLog.findFirst({
      where: { entity: "EntPlaybook", entityId: 版.playbookId, summary: { endsWith: `第 ${版.第几版} 版送审` } },
      orderBy: { at: "desc" },
      select: { userId: true },
    }));
    const 给 = 送?.userId ?? 版.authorId ?? 版.editorId;
    if (!给 || 给 === 审人) return;
    const u = await prisma.user.findUnique({ where: { id: 给 }, select: { active: true } });
    if (!u?.active) return;
    await notify([给], {
      kind: "打法",
      title: `打法「${通知文字打码(版.标题)}」第 ${版.第几版} 版审过生效了`,
      body: 附言尾(附言).trim(),
      link: "/script-library?tab=playbook",
    });
  });
}
