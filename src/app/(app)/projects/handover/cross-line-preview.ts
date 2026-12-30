"use server";
/**
 * T-1752 离职交接的跨线预看（只读）：单条客户 / 单个项目发起前问一次，哪几处要确认业务线。
 * 回的形状同客户转让的 跨线预看；范围和能不能发起与真发起同一套（handover-line-confirm.ts）。
 * 不归这次交接的（不在离职的人名下、公海、项目已有结局、发起核线确认不管的）回空，别的拦法仍由真发起管。
 */
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 权限组织 } from "@/lib/enterprise/org";
import { 客户显名, 显名列 } from "@/lib/enterprise/customer-title";
import { 公海名打码 } from "@/lib/enterprise/phone-mask";
import { 名字打码器 } from "@/lib/enterprise/name-mask";
import { 算跨线, type 跨线位 } from "@/lib/enterprise/cross-line-confirm";
import { 请上级转话 } from "@/lib/enterprise/cross-line-transfer";
import { 能交接 } from "@/lib/enterprise/offboard-handover";
import { 发起核线确认, 范围of, type 单条对象 } from "@/lib/enterprise/handover-line-confirm";

/** 同 customers/cross-line-preview.ts 的 预看位（块界线不许从客户块引，这里照写） */
type 预看位 = Omit<跨线位, "对象"> & { 客户名: string; 对象: (跨线位["对象"][number] & { 名: string })[] };
type 结果 = { 位们: 预看位[]; 能发起: boolean; 拒: string | null };

export async function 交接跨线预看(fromId: string, toId: string, 对象: 单条对象): Promise<结果> {
  const me = await requireUser();
  if (!(await 能交接(me, typeof fromId === "string" ? fromId : ""))) throw new Error("FORBIDDEN"); // 先认人、先挡没资格的（同 交接前留别线）
  const 空: 结果 = { 位们: [], 能发起: true, 拒: null };
  const org = await 权限组织();
  if (!org || typeof toId !== "string" || !toId || toId === fromId) return 空;
  const 给 = (对象 ?? {}) as { 客户?: unknown; 项目?: unknown };
  const 单: 单条对象 | null = typeof 给.客户 === "string" && 给.客户 ? { 客户: 给.客户 } : typeof 给.项目 === "string" && 给.项目 ? { 项目: 给.项目 } : null;
  if (!单) return 空;

  return 看全部(async () => {
    // 和发起时认的「还在 TA 名下」同一个条件
    const 还归 = "项目" in 单
      ? await prisma.project.count({ where: { id: 单.项目, ownerId: fromId, pooledAt: null, deletedAt: null, result: null } })
      : await prisma.customer.count({ where: { id: 单.客户, salesOwnerId: fromId, pool: { is: null }, deletedAt: null } });
    if (!还归) return 空;
    const 核 = await 发起核线确认(prisma, org, me.id, fromId, toId, 单, null);
    if (!核) return 空; // 发起核线确认不管（原负责人在市场手里）
    const 位们 = await 算跨线(toId, await 范围of(prisma, 单, fromId, toId), prisma, org);
    // 「还差几处要选」是要界面去选，不算拒
    const 拒 = 核.拒 === 请上级转话 ? 请上级转话 : 位们.find((x) => x.拒话)?.拒话 ?? null;

    const 打 = await 名字打码器();
    const 行 = await prisma.customer.findMany({ where: { id: { in: 位们.map((x) => x.客户id) } }, select: { ...显名列, pool: { select: { customerId: true } } } });
    const 名 = new Map(行.map((c) => [c.id, 打.名(公海名打码(客户显名(c), !!c.pool), c.id)]));
    const 项目ids = 位们.flatMap((x) => x.对象.filter((o) => o.种 === "项目").map((o) => o.id));
    const 项目行 = await prisma.project.findMany({ where: { id: { in: 项目ids } }, select: { id: true, name: true, customerId: true } });
    const 项目名 = new Map(项目行.map((p) => [p.id, 打.名(p.name, p.customerId)]));
    return {
      位们: 位们.map((x) => {
        const 客户名 = 名.get(x.客户id) ?? "";
        return { ...x, 客户名, 对象: x.对象.map((o) => ({ ...o, 名: o.种 === "客户" ? 客户名 : 项目名.get(o.id) ?? "" })) };
      }),
      能发起: 拒 === null,
      拒,
    };
  });
}
