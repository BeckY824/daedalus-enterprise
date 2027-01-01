/**
 * 发票原件谁能拿（T-1056，定稿二-8）：一张票涉及几个负责人的单，原件只给财务和系统管理员；整张都是一个负责人的单，照原来的规矩。
 * 只收紧：调用方先过原来的判断，这里再挡一道。财务板块关着直接放行、不查库。服务端专用。
 */
import { 包库 } from "@/lib/pack-db";
import { 看全部 } from "@/lib/team-scope";
import { 看已删 } from "@/lib/enterprise/soft-delete-core";
import { 能办 } from "@/lib/enterprise/finance-people";
import { 是系统管理员, type 谁 } from "@/lib/enterprise/permissions";
import type { 组织 } from "@/lib/project-core/org-core";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";

const prisma = 包库("财务");

export async function 原件拿得到(me: 谁, org: 组织 | null, invoiceId: string): Promise<boolean> {
  if (!财务板块开着()) return true;
  if (org && (能办("财务", me, org) || 是系统管理员(me, org))) return true;
  // 别人的单、回收站里的单也算在这张票里，不能按看的人的范围查
  return 看已删(() => 看全部(async () => {
    const 列 = { orderCount: true, project: { select: { ownerId: true } } } as const;
    const 票 = await prisma.entProjectInvoice.findUnique({ where: { id: invoiceId }, select: { ...列, invoiceNo: true, voidedAt: true } });
    if (!票) return false;
    // 作废的票连同号里作废过的行一起看
    const 行们 = 票.invoiceNo ? await prisma.entProjectInvoice.findMany({ where: { invoiceNo: 票.invoiceNo, ...(票.voidedAt ? {} : { voidedAt: null }) }, select: 列 }) : [票];
    // 声明含几单还没录齐：没录的那几单是谁的不知道，不算「整张都是自己的」
    return new Set(行们.map((x) => x.project.ownerId)).size === 1 && 行们.length >= Math.max(...行们.map((x) => x.orderCount ?? 1));
  }));
}
