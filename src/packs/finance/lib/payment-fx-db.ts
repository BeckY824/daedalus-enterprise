/**
 * 回款汇率的服务端（金额第二刀 C 单）：款到日取汇率、存、财务手填、改到账日重取。全部挂在回款汇率开关（随「财务管理」，payment-fx-switch）后：关着不取、不存、不多查一句。
 * - 取数在事务外：先取到（或取不到）再开事务写；失败 / 超时不挡保存，那笔存成「汇率待补」（fxRate 空），财务以后手填。
 * - 人民币不取不存。取数只带币种和日期（lib/fx 保证），取到的过去日子进 EntFxRate 缓存。
 * - 已确认（proof-rules 的 回款已确认：确认时刻有值）拒改汇率：判断是 payment-fx.ts 的 回款汇率可改，B 单的确认动作也用它。
 * 测试：取数函数和时钟都从 deps 注入，不连真网。
 */
import { 记操作 } from "@/lib/pack-write/notice";
import { 包库 } from "@/lib/pack-db";
import { 查完再写 } from "@/lib/check-then-write";
import { getFxRate, type FxDeps } from "@/lib/fx";
import { 默认币种 } from "@/lib/currency";
import { dayjs } from "@/lib/utils";
import { 权限组织 } from "@/lib/enterprise/org";
import { 视图写拦 } from "@/lib/enterprise/view-as";
import { 能填结算, 是系统管理员, type 谁 } from "@/lib/enterprise/permissions";
import { 回款汇率写 } from "@/lib/team-scope";
import { 回款汇率开着 } from "@/lib/project-core/payment-fx-switch";
import { dbFxCache } from "@/lib/project-core/fx-cache-db";
import { 能看合同 } from "@/lib/project/contracts-db";
import { 回款汇率可改, 规整手填, 手填来源 } from "@/packs/finance/lib/payment-fx";

const prisma = 包库("财务");

/** 一次取数最多等这么久（单次请求 3 秒、最多 2 次，外面再套一层总上限，防接口挂着拖住保存） */
export const 取数总上限毫秒 = 9000;

export type 回款汇率列 = { fxRate: number | null; fxRateDay: string | null; fxSource: string | null; fxManual: boolean; fxManualReason: string | null };
export type 取数结果 = { ok: true; 列: 回款汇率列 } | { ok: false; reason: string };

export const 空列: 回款汇率列 = { fxRate: null, fxRateDay: null, fxSource: null, fxManual: false, fxManualReason: null };

/** 取某币种某天（北京日 YYYY-MM-DD）的汇率。deps 给测试注入；不传 = 真时钟 + 真网 + 库缓存 */
export async function 取回款汇率(currency: string, day: string, deps?: Partial<FxDeps>): Promise<取数结果> {
  if (currency === 默认币种) return { ok: true, 列: 空列 };
  // 缓存写进 EntFxRate：只读的管理员（财务）点「重取」时也要写得进去，所以包进 回款汇率写（只放行 EntProjectPayment / EntFxRate 两张表）
  const 库缓存 = dbFxCache();
  const 缓存 = { get: (k: string) => 库缓存.get(k), set: (k: string, e: Parameters<typeof 库缓存.set>[1]) => 回款汇率写(() => 库缓存.set(k, e)) };
  const 全: FxDeps = { now: () => new Date(), cache: 缓存, timeoutMs: 3000, attempts: 2, ...deps };
  let 计时: ReturnType<typeof setTimeout> | undefined;
  const 超时 = new Promise<{ ok: false; reason: "timeout" }>((res) => { 计时 = setTimeout(() => res({ ok: false, reason: "timeout" }), 取数总上限毫秒); });
  try {
    const r = await Promise.race([getFxRate({ currency, day }, 全), 超时]);
    if (!r.ok) return { ok: false, reason: r.reason };
    if (r.noConversion) return { ok: true, 列: 空列 };
    return { ok: true, 列: { fxRate: r.rate, fxRateDay: r.rateDate, fxSource: r.source, fxManual: false, fxManualReason: null } };
  } catch {
    return { ok: false, reason: "network" };
  } finally {
    if (计时) clearTimeout(计时);
  }
}

/**
 * 记回款时用：开关关着 / 人民币 → 空对象（create 里什么都不多写）；开着且外币 → 取，取不到也回空列（那笔就是「汇率待补」）。
 * 返回 待补：true 表示外币但没取到，界面提示一句
 */
export async function 回款汇率列of(currency: string, day: string, deps?: Partial<FxDeps>): Promise<{ 列: Partial<回款汇率列>; 待补: boolean; 原因?: string }> {
  if (!回款汇率开着() || currency === 默认币种) return { 列: {}, 待补: false };
  const r = await 取回款汇率(currency, day, deps);
  return r.ok ? { 列: r.列, 待补: r.列.fxRate === null } : { 列: 空列, 待补: true, 原因: r.reason };
}

const 回款不在话 = "这笔回款已经不在了，刷新看看";
const 没开话 = "回款汇率没开，汇率功能用不了";
const 不能改话 = "只有财务或系统管理员能改回款汇率";

type 错 = { ok: false; error: string };
const 拒 = (error: string): 错 => ({ ok: false, error });
type 写人 = 谁 & { name?: string | null };

const 项目选 = { id: true, name: true, ownerId: true, creatorId: true, pooledAt: true, deletedAt: true, members: { where: { inviteStatus: "JOINED" as const }, select: { userId: true } } };

