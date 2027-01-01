"use server";
/**
 * T-1752 离职交接的跨线预看（只读）：单条客户 / 单个项目 /「全部交给」发起前问一次，哪几处要确认业务线。
 * 回的形状同客户转让的 跨线预看；范围和能不能发起与真发起同一套（handover-line-confirm.ts）。
 * 不归这次交接的（不在离职的人名下、公海、项目已有结局、发起核线确认不管的）回空，别的拦法仍由真发起管。
 */
import { 分段查 } from "@/lib/sql-chunk";
import { 项目不在公海 } from "@/lib/project-core/pool-cond";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 权限组织 } from "@/lib/enterprise/org";
import { 客户显名, 显名列 } from "@/lib/enterprise/customer-title";
import { 公海名打码 } from "@/lib/enterprise/phone-mask";
import { 名字打码器 } from "@/lib/enterprise/name-mask";
import { 算跨线, type 跨线位 } from "@/lib/enterprise/cross-line-confirm";
import { 请上级转话 } from "@/lib/enterprise/cross-line-transfer";
import { 能交接, 筛后名下客户ids } from "@/lib/enterprise/offboard-handover";
import { 发起核线确认, 整批预核, 整批范围, 范围of, 未在等的, type 单条对象 } from "@/lib/enterprise/handover-line-confirm";
import { 整理筛选, 筛选了, type 交接筛选 } from "@/lib/enterprise/handover-filter";
import { 停用分拣 } from "@/lib/offboard-db";
import { getBusiness } from "@/lib/business";
import { 平均预看, type 分法 } from "@/lib/enterprise/handover-average-send";
import { 整理线筛选, type 线筛选 } from "@/lib/enterprise/handover-line-filter";

/** 同 lib/enterprise/cross-line-preview.ts 的 预看位（块界线不许从客户块引，这里照写） */
type 预看位 = Omit<跨线位, "对象"> & { 客户名: string; 对象: (跨线位["对象"][number] & { 名: string })[] };
type 结果 = { 位们: 预看位[]; 能发起: boolean; 拒: string | null };

/** 位们配上给人看的名字（按看的人打码）。要在 看全部 里调 */
async function 带名(位们: 跨线位[]): Promise<预看位[]> {
  const 打 = await 名字打码器();
  const 行 = await 分段查(位们.map((x) => x.客户id), (段) => prisma.customer.findMany({ where: { id: { in: 段 } }, select: { ...显名列, pool: { select: { customerId: true } } } }));
  const 名 = new Map(行.map((c) => [c.id, 打.名(公海名打码(客户显名(c), !!c.pool), c.id)]));
  const 项目ids = 位们.flatMap((x) => x.对象.filter((o) => o.种 === "项目").map((o) => o.id));
  const 项目行 = await 分段查(项目ids, (段) => prisma.project.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true, customerId: true } }));
  const 项目名 = new Map(项目行.map((p) => [p.id, 打.名(p.name, p.customerId)]));
  return 位们.map((x) => {
    const 客户名 = 名.get(x.客户id) ?? "";
    return { ...x, 客户名, 对象: x.对象.map((o) => ({ ...o, 名: o.种 === "客户" ? 客户名 : 项目名.get(o.id) ?? "" })) };
  });
}

export async function 交接跨线预看(fromId: string, toId: string, 对象: 单条对象 | { 全部: true; 筛?: 交接筛选 }): Promise<结果> {
  const me = await requireUser();
  if (!(await 能交接(me, typeof fromId === "string" ? fromId : ""))) throw new Error("FORBIDDEN"); // 先认人、先挡没资格的（同 交接平均）
  const 空: 结果 = { 位们: [], 能发起: true, 拒: null };
  const org = await 权限组织();
  if (!org || typeof toId !== "string" || !toId || toId === fromId) return 空;
  const 给 = (对象 ?? {}) as { 客户?: unknown; 项目?: unknown; 全部?: unknown; 筛?: unknown };
  const 单: 单条对象 | null = typeof 给.客户 === "string" && 给.客户 ? { 客户: 给.客户 } : typeof 给.项目 === "string" && 给.项目 ? { 项目: 给.项目 } : null;
  if (!单 && 给.全部 !== true) return 空;

  return 看全部(async () => {
    let 核: Awaited<ReturnType<typeof 整批预核>>;
    let 范围: Awaited<ReturnType<typeof 范围of>>;
    if (!单) {
      const 筛 = 整理筛选(给.筛), 全部 = !筛选了(筛);
      const 客户ids = await 整批客户(fromId, 筛);
      if (!客户ids.length && !全部) return 空; // 整包：没有客户也可能有别人客户上的项目
      const 带项目 = (await getBusiness()).projectMode === true;
      核 = await 整批预核(prisma, org, me.id, fromId, toId, 客户ids, 带项目, 全部);
      if (!核) return 空;
      范围 = await 整批范围(prisma, 客户ids, 带项目, fromId, toId, 全部);
    } else {
    // 和发起时认的「还在 TA 名下」同一个条件
    const 还归 = "项目" in 单
      ? await prisma.project.count({ where: { id: 单.项目, ownerId: fromId, ...项目不在公海, deletedAt: null, result: null } })
      : await prisma.customer.count({ where: { id: 单.客户, salesOwnerId: fromId, pool: { is: null }, deletedAt: null } });
    if (!还归) return 空;
    核 = await 发起核线确认(prisma, org, me.id, fromId, toId, 单, null);
    if (!核) return 空; // 发起核线确认不管（原负责人在市场手里）
    范围 = await 范围of(prisma, 单, fromId, toId);
    }
    const 位们 = await 算跨线(toId, 范围, prisma, org);
    // 「还差几处要选」是要界面去选，不算拒
    const 拒 = 核.拒 === 请上级转话 ? 请上级转话 : 位们.find((x) => x.拒话)?.拒话 ?? null;

    return { 位们: await 带名(位们), 能发起: 拒 === null, 拒 };
  });
}

/** 「全部交给」发起时实际交的客户：没筛 = 停用分拣那批；筛了 = 筛中的、再去掉已在别的待确认交接里的（同 发起平均交给） */
async function 整批客户(fromId: string, 筛: 交接筛选 | null): Promise<string[]> {
  if (!筛选了(筛)) return (await 停用分拣(prisma, fromId, "转交", true)).客户;
  return 未在等的(prisma, fromId, await 筛后名下客户ids(fromId, 筛));
}

/** 平均交给发起前看一眼（只读）：照此刻怎么分、哪几处要确认。发起时把 分法 原样带回 交接平均 */
export async function 交接平均预看(fromId: string, toIds: string[], 排除: string[] = [], 筛选?: 线筛选): Promise<结果 & { 分法: 分法; 单列: string[] }> {
  const me = await requireUser();
  if (!(await 能交接(me, typeof fromId === "string" ? fromId : ""))) throw new Error("FORBIDDEN"); // 先认人、先挡没资格的
  const 们 = [...new Set((Array.isArray(toIds) ? toIds : []).filter((x): x is string => typeof x === "string" && !!x && x !== fromId))];
  if (!们.length) return { 位们: [], 能发起: true, 拒: null, 分法: [], 单列: [] };
  const 去 = Array.isArray(排除) ? 排除.filter((x): x is string => typeof x === "string") : [];
  const r = await 平均预看(me, fromId, 们, 去, 整理线筛选(筛选));
  return { ...r, 位们: await 看全部(() => 带名(r.位们)) };
}
