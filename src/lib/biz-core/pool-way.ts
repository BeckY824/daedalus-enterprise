/**
 * 公海捞取记法的项目那一半 + 历史（1215A-07；Even E-1275 回第 1 题 A、E-1284 第 3 题 + E-1291 选 A、E-1292 第 3 题答复）：
 * - 客户从客户公海被领走 / 分走：客户分配方式记「公海捞取」（customer-assign-way.ts 写公海捞取）；跟着一起带走的线索公海项目，
 *   项目自己的分配方式（Project.assignMode）也记「公海捞取」，客户和项目不再对不上。没带走的项目（留在公海）不动；
 * - 盖掉的原值不抹掉：每一格各记一条历史（操作记录 AuditLog，对象 = 这位客户 / 这个项目，明细 原 → 新、谁、来源），
 *   客户详情「历史变更」、项目的操作记录里看得到。和改值同一笔事务写，所以两人同时领只有抢到的那一笔写，历史只一条；
 *   值本来就是「公海捞取」的不写、不记；
 * - 撤销领取 / 分配：项目分配方式照记下的原值还回（只在这一格还是「公海捞取」时；只认撤销时限内、和这次领取同一笔写的那条历史），同样记一条历史；
 * - 分配方式字典（assign）里「公海捞取」被改名：写字典里现在的叫法，历史里写当时的叫法；被停用：客户、项目都不写、也不记历史（同写公海捞取）。
 * 历史旧数据（已经被盖过的）不动，另走写库。
 */
import type { Prisma } from "@/generated/prisma";
import { 分片 } from "@/lib/sql-chunk";
import { 撤销时限毫秒 } from "@/lib/biz-core/owner-log-db";
import { 客户分配叫法, 客户分配序号 } from "@/lib/biz-core/dict";
import { 归一分配落库 } from "@/lib/biz-core/assign-five-db";
import { 有规矩 } from "@/lib/house-rules";

const 空写成 = (v: string | null | undefined) => (v == null || String(v).trim() === "" ? "（空）" : String(v));
export type 事由 = "领取" | "分配" | "撤销领取" | "撤销分配";
export const 公海捞取历史动作 = "pool-way";
/** 历史里这一条的说法：分配方式：指定分配 → 公海捞取（从公海领走）；客户详情「历史变更」、项目历史、设置里的操作日志都读这一句（summary 就存它） */
const 事由说法: Record<事由, string> = { 领取: "从公海领走", 分配: "从公海分走", 撤销领取: "撤销领取，还原原值", 撤销分配: "撤销分配，还原原值" };
export const 分配方式历史句 = (原: string | null | undefined, 新: string | null | undefined, 事由: 事由) =>
  `分配方式：${空写成(原)} → ${空写成(新)}（${事由说法[事由]}）`;

type 历史库 = Pick<Prisma.TransactionClient, "auditLog" | "user">;

/** 这位客户 / 这个项目最近一条「公海捞取」历史里存的新叫法（撤销时限内、还不是撤销那条）；撤销客户那一格时按它认，字典改名 / 停用不影响 */
export async function 历史里的公海捞取叫法(db: Pick<Prisma.TransactionClient, "auditLog">, entity: "Customer" | "Project", id: string): Promise<string | null> {
  const 史 = await db.auditLog.findFirst({ where: { entity, entityId: id, action: 公海捞取历史动作 }, orderBy: [{ at: "desc" }, { id: "desc" }], select: { at: true, detail: true } });
  if (!史 || 史.at.getTime() < Date.now() - 撤销时限毫秒) return null;
  try {
    const d = JSON.parse(史.detail ?? "{}") as { 新?: unknown; 事由?: unknown };
    return d.事由 !== "撤销领取" && d.事由 !== "撤销分配" && typeof d.新 === "string" && d.新 ? d.新 : null;
  } catch { return null; }
}