async function 记日志(tx: { auditLog: typeof prisma.auditLog }, me: 写人, action: string, projectId: string, name: string, 摘要: string, detail: unknown) {
  await 记操作("财务", tx, { userId: me.id, userName: me.name ?? "", action, entity: "Project", entityId: projectId, summary: `${摘要}（${name}）`, detail: JSON.stringify(detail) });
}

/** 财务（名单里的人）和系统管理员手填 / 补一笔回款的汇率，原因必填留痕；已确认拒改 */
export async function 手填回款汇率(me: 写人, paymentId: string, x: { rate: unknown; reason: unknown; currency?: unknown }): Promise<{ ok: true; projectId: string; rate: number } | 错> {
  if (!回款汇率开着()) return 拒(没开话);
  const 好 = 规整手填(x.rate, x.reason);
  if ("error" in 好) return 拒(好.error);
  await 视图写拦("EntProjectPayment.update");
  const org = await 权限组织();
  if (!(能填结算(me, org) || 是系统管理员(me, org))) return 拒(不能改话);
  return 回款汇率写(() => 查完再写(async (tx) => {
    const r = await tx.entProjectPayment.findUnique({ where: { id: String(paymentId ?? "") }, include: { project: { select: 项目选 } } });
    if (!r) return 拒(回款不在话);
    const p = r.project;
    if (p.deletedAt) return 拒(回款不在话);
    if (!能看合同(me, org, { ...p, 已加入: p.members.map((m) => m.userId) })) return 拒(不能改话);
    const 可 = 回款汇率可改(r);
    if (!可.ok) return 拒(可.error);
    // 页面带来打开小框那一刻的币种：别人改过币种，这个汇率就不是给它的
    if (x.currency !== undefined && x.currency !== r.currency) return 拒("币种已经改过，刷新再填");
    await tx.entProjectPayment.update({ where: { id: r.id }, data: { fxRate: 好.rate, fxRateDay: null, fxSource: 手填来源, fxManual: true, fxManualReason: 好.reason } });
    await 记日志(tx, me, "payment-fx-manual", p.id, p.name, `手填了一笔回款的汇率：1 ${r.currency} = ${好.rate} 元`, { 回款: r.id, 币种: r.currency, 改前: { fxRate: r.fxRate, fxManual: r.fxManual }, 改后: { fxRate: 好.rate }, 原因: 好.reason });
    return { ok: true as const, projectId: p.id, rate: 好.rate };
  }));
}

/**
 * 改到账日并重取汇率（取数在事务外）：只有「没人工改过、没确认」的才重取；手填过的保留手填、只改日期；已确认拒改。
 * 权限同记回款（能管项目 + 商机金额字段权限）由调用方 payment-db.ts 的 改回款到账日 判；这里只管汇率那半。
 */
export async function 到账日变了重取(row: { currency: string; fxManual: boolean; confirmedById: string | null; confirmedAt: Date | null }, 新日: string, deps?: Partial<FxDeps>): Promise<{ 列: Partial<回款汇率列>; 待补: boolean; 原因?: string }> {
  if (!回款汇率开着() || row.currency === 默认币种 || row.fxManual) return { 列: {}, 待补: false };
  return 回款汇率列of(row.currency, 新日, deps);
}

export const 日字 = (d: Date): string => dayjs(d).format("YYYY-MM-DD");

/**
 * 重取一笔「汇率待补」回款的汇率（财务 / 系统管理员，未确认、还没有汇率的才行）：当天上午记的外币回款中间价没公布时存成待补，隔天点一下再取。
 * 取数在事务外；写库带条件（fxRate 仍为空、没确认），两人同时点只算一次、不盖手填。不做自动补取任务。
 */
export async function 重取回款汇率(me: 写人, paymentId: string, deps?: Partial<FxDeps>): Promise<{ ok: true; projectId: string; 取到: boolean; 没取到原因?: string } | 错> {
  if (!回款汇率开着()) return 拒(没开话);
  await 视图写拦("EntProjectPayment.update");
  const org = await 权限组织();
  if (!(能填结算(me, org) || 是系统管理员(me, org))) return 拒(不能改话);
  const 先 = await prisma.entProjectPayment.findUnique({ where: { id: String(paymentId ?? "") }, include: { project: { select: 项目选 } } });
  if (!先 || 先.project.deletedAt) return 拒(回款不在话);
  const 先项目 = 先.project;
  if (!能看合同(me, org, { ...先项目, 已加入: 先项目.members.map((m) => m.userId) })) return 拒(不能改话);
  const 可 = 回款汇率可改(先);
  if (!可.ok) return 拒(可.error);
  if (先.fxRate != null) return 拒("这笔回款已经有汇率了，要改请用「改汇率」");
  const 取 = await 取回款汇率(先.currency, 日字(先.paidAt), deps);
  if (!取.ok || 取.列.fxRate === null) return { ok: true, projectId: 先项目.id, 取到: false, 没取到原因: 取.ok ? "no_rate" : 取.reason };
  return 回款汇率写(() => 查完再写(async (tx) => {
    const 赢 = await tx.entProjectPayment.updateMany({ where: { id: 先.id, fxRate: null, confirmedAt: null, fxManual: false }, data: 取.列 });
    if (赢.count) await 记日志(tx, me, "payment-fx-refetch", 先项目.id, 先项目.name, `重取了一笔回款的汇率：1 ${先.currency} = ${取.列.fxRate} 元`, { 回款: 先.id, 币种: 先.currency, 到账日: 日字(先.paidAt), 汇率: 取.列.fxRate });
    return { ok: true as const, projectId: 先项目.id, 取到: 赢.count > 0 };
  }));
}
