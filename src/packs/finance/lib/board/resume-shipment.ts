/**
 * 停付费恢复（T-1870，02-开发与发版/停付费恢复步骤.md 第三节 1「缺发货单」）：停用期间该建没建的发货单。
 * 建单照 shipment-enter.ts 的 进生产备货建发货单（那个只认「刚走进来」、还发通知，调不了）；这里只建单，不发通知。
 * 改了那边的建单规矩，这里要跟着改。跑它的是 scripts/ent-resume-shipment.ts
 */
import type { Prisma } from "@/generated/prisma";
import { 正在切换视图 } from "@/lib/enterprise/view-as";
import { 包库带原始 } from "@/lib/pack-db";
import { 事务里读, 读项目 } from "@/lib/pack-read";
import { 改项目 } from "@/lib/pack-write/project";
import { 记操作 } from "@/lib/pack-write/notice";
import { 看全部, 系统写 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 节点序号, 是交付, 是往前推 } from "@/lib/project-core/nodes";
import { 企业版字典 } from "@/lib/project-core/stage-dict";
import { 已备货的备货状态 } from "@/lib/project/proj-fields";
import { 导入进订单记号 } from "@/lib/project-core/settle-words";
import { 备货位, 过了备货, 还要备货 } from "@/packs/finance/lib/board/shipment-gate";
import { 有财务记录的自动建单人 as 自动建单人 } from "@/packs/finance/lib/board/has-records";

const prisma = 包库带原始("财务");

/** 能补的底子：现在停在生产备货、没删、没结局、没有没取消的发货单、没标「开通前已发货」 */
const 该补的: Prisma.ProjectWhereInput = {
  deletedAt: null, phase: 备货位.phase, node: 备货位.node, result: null,
  entShipments: { none: { status: { not: "已取消" } } },
  NOT: { entFinance: { is: { preShipped: true } } },
};

export type 补发货单名单 = { 补单: string[]; 停用前就在: string[]; 交财务: string[] };

/** 导入放进来的平时就不建单（project-target 的 不建发货单），恢复时也不补；没写原因的照算 */
const 不是导入的: Prisma.ProjectNodeLogWhereInput = { OR: [{ reason: null }, { reason: { not: 导入进订单记号 } }] };

/** 停用期间走进生产备货的 → 最后一次走进的时刻（认法同 进生产备货建发货单：退回来的不算） */
async function 期间走进的(停用: Date, 恢复: Date, 库?: Pick<Prisma.TransactionClient, "projectNodeLog">, projectId?: string): Promise<Map<string, Date>> {
  const 找 = {
    where: { at: { gte: 停用, lte: 恢复 }, toPhase: 备货位.phase, toNode: 备货位.node, ...不是导入的, ...(projectId ? { projectId } : {}) },
    select: { projectId: true, fromPhase: true, fromNode: true, at: true }, orderBy: { at: "asc" },
  } satisfies Prisma.ProjectNodeLogFindManyArgs;
  const 记录 = 库 ? await 事务里读("财务", "项目", 库).projectNodeLog.findMany(找) : await 读项目("财务").projectNodeLog.findMany(找);
  const 备 = 节点序号(备货位, 企业版字典);
  return new Map(记录.filter((l) => {
    const 从 = { phase: l.fromPhase ?? "", node: l.fromNode ?? "" };
    return 节点序号(从, 企业版字典) < 备 || 是往前推(备货位, 从, 企业版字典);
  }).map((l) => [l.projectId, l.at]));
}

/** 走进之后已经有人建过单的（含后来取消的）：那是人定的，不再补 */
async function 走进后建过单(走进: Map<string, Date>, 库: Pick<typeof prisma, "entShipment"> = prisma): Promise<Set<string>> {
  const 单们 = await 分段查([...走进.keys()], (段) => 库.entShipment.findMany({ where: { projectId: { in: 段 } }, select: { projectId: true, createdAt: true } }));
  return new Set(单们.filter((x) => x.createdAt >= 走进.get(x.projectId)!).map((x) => x.projectId));
}

