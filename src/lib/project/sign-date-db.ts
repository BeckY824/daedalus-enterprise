/**
 * 项目「签约日期」的写入口（188）：谁能填 = 能改项目合同金额的人（能管项目 + 字段权限里「商机金额」是「改」）。
 * 只企业版；不能填未来；填 / 改 / 清都写操作日志。纯规则在 sign-date.ts。
 */
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/audit";
import { 企业版 } from "@/lib/enterprise/switch";
import { 权限组织 } from "@/lib/enterprise/org";
import { 挡字段 } from "@/lib/enterprise/field-perm";
import { 能管项目 } from "./db";
import type { Prisma } from "@/generated/prisma";
import { 读统计起算日 } from "@/lib/enterprise/stats-start";
import { 起算时刻 } from "@/lib/enterprise/stats-start-pure";
import { 认签约日期, 签约日显示, 老订单落段, 老订单当留痕 } from "./sign-date";
export { 订单落段, 按签约日落 } from "./sign-date"; // 取数口径只认这一个入口

type 谁 = { id: string; name: string; role: string };
type 结果 = { ok: true; 变了: boolean; customerId: string } | { ok: false; error: string };

export async function 存签约日期(me: 谁, projectId: string, 输入: unknown, 现在: Date = new Date()): Promise<结果> {
  if (!企业版()) return { ok: false, error: "这个版本没有签约日期" };
  const 认 = 认签约日期(输入, 现在);
  if (!认.ok) return { ok: false, error: 认.error };
  const p = await prisma.project.findUnique({ where: { id: String(projectId ?? "") }, select: { id: true, name: true, ownerId: true, pooledAt: true, customerId: true, signDate: true } });
  if (!p) return { ok: false, error: "这个项目已经不在了，刷新看看" };
  if (!能管项目(me, p, await 权限组织())) return { ok: false, error: p.pooledAt ? "这个项目在公海里，先领取再改" : "只有项目负责人能改" };
  const 挡 = await 挡字段(me.id, ["商机金额"]); // 和合同金额同一级
  if (挡) return { ok: false, error: 挡 };
  if ((认.值?.getTime() ?? null) === (p.signDate?.getTime() ?? null)) return { ok: true, 变了: false, customerId: p.customerId };
  await prisma.project.update({ where: { id: p.id }, data: { signDate: 认.值 } });
  const 前 = 签约日显示(p.signDate), 后 = 签约日显示(认.值);
  await recordAudit({
    user: me, action: "update", entity: "Project", entityId: p.id,
    summary: `项目「${p.name}」签约日期：${前 ?? "没填"} → ${后 ?? "清空"}`,
  });
  return { ok: true, 变了: true, customerId: p.customerId };
}

/** 193：「商机→订单」留痕之外，把老订单（没有这条留痕、填了签约日期）也按签约日期并进来，按时间排好；其余条件（谁、批次、起算）由调用方给 */
export async function 并入老订单<T extends { at: Date }>(留痕们: T[], from: Date, to: Date, 其余: Prisma.ProjectWhereInput): Promise<T[]> {
  const 老 = await prisma.project.findMany({ where: { AND: [老订单落段(await 订单起算段(from, to)), 其余] }, select: { id: true, ownerId: true, result: true, signDate: true } });
  const 补 = 老.map((p) => { const l = 老订单当留痕(p); return { projectId: l.projectId, fromPhase: l.fromPhase, at: l.at, project: { ownerId: p.ownerId, result: p.result, signDate: p.signDate } }; });
  return [...留痕们, ...(补 as unknown as T[])].sort((a, b) => a.at.getTime() - b.at.getTime());
}

/** 193：订单落段用的那一段：填了签约日期的，签约日期在起算日之前的不进（没填的照旧按留痕时刻，不受起算日这条影响） */
export async function 订单起算段(from: Date, to: Date): Promise<Prisma.DateTimeFilter> {
  const 起算日 = 起算时刻(await 读统计起算日());
  return 起算日 && 起算日 > from ? { gte: 起算日, lte: to } : { gte: from, lte: to };
}
