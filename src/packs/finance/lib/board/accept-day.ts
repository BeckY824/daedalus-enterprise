/**
 * 验收日期单独一格（T-1157）。存的是「某一天」（那天北京 00:00）；人没改过就留空。
 * 取值只有 验收时刻 一个函数：填了的日期 → 勾验收通过的时刻和最早一份验收报告上传时刻里更早的那个（只有一个就取那个）。
 *
 * 验收起算的段，应收日怎么变（总控定；时刻一律按北京日比，不比毫秒）。
 * 手填应收日的段：下面哪种动作都不动。全额到账的段：只有人改验收日期才挪（还没记过的照记）。
 *
 * | 动作                               | 部分到账                                     | 没到账                                   |
 * | 勾验收通过 / 传验收报告            | 段上那天对不上现在的凭据就挪，对得上不动     | 没记过的记上                             |
 * | 取消勾，还有报告                   | 对不上就挪到报告那天                         | 按这次勾记的，挪到报告那天               |
 * | 取消勾，没报告                     | 不动（剩下的还要催；再勾 / 传报告时挪）      | 清                                       |
 * | 删 / 改走报告，还有别的凭据        | 段上是这份那天的挪，其它不动                 | 同左                                     |
 * | 删 / 改走报告，没别的凭据          | 不动（再勾 / 传报告时挪）                    | 清                                       |
 * | 别的附件改成验收                   | 它比原依据都早：晚于它的挪；对不上凭据的也挪 | 它比原依据都早：晚于它的挪；没记过的记上 |
 * | 人改验收日期                       | 挪                                           | 挪                                       |
 */
import { 删附件行 } from "@/lib/pack-write/attachment";
import { 改项目, 改项目们 } from "@/lib/pack-write/project";
import { 记操作 } from "@/lib/pack-write/notice";
import { 包库, type 包库型 } from "@/lib/pack-db"; import { 事务里读 } from "@/lib/pack-read";
import { beijingDay } from "@/lib/business-clock";
import { 查完再写 } from "@/lib/check-then-write";
import { 权限组织 } from "@/lib/biz-core/org";
import { 只看换话 } from "@/lib/biz-core/permissions";
import { 能管项目 } from "@/lib/biz-core/project-can";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";
import { 记阶段事件在, 撤验收事件在, 重算验收事件在, 清验收事件在 } from "@/packs/finance/lib/board/stage-db";

const prisma = 包库("财务");

type 读口 = Pick<包库型<"财务">, "project" | "attachment" | "entPaymentStage">;

export const 验收日话 = {
  关着: "财务板块没开",
  格式: "日期不对，请重新选",
  未来: "验收日期不能晚于今天",
  没验收: "还没勾「验收通过」，也没有验收报告",
  只负责人: "只有项目负责人能改",
} as const;

const 报告条件 = (projectId: string, 不算?: string) => ({ projectId, tag: "验收报告", priceLogId: null, ...(不算 ? { id: { not: 不算 } } : {}) });

/** 验收的凭据：没勾也没报告 = null（填过的日期也不算数）。填 = 人填的日期；记到 = 勾的时刻和最早报告里更早的；日们 = 勾的那天和各份报告的那天。不算 = 当这份附件不在 */
async function 凭据(db: 读口, projectId: string, 不算?: string): Promise<{ 填: Date | null; 记到: Date | null; 日们: Set<string> } | null> {
  const p = await 事务里读("财务", "项目", db).project.findUnique({ where: { id: projectId }, select: { acceptancePassed: true, acceptancePassedAt: true, acceptanceDate: true } });
  if (!p) return null;
  const 报告们 = await 事务里读("财务", "附件", db).attachment.findMany({ where: 报告条件(projectId, 不算), select: { createdAt: true } });
  if (!p.acceptancePassed && !p.acceptancePassedAt && !报告们.length) return null;
  const 时刻们 = [p.acceptancePassedAt, ...报告们.map((x) => x.createdAt)].filter((x): x is Date => !!x).sort((a, b) => a.getTime() - b.getTime());
  return { 填: p.acceptanceDate, 记到: 时刻们[0] ?? null, 日们: new Set(时刻们.map((x) => beijingDay(x))) };
}

/** 现在作数的验收日：填了日期的只认那一天，没填认勾的那天和各份报告的那天。段上记的不在里面 = 作废的旧日 */
export async function 现有验收日(db: 读口, projectId: string): Promise<Set<string>> {
  const 据 = await 凭据(db, projectId);
  return !据 ? new Set() : 据.填 ? new Set([beijingDay(据.填)]) : 据.日们;
}

/**
 * 应收日起算的那天：填了的日期 → 付款段上已经记着的验收时刻（老单按勾的时刻记过、另有更早报告的，照段上的，不因为打开页面就挪）→ 记到。
 * 段上记的要和现在的凭据是同一天才认：全额到账 / 部分到账的段会留着作废的旧日，不能拿它给别的段起算
 * 手填应收日的段不跟事件走，它记的不算
 */
export async function 验收时刻(db: 读口, projectId: string): Promise<Date | null> {
  const 据 = await 凭据(db, projectId);
  if (!据) return null;
  if (据.填) return 据.填;
  const 段们 = await db.entPaymentStage.findMany({ where: { projectId, voidedAt: null, triggerEvent: "验收", dueManual: false, eventAt: { not: null } }, orderBy: { eventAt: "asc" }, select: { eventAt: true } });
  const 段 = 段们.find((s) => 据.日们.has(beijingDay(s.eventAt!)));
  return 段?.eventAt ?? 据.记到;
}