/** 只读。停用前就在 = 现在停在生产备货、停用期间没走进来过的，不补；交财务 = 停用期间走过生产备货、现在已往后走的（货多半发了，不补空单） */
export async function 查补发货单(停用: Date, 恢复: Date): Promise<补发货单名单> {
  if (await 正在切换视图()) throw new Error("正在切换视图，恢复脚本不跑");
  return 系统写(() => 看全部(async () => {
    const 停着 = (await 读项目("财务").project.findMany({ where: 该补的, select: { id: true }, orderBy: { id: "asc" } })).map((p) => p.id);
    const 走进 = await 期间走进的(停用, 恢复);
    const 建过 = await 走进后建过单(走进);
    const 补单 = 停着.filter((id) => 走进.has(id) && !建过.has(id)), 停用前就在 = 停着.filter((id) => !走进.has(id));
    const 记录 = await 读项目("财务").projectNodeLog.findMany({
      where: { at: { gte: 停用, lte: 恢复 }, toPhase: 备货位.phase, ...不是导入的 },
      select: { projectId: true, fromPhase: true, fromNode: true, toPhase: true, toNode: true },
    });
    // 这一步跨过（或走到）了生产备货
    const 备 = 节点序号(备货位, 企业版字典);
    const 走过 = [...new Set(记录.filter((l) =>
      节点序号({ phase: l.fromPhase ?? "", node: l.fromNode ?? "" }, 企业版字典) <= 备
      && 节点序号({ phase: l.toPhase, node: l.toNode }, 企业版字典) >= 备).map((l) => l.projectId))];
    const 现在 = await 分段查(走过, (段) => 读项目("财务").project.findMany({ where: { id: { in: 段 }, deletedAt: null, phase: 备货位.phase, entShipments: { none: { status: { not: "已取消" } } }, NOT: { entFinance: { is: { preShipped: true } } } },
      select: { id: true, phase: true, node: true, result: true },
    }));
    const 交财务 = 现在.filter((p) => (!p.result || 是交付(p.result)) && 过了备货(p)).map((p) => p.id).sort();
    return { 补单, 停用前就在, 交财务 };
  }));
}

export type 建好的单 = { projectId: string; shipmentId: string; seq: number; status: string; 清了备货状态: boolean };

/**
 * 给一个项目补一张单，单子和操作日志同一个事务（中途出错，已提交的都带日志，再跑只补剩下的）。
 * 事务里重查条件：已经有单、走开了、停用期间没走进来的、走进后建过单的回 null，不写
 */
export async function 补一张发货单(projectId: string, 停用: Date, 恢复: Date, 日志: (单: 建好的单) => Prisma.AuditLogUncheckedCreateInput): Promise<建好的单 | null> {
  if (await 正在切换视图()) throw new Error("正在切换视图，恢复脚本不跑");
  return 系统写(() => 看全部(() => prisma.$transaction(async (tx) => {
    if (!(await 事务里读("财务", "项目", tx).project.count({ where: { AND: [{ id: projectId }, 该补的] } }))) return null;
    const 走进 = await 期间走进的(停用, 恢复, tx, projectId);
    if (!走进.has(projectId) || (await 走进后建过单(走进, tx)).has(projectId)) return null;
    const p = await 事务里读("财务", "项目", tx).project.findUnique({ where: { id: projectId }, select: { stockStatus: true } });
    const 末 = await tx.entShipment.findFirst({ where: { projectId }, orderBy: { seq: "desc" }, select: { seq: true } });
    const 备了 = !(await 还要备货(tx, projectId, null));
    const 清了备货状态 = !备了 && p?.stockStatus === 已备货的备货状态;
    if (清了备货状态) await 改项目("财务", tx, projectId, { stockStatus: null });
    const 单 = await tx.entShipment.create({ data: { projectId, seq: (末?.seq ?? 0) + 1, status: 备了 ? "已备好" : "待备货", createdById: 自动建单人 } });
    const 建好: 建好的单 = { projectId, shipmentId: 单.id, seq: 单.seq, status: 单.status, 清了备货状态 };
    await 记操作("财务", tx, 日志(建好));
    return 建好;
  })));
}
