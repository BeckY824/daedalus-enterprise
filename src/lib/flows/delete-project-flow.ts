/** 页面上删一个项目（从 lib/project/db 拆出来，T-1798） */
import { 不能彻底删话 } from "@/lib/biz-core/confirmed-payment-guard";
import { 查完再写 } from "@/lib/check-then-write";
import { 有规矩 } from "@/lib/house-rules";
import { 权限组织 } from "@/lib/biz-core/org";
import { 能删除, 能删一些 } from "@/lib/biz-core/permissions";
import { 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 项目删除拦, 删项目内 } from "@/lib/project/delete-project";
import { 核直接删, 直接删门槛, 直接删登记, 通知申请作废, type 作废行 } from "@/lib/enterprise/delete-request-core";
import { 请归原因 } from "@/lib/enterprise/reason-write";
import { 客户状态自动, 跟着项目重算 } from "@/lib/biz-core/cust-status-auto-db";
import { 项目不能删提示, type 谁 } from "@/lib/project-core/db";
import { 能管项目 } from "@/lib/biz-core/project-can";
type 结果 = { ok: true } | { ok: false; error: string };

/**
 * 删项目：负责人、老板、主管。节点变更、组员、跟进挂的节点随项目级联；跟进本身留在客户下。
 * 删客户前要先删光它的项目（customers/actions 删除依赖错误）
 * 企业版（V3.5.1，11-03）：系统管理员，或项目负责人本人（销售、销管、渠运，项目不在公海）能删，删了进回收站（软删，能恢复）；
 * 别人（条线总管理、组员、管理员 admin）一律拒，不存在的 id 对非系统管理员也回同一句（不先露「不在了」）
 */
export async function 删项目(me: 谁, projectId: string, 原因?: string): Promise<结果 & { name?: string; customerId?: string; ownerId?: string; 作废的?: 作废行[]; 原因?: string | null; 待归?: string[] }> {
  const 状态开 = await 客户状态自动();
  const org = await 权限组织();
  if (有规矩("项目")) {
    if (!能删一些(me, org)) return { ok: false, error: 项目不能删提示 };
    const 门槛 = await 直接删门槛();
    return 查完再写(async (tx) => {
      const p = await tx.project.findUnique({ where: { id: String(projectId ?? "") }, select: { id: true, name: true, customerId: true, ownerId: true, pooledAt: true, awaitAssignAt: true } });
      if (!p) return { ok: false as const, error: 能删除(me, org, null) ? "这个项目已经不在了，刷新看看" : 项目不能删提示 };
      if (!能删除(me, org, p.pooledAt ? null : p.ownerId)) return { ok: false as const, error: 项目不能删提示 };
      // T-1025：开关开着时，要走申请的人不能直接删；系统管理员要写原因。开关关着 = 照旧
      const 核 = 核直接删(me, org, [p.pooledAt ? null : p.ownerId], 原因, 门槛);
      if (!核.ok) return 核;
      const 拦 = await 项目删除拦(tx, p, me);
      if (拦) return { ok: false as const, error: 拦 };
      const 现在 = new Date();
      if (!(await 删项目内(tx, me, 状态开, p, 现在))) return { ok: false as const, error: "这个项目已经不在了，刷新看看" };
      const { 作废的, 待归 } = await 直接删登记(tx, me, "project", [{ id: p.id, customerId: p.customerId, 名: p.name }], 核.原因, 现在);
      // P-删-10：删的时候谁负责（项目公海里的没有），删除入口据此通知负责人
      return { ok: true as const, name: p.name, customerId: p.customerId, ownerId: p.pooledAt ? "" : p.ownerId, 作废的, 原因: 核.原因, 待归 };
    }).then(async (r) => { if (r.ok) { 忘掉企业版范围(); 请归原因(r.待归 ?? []); await 通知申请作废(r.作废的 ?? []); } return r; }); // 组员看得到的客户名单跟着项目算
  }
  return 查完再写(async (tx) => {
    const p = await tx.project.findUnique({ where: { id: String(projectId ?? "") }, select: { id: true, name: true, ownerId: true, pooledAt: true, customerId: true } });
    if (!p) return { ok: false as const, error: "这个项目已经不在了，刷新看看" };
    if (!能管项目(me, p, org)) return { ok: false as const, error: "只有项目负责人、老板或主管能删项目" };
    // 有已确认回款的项目不能彻底删（E-1309 2；这条是不走回收站的直接删，企业版开着软删时走上面那条进回收站）
    const 挡 = await 不能彻底删话(tx, "项目", [p.id]);
    if (挡) return { ok: false as const, error: 挡 };
    await tx.project.delete({ where: { id: p.id } });
    // 删掉的项目不算进客户状态（删光了 = 清空）
    await 跟着项目重算(tx, 状态开, [p.customerId]);
    return { ok: true as const, name: p.name, customerId: p.customerId };
  });
}
