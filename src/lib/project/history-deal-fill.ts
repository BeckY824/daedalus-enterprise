/**
 * 历史成交・无合同的单被补填合同金额（E-699 第四节 3，客户原话「那单回到合计里，同时要留痕：谁填的、什么时候填的，周报里单列给我；不能填了就悄悄进合计」）。
 *
 * 留痕：项目详情 / 必填补全等入口走 编辑项目（projects/actions.ts），改之前还是「无合同」（是历史成交无合同）、这次填了合同金额，
 * 就在原来那条「编辑项目：改了合同金额」之外再记一条 AuditLog（entity Project、detail.类 = 补填留痕类，带金额、币种；谁 = userName，什么时候 = at）。
 * 周报：读历史成交补填 按「现在 source 是历史成交无合同、合同金额有值」列全部，填的人 / 时间取留痕那条；
 * 没有留痕的（经导入同步等别的入口填的）照列、标「未留痕」，不会漏（带起时也照列，只有留痕的才按时刻过滤）。同样的 SQL 在 scripts/ent-history-deal-fill-report.cjs（服务器上没有 tsx，用 node:sqlite 直读）。
 */
import type { PrismaClient } from "@/generated/prisma";
import { 分段查 } from "@/lib/enterprise/tri-state-db";
import { 历史成交无合同来源 } from "./system-created";

export const 补填留痕类 = "历史成交补填合同金额";

type 库 = Pick<PrismaClient, "project" | "auditLog">;
export type 补填行 = { 项目id: string; 合同金额: number; 合同币种: string | null; 填写人: string | null; 填写时间: Date | null; 留痕: boolean };

/** 起（含）之后补填的；不给 = 全部。没留痕的行（没法知道时间）不论给不给起都列，留痕的才按时刻过滤 */
export async function 读历史成交补填(db: 库, 起?: Date): Promise<补填行[]> {
  const 项目们 = await db.project.findMany({
    where: { source: 历史成交无合同来源, contractAmount: { not: null }, deletedAt: null },
    select: { id: true, contractAmount: true, contractCurrency: true },
    orderBy: { id: "asc" },
  });
  if (!项目们.length) return [];
  // 守门只认「分段查 ( ids, (段) => ... in: 段」同一行，所以这句写成一行
  const 痕们 = (await 分段查(项目们.map((p) => p.id), (段) => db.auditLog.findMany({ where: { entity: "Project", entityId: { in: 段 }, detail: { contains: `"类":"${补填留痕类}"` } }, select: { id: true, entityId: true, userName: true, at: true } })))
    .sort((a, b) => a.at.getTime() - b.at.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  // 一单补填过又清掉再补填：取最后一条
  const 最后 = new Map(痕们.map((l) => [l.entityId!, l]));
  const 行们 = 项目们.map((p): 补填行 => {
    const l = 最后.get(p.id);
    return { 项目id: p.id, 合同金额: p.contractAmount!, 合同币种: p.contractCurrency, 填写人: l?.userName ?? null, 填写时间: l?.at ?? null, 留痕: !!l };
  });
  return 起 ? 行们.filter((r) => !r.填写时间 || r.填写时间 >= 起) : 行们;
}
