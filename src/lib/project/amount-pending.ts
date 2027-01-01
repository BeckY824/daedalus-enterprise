/**
 * 项目「金额待核」（企业版 12-02，客户 E-658 二：某单金额给不出，「在看板合计里保留原值，但标『待核』，不许当成已核数出现在任何对外材料里」）。
 *
 *   - 待核单照旧计入所有合计（看板列头、数据页按币种合计、渠道统计累计成交），合计旁注「含待核 N 单」，看板卡片、列表金额旁带「待核」角标
 *   - 切换：只有系统管理员（总管理）在项目详情金额旁标 / 取消，按业务角色判，不按账号；只读管理员、销售教练、只看某人的人不行
 *   - 留痕：每次切换写一条操作日志（AuditLog entity Project，action amount-pending / amount-pending-off），detail 记改前改后，和改项目同一个事务
 *   - 看得到的项目才能切（读范围找不到回「不在了」）；不是企业版不开
 */
import { 查完再写 } from "@/lib/check-then-write";
import { 有规矩 } from "@/lib/house-rules";
import { 权限组织 } from "@/lib/enterprise/org";
import { 视图写拦 } from "@/lib/enterprise/view-as";
import { 是系统管理员, 只读角色, 只看的人, type 谁 } from "@/lib/enterprise/permissions";
import { 看全部 } from "@/lib/team-scope";
import { 待核话 } from "@/lib/project-core/amount-pending-words";

export { 待核话, 待核旁注, 待核角标字, 待核角标说明 } from "@/lib/project-core/amount-pending-words";

type 组织 = Parameters<typeof 是系统管理员>[1];

export const 标待核动作 = "amount-pending";
export const 取消待核动作 = "amount-pending-off";

/** 能不能切「金额待核」：系统管理员（总管理）；只读角色、只看某人的人不行。org 没读到 = 不能 */
export function 能切金额待核(me: 谁, org: 组织): boolean {
  return !!org && 是系统管理员(me, org) && !只读角色(me, org) && !只看的人(org, me.id);
}

type 结果 = { ok: true; 变了: boolean } | { ok: false; error: string };

/** 标 / 取消「金额待核」：权限在这里判（服务端），界面只是不摆按钮；改项目和写操作日志同一个事务，日志没写上整笔回滚 */
export async function 切金额待核(me: 谁 & { name: string }, projectId: string, 待核: boolean, 现在: Date = new Date()): Promise<结果> {
  if (!有规矩("财务")) return { ok: false, error: "金额待核只在企业版有" };
  await 视图写拦("Project.amountPending");
  const org = await 权限组织();
  if (!能切金额待核(me, org)) return { ok: false, error: 待核话.不能切 };
  return 查完再写(async (tx) => {
    // 按读范围找：看不到的和真删了的一样回「不在了」
    const p = await tx.project.findUnique({ where: { id: String(projectId ?? "") }, select: { id: true, name: true, ownerId: true, amountPending: true, amount: true, currency: true } });
    if (!p) return { ok: false as const, error: "这个项目已经不在了，刷新看看" };
    if (p.amountPending === 待核) return { ok: true as const, 变了: false };
    return 看全部(async () => {
      const 改 = await tx.project.updateMany({ where: { id: p.id, amountPending: !待核 }, data: { amountPending: 待核 } });
      if (!改.count) return { ok: true as const, 变了: false };
      await tx.auditLog.create({
        data: {
          userId: me.id, userName: me.name, action: 待核 ? 标待核动作 : 取消待核动作, entity: "Project", entityId: p.id, at: 现在,
          summary: `项目「${p.name}」金额${待核 ? "标为待核" : "取消待核"}（金额待核：${p.amountPending ? "是" : "否"} → ${待核 ? "是" : "否"}）`,
          detail: JSON.stringify({ 改前: { 金额待核: p.amountPending }, 改后: { 金额待核: 待核 }, 金额: p.amount, 币种: p.currency }),
        },
      });
      return { ok: true as const, 变了: true };
    });
  });
}
