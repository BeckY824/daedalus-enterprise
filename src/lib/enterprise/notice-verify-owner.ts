/** 线索验证待办：标题，和换负责人之后补发（notice-sources.ts 的 验证待办跟人 调） */
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 项目不在公海 } from "@/lib/project-core/pool-cond";
import { 到卡, 验证落点 } from "@/lib/biz-core/proof-card";
import type { 待哪步 } from "@/lib/project-core/lead-verify";
import { notify } from "./notify";
import { 读组织, 在职负责人或上级 } from "@/lib/biz-core/org";

export const 验证标题: Record<待哪步, (项目: string) => string> = {
  市场复核: (p) => `线索「${p}」判了无效，待你复核`,
  总管理终判: (p) => `线索「${p}」待你最终确认`,
  销售终验: (p) => `线索「${p}」管理员判了有效，待你确认`,
  销售认领: (p) => `线索「${p}」管理员最终判了有效，待你认领`,
};

/**
 * 换负责人之后（T-1276）：停在销售终验 / 认领的线索，现在该办的人手里还没有这一步的待办就补一条，标题、键式同上面那条。
 * 不带参数扫全部（在等负责人的只有几条），换人的路在事务提交后调一行，钟上再兜一遍；这一步发过的不重发。
 * 原来那位的那条由消息现况（notice-live.ts「已改给别人」）判成办完
 */
export async function 补验证待办(): Promise<void> {
  const 们 = await 看全部(() => prisma.entLeadVerify.findMany({
    where: { pending: { in: ["销售终验", "销售认领"] }, project: { ...项目不在公海, result: null, deletedAt: null } },
    select: { projectId: true, pending: true, updatedAt: true, project: { select: { name: true, ownerId: true } } },
  }));
  if (!们.length) return;
  const org = await 读组织();
  for (const v of 们) {
    const 步 = v.pending as "销售终验" | "销售认领";
    const 收 = 在职负责人或上级(org, v.project.ownerId);
    const 有 = new Set((await 分段查(收, (段) => prisma.entNotice.findMany({ where: { userId: { in: 段 }, kind: "线索验证", dedupeKey: { startsWith: `verify:${v.projectId}:${步}:` } }, select: { userId: true } }))).map((n) => n.userId));
    await notify(收.filter((id) => !有.has(id)), {
      kind: "线索验证",
      title: 验证标题[步](v.project.name),
      body: "这条线索换了负责人，现在等你处理。",
      link: 到卡(v.projectId, 验证落点),
      key: `verify:${v.projectId}:${步}:${v.updatedAt.getTime()}`,
    });
  }
}
