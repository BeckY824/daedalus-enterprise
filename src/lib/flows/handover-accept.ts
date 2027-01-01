/**
 * 单独转项目的单（T-1777），接手人确认：单里的项目一起换负责人，有一个不行就一个都不换，单子留在等确认。
 * 换负责人只走 lib/project/db.ts 的 备改项目，这里不另写一份。停用、只能销售、跨线、冷却几道闸由 handover-accept.ts 接手() 先过。
 * 不带 "use server"：带着调用人参数，不能让浏览器直接调
 */
import type { Prisma } from "@/generated/prisma";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/audit";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 查完再写 } from "@/lib/check-then-write";
import { 备改项目 } from "@/lib/flows/edit-project";
import { 整批或不做, 整批超上限 } from "@/lib/project-core/db";
import { 记这个项目的自动推进 } from "@/lib/project/auto-advance";
import { 线已变, type 线确认 } from "@/lib/biz-core/cross-line-confirm";
import { 了结, 读ids } from "@/lib/biz-core/handover-db";
import { 交接通知 } from "@/lib/enterprise/notice-sources";

type 单 = { id: string; fromUserId: string; toUserId: string; projectIds: string; createdAt: Date };
type 库 = Pick<Prisma.TransactionClient, "project">;

const 尾 = "交接还在等确认，请发起人撤回后重新发起";
const 拒 = (因: string) => `你现在接不了这笔交接（${因}）；${尾}`;

/** 单里的项目此刻还转不转得了：换了人、进了公海、删了、发起之后才结束的都不转。能转 = null */
export async function 项目单变了(db: 库, h: 单): Promise<string | null> {
  const ids = 读ids(h.projectIds);
  const 现 = await 看全部(() => 分段查(ids, (段) => db.project.findMany({ where: { id: { in: 段 }, deletedAt: null }, select: { ownerId: true, pooledAt: true, result: true, closedAt: true } })));
  if (现.length !== ids.length) return 拒("有项目已经删了");
  if (现.some((p) => p.pooledAt || p.ownerId !== h.fromUserId)) return 拒("有项目刚被别人动过，换了负责人或放进了公海");
  if (现.some((p) => p.result && p.closedAt && p.closedAt > h.createdAt)) return 拒("有项目在等确认期间已经结束");
  return null;
}

const 读确认 = (文: string | null): 线确认[] => {
  try { const v: unknown = JSON.parse(文 ?? "[]"); return Array.isArray(v) ? v as 线确认[] : []; } catch { return []; }
};

/** 回 null = 单子已被别人处理。过审：审核人就是接手人时，审核和接手在同一个事务里 */
export async function 确认项目单(
  me: { id: string; name: string; role: string }, h: 单, 定的线: string | null, 退回提醒: (项目: string[]) => Promise<unknown>, 过审?: (tx: Prisma.TransactionClient) => Promise<boolean>, 附言?: string,
): Promise<{ ok: true; 项目: string[] } | { ok: false; error: string } | null> {
  const 发起人 = await prisma.user.findUnique({ where: { id: h.fromUserId }, select: { id: true, name: true, role: true, active: true } });
  if (!发起人?.active) return { ok: false, error: "发起人已停用，这笔移交不能再确认；请管理员用离职交接转" };
  const ids = 读ids(h.projectIds), 线们 = 读确认(定的线);
  // 每个项目先在事务外备好（事务占着库的唯一连接，里面不能读设置），再放进同一个事务逐个写
  const 备们: Extract<Awaited<ReturnType<typeof 备改项目>>, { ok: true }>[] = [];
  for (const id of ids) {
    const 本条 = 线们.filter((x) => x.种 === "项目" && x.id === id);
    const 备 = await 看全部(() => 备改项目(发起人, id, { ownerId: me.id, ...(本条.length ? { 确认: 本条 } : {}) }, { 确认移交: true }));
    if (!备.ok) return { ok: false, error: 拒(备.error ?? "没转成") };
    备们.push(备);
  }
  const 整批 = await 整批或不做(() => 看全部(() => 查完再写(async (tx) => {
    const 变 = await 项目单变了(tx, h);
    if (变) throw new 整批超上限(变);
    if (过审 && !(await 过审(tx))) return null;
    if (!(await 了结(tx, h.id, "已确认", me))) return null;
    const 出: Awaited<ReturnType<(typeof 备们)[number]["写"]>>[] = [];
    for (const 备 of 备们) {
      const r = await 备.写(tx).catch((e: unknown) => { throw e instanceof 线已变 ? new 整批超上限(拒("项目的业务线变过了")) : e; });
      if (!r.ok) throw new 整批超上限(拒(("error" in r && r.error) || "没转成"));
      出.push(r);
    }
    return 出;
  }, { timeout: 30_000 })));
  if (!整批.ok) return { ok: false, error: 整批.超 };
  if (!整批.值) return null;
  // 事务已提交：下面出错只记日志，不能让接手人看到「没办成」
  const 稳 = async (名: string, 做: () => Promise<unknown>) => { try { await 做(); } catch (e) { console.error(`[确认项目移交] ${名}失败（项目已转成，只记日志）`, e); } };
  for (const [i, r] of 整批.值.entries()) {
    await 稳("收尾", () => 看全部(() => 备们[i].收尾(r)));
    if (r.ok && "自动推到" in r) await 稳("自动推进留痕", () => 记这个项目的自动推进(me, ids[i], r.自动推到));
  }
  await 稳("写审计", () => recordAudit({
    user: me, action: "assign", entity: "Project", targets: { ids },
    summary: `确认接手「${发起人.name}」转来的 ${ids.length} 个项目，负责人改为「${me.name}」`,
    detail: { ...(附言 ? { 附言 } : {}), 交接: h.id, 项目: ids, ownerId: me.id, 原负责人: h.fromUserId, 确认人: me.id, ...(线们.length ? { 改线: 线们.map((x) => ({ 种: x.种, id: x.id, 原线: x.原线, 新线: x.新线 })) } : {}) },
  }));
  await 稳("交接通知", () => 交接通知(me, h.id, "已确认", undefined, undefined, undefined, undefined, undefined, 附言));
  await 稳("退回开票提醒", () => 退回提醒(ids));
  await 稳("刷新", async () => {
    const 客 = await 看全部(() => 分段查(ids, (段) => prisma.project.findMany({ where: { id: { in: 段 } }, select: { customerId: true } })));
    for (const id of ids) revalidatePath(`/projects/${id}`);
    for (const c of new Set(客.map((x) => x.customerId))) revalidatePath(`/customers/${c}`);
  });
  return { ok: true, 项目: ids };
}
