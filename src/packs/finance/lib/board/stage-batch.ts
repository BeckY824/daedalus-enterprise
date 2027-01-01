/**
 * 放行列表用（T-1056）：付款情况 要读的几张表一批读好（in 分段），交给它当数据源；判法一个字不动。
 * 只认下面这几种读法，多读一张表、多一个条件就抛错，不会悄悄当成没有。
 */
import { 读项目, 事务里读 } from "@/lib/pack-read";
import { 包库, type 包库型 } from "@/lib/pack-db";
import { 权限组织 } from "@/lib/enterprise/org";
import { 分段查 } from "@/lib/sql-chunk";
import { 是老单 } from "@/packs/finance/lib/board/order-age";
import { 取新老单时刻 } from "@/packs/finance/lib/board/order-age-db";
import { 项目列 } from "@/packs/finance/lib/board/stage-db";

const prisma = 包库("财务");

type 条件 = Record<string, unknown> & { projectId?: string; id?: string };

export async function 预读款项(projectIds: readonly string[]) {
  const ids = [...new Set(projectIds)];
  const 按项目 = <T extends { projectId: string }>(行们: T[]) => {
    const m = new Map<string, T[]>();
    for (const r of 行们) m.set(r.projectId, [...(m.get(r.projectId) ?? []), r]);
    return (w: 条件, 认: Record<string, unknown> = {}) => {
      const { projectId, ...别的 } = w;
      if (typeof projectId !== "string" || !ids.includes(projectId) || JSON.stringify(别的) !== JSON.stringify(认)) throw new Error("预读款项：没读过这种条件");
      return m.get(projectId) ?? [];
    };
  };
  const [项目们, 财务, 合同, 段, 手改, 到账, 退款, 汇率, 变更, 时刻] = await Promise.all([
    分段查(ids, (s) => 读项目("财务").project.findMany({ where: { id: { in: s } }, select: { ...项目列, settleAmount: true, settleCurrency: true, settleStatus: true } })),
    分段查(ids, (s) => prisma.entProjectFinance.findMany({ where: { projectId: { in: s } } })),
    分段查(ids, (s) => 事务里读("财务", "金额", prisma).entProjectContract.findMany({ where: { projectId: { in: s } } })),
    分段查(ids, (s) => prisma.entPaymentStage.findMany({ where: { projectId: { in: s }, voidedAt: null }, orderBy: [{ sort: "asc" }, { id: "asc" }] })),
    分段查(ids, (s) => prisma.entPaymentAlloc.findMany({ where: { projectId: { in: s }, manual: true } })),
    分段查(ids, (s) => prisma.entProjectPayment.findMany({ where: { projectId: { in: s } }, orderBy: [{ paidAt: "asc" }, { createdAt: "asc" }, { id: "asc" }] })),
    分段查(ids, (s) => prisma.entRefund.findMany({ where: { projectId: { in: s } } })),
    分段查(ids, (s) => prisma.entProjectFx.findMany({ where: { projectId: { in: s } }, select: { projectId: true, currency: true, rate: true } })),
    分段查(ids, (s) => prisma.entContractChange.findMany({ where: { projectId: { in: s }, status: "已生效" }, select: { projectId: true, oldAmount: true, oldCurrency: true, newAmount: true, newCurrency: true } })),
    取新老单时刻(ids),
  ]);
  const 项目 = new Map(项目们.map((p) => [p.id, p]));
  const [财, 同, 阶, 手, 到, 退, 汇, 变] = [按项目(财务), 按项目(合同), 按项目(段), 按项目(手改), 按项目(到账), 按项目(退款), 按项目(汇率), 按项目(变更)];
  type 参 = { where: 条件 };
  const db = {
    project: { findUnique: async ({ where }: 参) => 项目.get(where.id!) ?? null },
    entProjectFinance: { findUnique: async ({ where }: 参) => 财(where)[0] ?? null },
    entProjectContract: { findMany: async ({ where }: 参) => 同(where) },
    entPaymentStage: {
      findMany: async ({ where }: 参) => 阶(where, { voidedAt: null }),
      count: async ({ where }: 参) => {
        const { part, ...w } = where;
        return 阶(w, { voidedAt: null }).filter((x) => x.part === part).length;
      },
    },
    entPaymentAlloc: { findMany: async ({ where }: 参) => 手(where, { manual: true }) },
    entProjectPayment: { findMany: async ({ where }: 参) => 到(where) },
    entRefund: { findMany: async ({ where }: 参) => 退(where) },
    entProjectFx: { findMany: async ({ where }: 参) => 汇(where) },
    entContractChange: { findMany: async ({ where }: 参) => 变(where, { status: "已生效" }) },
  } as unknown as 包库型<"财务">;
  return { db, org: await 权限组织(), 老单: (id: string) => 是老单(时刻.get(id)!), 平台单: (id: string) => !!财({ projectId: id })[0]?.platformOrder };
}
