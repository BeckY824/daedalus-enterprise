/** 消息点进来带的 ?todo=<类>:<id>（T-1237）：认出类和编号，看这一条还在不在待办里；开票清单分页，顺带算在第几页；不在的说清为什么 */
import { 读项目 } from "@/lib/pack-read";
import { 包库 } from "@/lib/pack-db";
import { 看全部 } from "@/lib/team-scope";
import { 读组织 } from "@/lib/enterprise/org";
import { 看已删 } from "@/lib/enterprise/soft-delete-core";
import type { SessionUser } from "@/lib/auth";
import { 待办类们, type 待办类, type 财务待办数据 } from "@/packs/finance/lib/board/board-todo";
import { 打得开项目 } from "@/lib/project/finance-board/visible";
import { 没价话 } from "@/packs/finance/lib/board/price-db";

const prisma = 包库("财务");

export function 认待办目标(数据: 财务待办数据 | null, todo: string | undefined): { 类: 待办类; id: string; 在: boolean; 页: number } | null {
  const [类, id] = (todo ?? "").split(":");
  if (!数据 || !id || !(待办类们 as readonly string[]).includes(类)) return null;
  const i = 数据[类 as 待办类].findIndex((x) => x.id === id);
  return { 类: 类 as 待办类, id, 在: i >= 0, 页: 类 === "开票" && i >= 0 ? Math.floor(i / 10) + 1 : 1 };
}

export const 找不到话 = "找不到这一条，可能已删除或您看不到";
export const 办完话 = "这一条已经办完";
export const 回收站话 = "这个项目在回收站";
export const 异常话 = "这张单转了异常";
/** 撤回、取消、改回这类：没办过，也不用办了 */
export const 不用办话 = "这一条现在不用办了";

/** 办 = 办过了；没有单个项目的（平台批款）项目号是 null */
type 记录 = { 项目号: string | null; 办: boolean } | null;
const 办过 = (们: readonly string[], s: string) => 们.includes(s);

const 查记录: Record<待办类, (id: string) => Promise<记录>> = {
  放行: async (id) => {
    const r = await prisma.entShipment.findUnique({ where: { id }, select: { projectId: true, status: true } });
    return r && { 项目号: r.projectId, 办: 办过(["已放行", "不同意", "已安排", "已发货", "已签收"], r.status) };
  },
  底价: async (id) => {
    const f = await prisma.entProjectFinance.findUnique({ where: { projectId: id }, select: { suggestedPrice: true } });
    return { 项目号: id, 办: f?.suggestedPrice != null };
  },
  到账: async (id) => {
    const r = await prisma.entProjectPayment.findUnique({ where: { id }, select: { projectId: true, confirmedAt: true } });
    if (r) return { 项目号: r.projectId, 办: !!r.confirmedAt };
    const 批 = await prisma.entPlatformReceipt.findUnique({ where: { id }, select: { confirmedAt: true } });
    return 批 && { 项目号: null, 办: !!批.confirmedAt };
  },
  退款: async (id) => {
    const r = await prisma.entRefund.findUnique({ where: { id }, select: { projectId: true, status: true } });
    return r && { 项目号: r.projectId, 办: 办过(["已确认", "已退回"], r.status) };
  },
  合同: async (id) => {
    const r = await prisma.entContractChange.findUnique({ where: { id }, select: { projectId: true, status: true } });
    return r && { 项目号: r.projectId, 办: 办过(["已同意", "已生效", "已拒绝"], r.status) };
  },
  开票: async (id) => {
    const r = await prisma.entInvoiceRequest.findUnique({ where: { id }, select: { projectId: true, status: true } });
    return r && { 项目号: r.projectId, 办: 办过(["已开", "已退回"], r.status) };
  },
  // 走到异常又不在待办里 = 财务核过了
  取消: async (id) => {
    const p = await 读项目("财务").project.findUnique({ where: { id }, select: { result: true } });
    return p && { 项目号: id, 办: p.result === "异常状态" };
  },
  退货: async (id) => {
    const r = await prisma.entPlatformSettleItem.findUnique({ where: { id }, select: { projectId: true, returnConfirmedAt: true } });
    return r && { 项目号: r.projectId, 办: !!r.returnConfirmedAt };
  },
  结算: async (id) => {
    const p = await 读项目("财务").project.findUnique({ where: { id }, select: { settleStatus: true } });
    return p && { 项目号: id, 办: p.settleStatus === "已确认" };
  },
};

/** 不在待办里的那一条怎么说。数据 = null（不是财务）、编号不对、看不到这单：一律同一句，不透露在不在 */
export async function 说办不了(me: SessionUser, 数据: 财务待办数据 | null, todo: string): Promise<{ 话: string; 去?: string }> {
  const [类, id] = todo.split(":");
  const 没有 = { 话: 找不到话 };
  if (!数据 || !id || !(待办类们 as readonly string[]).includes(类)) return 没有;
  return 看已删(() => 看全部(async () => {
    const r = await 查记录[类 as 待办类](id);
    if (!r) return 没有;
    if (!r.项目号) return { 话: r.办 ? 办完话 : 不用办话 };
    const p = await 读项目("财务").project.findUnique({ where: { id: r.项目号 }, select: { deletedAt: true, result: true } });
    if (!p || !(await 打得开项目(me, await 读组织(), r.项目号))) return 没有;
    if (p.deletedAt) return { 话: 回收站话 };
    if (r.办) return { 话: 办完话 };
    if (p.result === "异常状态") return { 话: 异常话, 去: `/projects/${encodeURIComponent(r.项目号)}` };
    // 底价通知：说得清为什么现在不用填的，原句后面补一句（T-1712）；不带金额
    const 因 = 类 === "底价" ? (await 没价话(r.项目号, p.result, true)).话 : undefined;
    return { 话: 因 ? `${不用办话}。${因}` : 不用办话 };
  }));
}
