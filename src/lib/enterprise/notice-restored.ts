/**
 * 从回收站恢复后告诉在职的现负责人和当初申请删除的人（T-1548）：他们收过「删除了你负责的…」「删除申请已同意」，不说一声不知道它又回来了。
 * 进了客户公海 / 待分配、负责人已停用的，负责人那条不发（那几条路各有通知），申请删除的人照告诉。从不抛
 */
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { notify } from "./notify";
import { 通知里的客户名, 通知里的项目名 } from "./notice-mask";

const 客列 = { id: true, name: true, shortName: true, customerNo: true } as const;

export async function 恢复回来通知(me: { id: string; name: string }, t: "Customer" | "Project", id: string, 换了负责人 = false, 现在: Date = new Date()): Promise<void> {
  try {
    const 行 = t === "Customer"
      ? await 看全部(() => prisma.customer.findUnique({ where: { id }, select: { ...客列, salesOwnerId: true, pool: { select: { customerId: true } } } })).then((c) => c && { 主: c.pool ? null : c.salesOwnerId, 叫: `客户「${通知里的客户名(c)}」` })
      : await 看全部(() => prisma.project.findUnique({ where: { id }, select: { name: true, ownerId: true, pooledAt: true, awaitAssignAt: true, customer: { select: 客列 } } })).then((p) => p && { 主: p.pooledAt || p.awaitAssignAt ? null : p.ownerId, 叫: `项目「${通知里的项目名(p.name, p.customer)}」` });
    if (!行) return;
    const 申请 = await 看全部(() => prisma.entDeleteRequest.findFirst({ where: { kind: t === "Customer" ? "customer" : "project", targetId: id, status: "已同意" }, orderBy: { decidedAt: "desc" }, select: { byUserId: true } }));
    const 在职 = new Set((await prisma.user.findMany({ where: { id: { in: [行.主, 申请?.byUserId].filter((u): u is string => !!u && u !== me.id) }, active: true }, select: { id: true } })).map((u) => u.id));
    const 键 = `trash-restored:${t}:${id}:${现在.getTime()}`;
    if (行.主 && 在职.has(行.主)) await notify([行.主], { kind: "回收", title: `${me.name} 从回收站恢复了${行.叫}，${换了负责人 ? "现在" : "仍"}由你负责`, link: t === "Customer" ? `/customers/${id}` : `/projects/${id}`, key: 键 });
    // 申请删除的人已经不负责它了：告诉一声，不给链接（可能打不开）
    if (申请 && 申请.byUserId !== 行.主 && 在职.has(申请.byUserId)) await notify([申请.byUserId], { kind: "回收", title: `你申请删除的${行.叫}已从回收站恢复`, link: null, key: 键 });
  } catch (e) {
    console.warn("[通知] 从回收站恢复没告诉到：", e instanceof Error ? e.message : e);
  }
}
