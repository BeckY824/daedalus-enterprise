/**
 * 项目「签约日期」的写入口（188）：谁能填 = 能改项目合同金额的人（能管项目 + 字段权限里「商机金额」是「改」）。
 * 只企业版；不能填未来；填 / 改 / 清都写操作日志（订单阶段只许改、不许清空）。纯规则在 sign-date.ts。
 */
import { 签约日期开着 } from "@/lib/project-core/sign-date-on";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/audit";
import { 权限组织 } from "@/lib/biz-core/org";
import { 只看换话 } from "@/lib/biz-core/permissions";
import { 挡字段 } from "@/lib/biz-core/field-perm";
import { 能管项目 } from "@/lib/biz-core/project-can";
import type { Prisma } from "@/generated/prisma";
import { 老订单当留痕, 订单清空话 } from "./sign-date";
import { 认签约日期, 签约日显示, 老订单落段 } from "@/lib/project-core/sign-date";
import { 项目口 } from "@/packs/project-steps";
export { 按签约日落 } from "./sign-date";
export { 订单落段 } from "@/lib/project-core/sign-date"; // 取数口径只认这一个入口

type 谁 = { id: string; name: string; role: string };
type 结果 = { ok: true; 变了: boolean; customerId: string } | { ok: false; error: string };

export async function 存签约日期(me: 谁, projectId: string, 输入: unknown, 现在: Date = new Date()): Promise<结果> {
  if (!签约日期开着()) return { ok: false, error: "这个版本没有签约日期" };
  const 认 = 认签约日期(输入, 现在);
  if (!认.ok) return { ok: false, error: 认.error };
  const p = await prisma.project.findUnique({ where: { id: String(projectId ?? "") }, select: { id: true, name: true, ownerId: true, pooledAt: true, customerId: true, signDate: true, phase: true } });
  if (!p) return { ok: false, error: "这个项目已经不在了，刷新看看" };
  if (!能管项目(me, p, await 权限组织())) return { ok: false, error: p.pooledAt ? "这个项目在公海里，先领取再改" : 只看换话(await 权限组织(), me.id, "只有项目负责人能改") };
  if (认.值 === null && p.phase === "订单") return { ok: false, error: 订单清空话 }; // 232：订单阶段只许改、不许清空
  const 挡 = await 挡字段(me.id, ["商机金额"]); // 和合同金额同一级
  if (挡) return { ok: false, error: 挡 };
  if ((认.值?.getTime() ?? null) === (p.signDate?.getTime() ?? null)) return { ok: true, 变了: false, customerId: p.customerId };
  await prisma.project.update({ where: { id: p.id }, data: { signDate: 认.值 } });
  await 项目口.记签约事件(me, p.id); // 付款阶段里「签约后几天」的段算应收日（T-1056，关着不查）
  const 前 = 签约日显示(p.signDate), 后 = 签约日显示(认.值);
  await recordAudit({
    user: me, action: "update", entity: "Project", entityId: p.id,
    summary: `项目「${p.name}」签约日期：${前 ?? "没填"} → ${后 ?? "清空"}`,
  });
  return { ok: true, 变了: true, customerId: p.customerId };
}

/** 193：「商机→订单」留痕之外，把老订单（没有这条留痕、填了签约日期）也按签约日期并进来，按时间排好；其余条件（谁、批次、起算）由调用方给 */
export async function 并入老订单<T extends { at: Date }>(留痕们: T[], from: Date, to: Date, 其余: Prisma.ProjectWhereInput, 库: typeof prisma = prisma): Promise<T[]> {
  const 老 = await 库.project.findMany({ where: { AND: [老订单落段({ gte: from, lte: to }), 其余] }, select: { id: true, ownerId: true, signOwnerId: true, result: true, signDate: true } });
  const 补 = 老.map((p) => { const l = 老订单当留痕(p); return { projectId: l.projectId, fromPhase: l.fromPhase, at: l.at, project: { ownerId: p.ownerId, signOwnerId: p.signOwnerId, result: p.result, signDate: p.signDate } }; });
  return [...留痕们, ...(补 as unknown as T[])].sort((a, b) => a.at.getTime() - b.at.getTime());
}