/** 一格分配方式变了，记一条历史（和改值同一笔事务）。操作人 id 查不到名字就记 id */
export async function 记分配方式历史(
  db: 历史库, 人: { id: string; 名?: string }, 对象: { entity: "Customer" | "Project"; id: string }, 原: string | null, 新: string | null, 事由: 事由,
  /** 客户出公海时公海那一行的 at：那一行马上要删，记在明细里，撤销重建时按它还（出公海前的入池时刻，T-0875） */
  进公海?: Date,
): Promise<void> {
  const 名 = 人.名 ?? (await db.user.findUnique({ where: { id: 人.id }, select: { name: true } }))?.name ?? (人.id === "system" ? "系统" : 人.id); // 系统自动分出的（id=system）显示「系统」，不露英文
  await db.auditLog.create({
    data: {
      userId: 人.id, userName: 名, action: 公海捞取历史动作, entity: 对象.entity, entityId: 对象.id,
      summary: 分配方式历史句(原, 新, 事由),
      detail: JSON.stringify({ 字段: "分配方式", 原, 新, 事由, ...(进公海 ? { 进公海: 进公海.toISOString() } : {}) }),
    },
  });
}

/**
 * 这次领取 / 分配写的那条客户历史里记下的入池时刻；要在撤销写自己那条历史之前读。
 * 最近一条不是这次的（这次没改分配方式就没写）、是撤销那条、老历史没记的，回 null
 */
export async function 出公海前的入池时刻(db: Pick<Prisma.TransactionClient, "auditLog">, customerId: string, 领取时刻: Date): Promise<Date | null> {
  const 史 = await db.auditLog.findFirst({ where: { entity: "Customer", entityId: customerId, action: 公海捞取历史动作 }, orderBy: [{ at: "desc" }, { id: "desc" }], select: { at: true, detail: true } });
  if (!史 || 史.at.getTime() < 领取时刻.getTime() - 60_000) return null;
  try {
    const d = JSON.parse(史.detail ?? "{}") as { 事由?: unknown; 进公海?: unknown };
    if ((d.事由 !== "领取" && d.事由 !== "分配") || typeof d.进公海 !== "string") return null;
    const at = new Date(d.进公海);
    return Number.isNaN(at.getTime()) ? null : at;
  } catch { return null; }
}

/** 随客户带走的公海项目：分配方式写「公海捞取」，原值记历史。回实际改了的项目 id；不是企业版 / 字典停用 / 本来就是它的不写 */
export async function 写项目公海捞取(
  db: Pick<Prisma.TransactionClient, "project" | "auditLog" | "user" | "entDictItem">, 项目ids: string[], 操作人: string, 事由: 事由,
  原值?: Record<string, string | null>, // 调用方已在这笔里改过分配方式（「暂不分配」分出去）的，历史里记它原来的值
): Promise<string[]> {
  if (!有规矩("公海") || !项目ids.length) return [];
  const 叫法 = await 客户分配叫法(客户分配序号.公海捞取, db);
  if (!叫法) return [];
  const 名 = (await db.user.findUnique({ where: { id: 操作人 }, select: { name: true } }))?.name ?? 操作人;
  const 改: string[] = [];
  for (const 段 of 分片(项目ids, 400)) {
    const 们 = await db.project.findMany({ where: { id: { in: 段 } }, select: { id: true, assignMode: true } });
    for (const p of 们) {
      if ((原值 && p.id in 原值 ? 原值[p.id] : p.assignMode) === 叫法) continue;
      const r = await db.project.updateMany({ where: { id: p.id, assignMode: p.assignMode }, data: { assignMode: 叫法 } });
      if (!r.count) continue;
      await 记分配方式历史(db, { id: 操作人, 名 }, { entity: "Project", id: p.id }, 原值 && p.id in 原值 ? 原值[p.id] : p.assignMode, 叫法, 事由);
      改.push(p.id);
    }
  }
  return 改;
}

/**
 * 撤回项目公海时把分配方式还回去：读这个项目最近一条「公海捞取」历史，得是撤销时限内、不早于这次领取那一行 pool-claim 一分钟
 * （这次领取没改它——本来就是公海捞取——就没有这条历史，不会误拿更早的一次还）；这一格现在还是「公海捞取」才还
 */
