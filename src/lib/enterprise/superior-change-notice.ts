/**
 * 换了直属上级，TA 发起、还没批的历史留存划转补通知给现任上级（T-1503）。
 * 划转由申请人现在的直属上级批（legacy-transfer 的 能审 是现算的），只在申请时通知过一次：不补，新上级不知道有东西等他批。
 * 退回公海的申请不在此列：提交时就定了审批人（release-cap），换上级后仍归原来那位批。
 */
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 字典of } from "@/lib/project-core/nodes";
import { 生效组织规则 } from "@/lib/project-core/org-rules-store";
import { 权限组织 } from "@/lib/biz-core/org";
import { 直属上级of } from "@/lib/project-core/org-core";
import { 状态, 清理失效申请, 通知审核人 } from "./legacy-transfer";

/**
 * 上级改动存成之后调（事务外）。按库里此刻的上级发，不认调用方以为的那位；同一条申请同一个人只有一条（通知审核人 的 key），多调几次无妨。
 * 发不出去只记日志，不影响已经存好的改动
 */
export async function 换上级补划转通知(人们: readonly string[], 现在 = new Date()): Promise<void> {
  try {
    await 看全部(async () => {
      const 待批 = () => 分段查([...new Set(人们)], (段) => prisma.entLegacyTransfer.findMany({ where: { status: 状态.待, byUserId: { in: 段 } }, select: { id: true, projectId: true, byUserId: true } }));
      if (!(await 待批()).length) return;
      const org = await 权限组织(prisma); // 直接读库：上级刚改完，不拿缓存里的
      if (!org) return;
      await 清理失效申请(字典of(true, (await 生效组织规则()).阶段.出口叫法), 现在);
      const 行们 = await 待批();
      const 项目名 = new Map((await 分段查(行们.map((r) => r.projectId), (段) => prisma.project.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } }))).map((p) => [p.id, p.name]));
      const 人名 = new Map((await 分段查([...new Set(行们.map((r) => r.byUserId))], (段) => prisma.user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } }))).map((u) => [u.id, u.name]));
      for (const r of 行们) {
        const 上级 = 直属上级of(org, r.byUserId);
        if (上级) await 通知审核人(人名.get(r.byUserId) ?? "", 项目名.get(r.projectId) ?? "", [上级], r.id);
      }
    });
  } catch (e) {
    console.error("[换上级] 待批划转没通知到新上级", e);
  }
}