/** 勾 / 取消「验收通过」写完以后、同一笔事务里调。p = 写之前读到的项目 */
export async function 验收勾选事件在(tx: 包库型<"财务">, p: { id: string; acceptancePassedAt: Date | null; acceptanceDate: Date | null }, 勾: boolean): Promise<void> {
  if (勾) {
    if (!财务板块开着()) return;
    const 时刻 = await 验收时刻(tx, p.id);
    if (时刻) await 记阶段事件在(tx, p.id, "验收", 时刻);
    return;
  }
  await 撤验收事件在(tx, p.id, p.acceptancePassedAt, p.acceptanceDate);
  // 还有验收报告的，日期留着；没有的清掉（开关关着也清，免得以后打开时冒出旧日期）
  if (p.acceptanceDate && !(await 事务里读("财务", "附件", tx).attachment.count({ where: 报告条件(p.id) }))) await 改项目("财务", tx, p.id, { acceptanceDate: null });
}

/**
 * 一份验收报告删掉 / 改走（增 = false）或别的附件改成验收（增 = true）以后，同一笔事务里调。
 * 不算验收过了：日期和应收日一起清。还算的：只有这份附件原来就是起算依据、或它比原来的依据都早，应收日才挪（老单不因为动了无关附件而变）
 */
export async function 对齐验收在(tx: 包库型<"财务">, projectId: string, 件: { id: string; createdAt: Date }, 增 = false): Promise<void> {
  const 后 = await 凭据(tx, projectId);
  if (!后) {
    await 清验收事件在(tx, projectId);
    await 改项目们("财务", tx, { id: projectId, acceptanceDate: { not: null } }, { acceptanceDate: null });
    return;
  }
  const 新 = 后.填 ?? 后.记到;
  if (!新 || !财务板块开着()) return;
  const 件日 = beijingDay(件.createdAt);
  if (!增 && !后.填 && 后.日们.has(件日)) return; // 那天还有别的凭据，段照旧
  if (!增) return 重算验收事件在(tx, projectId, 新, (原) => !!原 && beijingDay(原) === 件日);
  const 前 = await 凭据(tx, projectId, 件.id);
  if (!后.填 && 前?.记到 && 件日 < beijingDay(前.记到)) await 重算验收事件在(tx, projectId, 新, (原) => !!原 && beijingDay(原) > beijingDay(新));
  await 记阶段事件在(tx, projectId, "验收", (await 验收时刻(tx, projectId)) ?? 新);
}

/** 删一份验收报告：删行和对齐同一笔事务，对不齐就连行也不删（文件调用方随后删） */
export const 删验收报告行 = (a: { id: string; projectId: string; createdAt: Date }): Promise<void> =>
  查完再写(async (tx) => {
    if ((await 删附件行("财务", tx, a.id)).count) await 对齐验收在(tx, a.projectId, a);
  });

/** 项目页那一格：开关关着、没验收 = 空对象，不下发 */
export async function 读验收日格(p: { id: string }): Promise<{ 验收日?: string }> {
  if (!财务板块开着()) return {};
  const 时刻 = await 验收时刻(prisma, p.id);
  return 时刻 ? { 验收日: beijingDay(时刻) } : {};
}

/** 改验收日期：权限同 勾交付。写日期、重算验收段、写操作日志在同一事务 */
export async function 改验收日期(me: Parameters<typeof 能管项目>[0] & { name: string }, projectId: string, 日: string, 现在: Date = new Date()): Promise<{ ok: true; 变了: boolean } | { ok: false; error: string }> {
  if (!财务板块开着()) return { ok: false, error: 验收日话.关着 };
  const 时 = new Date(`${日}T00:00:00+08:00`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(日) || Number.isNaN(时.getTime()) || beijingDay(时) !== 日) return { ok: false, error: 验收日话.格式 };
  if (日 > beijingDay(现在)) return { ok: false, error: 验收日话.未来 };
  const org = await 权限组织();
  return 查完再写(async (tx) => {
    const p = await 事务里读("财务", "项目", tx).project.findUnique({ where: { id: String(projectId ?? "") } });
    if (!p || p.deletedAt) return { ok: false as const, error: "这个项目已经不在了，刷新看看" };
    if (!能管项目(me, p, org)) return { ok: false as const, error: 只看换话(org, me.id, 验收日话.只负责人) };
    const 前 = await 验收时刻(tx, p.id);
    if (!前) return { ok: false as const, error: 验收日话.没验收 };
    if (p.acceptanceDate && beijingDay(p.acceptanceDate) === 日) return { ok: true as const, 变了: false };
    await 改项目("财务", tx, p.id, { acceptanceDate: 时 });
    await 重算验收事件在(tx, p.id, 时);
    await 记操作("财务", tx, { userId: me.id, userName: me.name, action: "acceptance-date", entity: "Project", entityId: p.id, at: 现在, summary: `改了验收日期（${p.name}）：${beijingDay(前)} → ${日}`, detail: JSON.stringify({ 改前: beijingDay(前), 改后: 日 }) });
    return { ok: true as const, 变了: true };
  });
}
