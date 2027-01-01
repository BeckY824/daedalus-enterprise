/**
 * 从回收站恢复后告诉在职的现负责人和当初申请删除的人（T-1548）：他们收过「删除了你负责的…」「删除申请已同意」，不说一声不知道它又回来了。
 * 随客户一起回来的项目，负责人不是客户负责人的也告诉一声（T-1663，删的时候他们也收过，见 customer-deleted-notice）。
 * 进了客户公海 / 待分配、负责人已停用的，负责人那条不发（那几条路各有通知），申请删除的人照告诉。从不抛
 */
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 项目不在公海 } from "@/lib/project-core/pool-cond";
import { notify } from "./notify";
import { 通知里的客户名, 通知里的项目名 } from "@/lib/biz-core/notice-mask";

const 客列 = { id: true, name: true, shortName: true, customerNo: true } as const;

export async function 恢复回来通知(me: { id: string; name: string }, t: "Customer" | "Project", id: string, 换了负责人 = false, 回来的项目: readonly string[] = [], 现在: Date = new Date()): Promise<void> {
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
    const 项目们 = await 看全部(() => 分段查([...回来的项目], (段) => prisma.project.findMany({ where: { id: { in: 段 }, ...项目不在公海, awaitAssignAt: null }, select: { id: true, name: true, ownerId: true, customer: { select: 客列 } } })));
    const 项目主 = new Set((await 分段查([...new Set(项目们.map((p) => p.ownerId))], (段) => prisma.user.findMany({ where: { id: { in: 段 }, active: true }, select: { id: true } }))).map((u) => u.id));
    const 按人 = new Map<string, typeof 项目们>();
    for (const p of 项目们) if (p.ownerId !== me.id && p.ownerId !== 行.主 && 项目主.has(p.ownerId)) 按人.set(p.ownerId, [...(按人.get(p.ownerId) ?? []), p]);
    for (const [人, 们] of 按人) {
      await notify([人], { kind: "回收", title: `${me.name} 从回收站恢复了${行.叫}，你负责的项目「${通知里的项目名(们[0].name, 们[0].customer)}」${们.length > 1 ? `等 ${们.length} 个` : ""}也回来了`, link: `/projects/${们[0].id}`, key: 键 });
    }
  } catch (e) {
    console.warn("[通知] 从回收站恢复没告诉到：", e instanceof Error ? e.message : e);
  }
}