export async function 还项目公海捞取(
  db: Pick<Prisma.TransactionClient, "project" | "auditLog" | "user" | "entDictItem">, 项目id: string, 领取时刻: Date, 操作人: string, 事由: 事由,
): Promise<boolean> {
  if (!有规矩("公海")) return false;
  const 史 = await db.auditLog.findFirst({
    where: { entity: "Project", entityId: 项目id, action: 公海捞取历史动作 },
    orderBy: [{ at: "desc" }, { id: "desc" }], select: { at: true, detail: true },
  });
  if (!史 || 史.at.getTime() < Date.now() - 撤销时限毫秒 || 史.at.getTime() < 领取时刻.getTime() - 60_000) return false;
  let d: { 原?: unknown; 新?: unknown; 事由?: unknown };
  try { d = JSON.parse(史.detail ?? "{}"); } catch { return false; }
  // 最近一条已经是撤销（原样还过了）不再还；原值只收空或字符串
  if (d.事由 === "撤销领取" || d.事由 === "撤销分配" || (d.原 !== null && typeof d.原 !== "string")) return false;
  // 领取后字典「公海捞取」改了名 / 停用：按历史里存的当时写进去的叫法认，不看字典现在叫什么
  const 叫法 = d.新;
  if (typeof 叫法 !== "string" || !叫法) return false;
  const 归 = await 归一分配落库(d.原 as string | null, db); // T-0710：写回前归一成五值，归不进的不还、留现值
  if (!归.ok) return false;
  const r = await db.project.updateMany({ where: { id: 项目id, assignMode: 叫法 }, data: { assignMode: 归.值 } });
  if (!r.count) return false;
  await 记分配方式历史(db, { id: 操作人 }, { entity: "Project", id: 项目id }, 叫法, 归.值, 事由);
  return true;
}

/**
 * 单个项目的分配方式改成 新（值变了才写），同一笔事务里记一条历史；查重领取按自己的口径覆盖时用。
 * 这个项目刚被随客户写成「公海捞取」（同一次领取记的那条，一分钟内）时，把那一条改成「原值 → 新」合成一条，
 * 不留「改成公海捞取又改成自动分配」两条互相矛盾的；合成后原值 = 新就删掉那条
 */
export async function 改项目分配方式(
  db: Pick<Prisma.TransactionClient, "project" | "auditLog" | "user">, 操作人: string, 项目id: string, 新: string, 事由: 事由,
): Promise<void> {
  const 原 = (await db.project.findUnique({ where: { id: 项目id }, select: { assignMode: true } }))?.assignMode ?? null;
  await db.project.update({ where: { id: 项目id }, data: { assignMode: 新 } });
  if (原 === 新) return;
  const 前 = await db.auditLog.findFirst({
    where: { entity: "Project", entityId: 项目id, action: 公海捞取历史动作, userId: 操作人 }, orderBy: [{ at: "desc" }, { id: "desc" }], select: { id: true, at: true, detail: true },
  });
  let d: { 原?: unknown; 新?: unknown; 事由?: unknown } | null = null;
  try { d = 前 ? JSON.parse(前.detail ?? "{}") : null; } catch { d = null; }
  if (前 && d && d.新 === 原 && (d.事由 === "领取" || d.事由 === "分配") && Date.now() - 前.at.getTime() < 60_000 && (d.原 === null || typeof d.原 === "string")) {
    const 最早 = d.原 as string | null;
    if ((最早 ?? "") === 新) { await db.auditLog.delete({ where: { id: 前.id } }); return; }
    await db.auditLog.update({
      where: { id: 前.id },
      data: { summary: 分配方式历史句(最早, 新, d.事由 as 事由), detail: JSON.stringify({ 字段: "分配方式", 原: 最早, 新, 事由: d.事由 }) },
    });
    return;
  }
  await 记分配方式历史(db, { id: 操作人 }, { entity: "Project", id: 项目id }, 原, 新, 事由);
}
