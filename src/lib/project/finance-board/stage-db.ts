/**
 * 付款阶段（T-1056 第二趟，方案「二之二」3–5）：存、应收变了自动调平、到账冲抵、事件算应收日、款齐。
 * 算钱全走 money.ts。总开关关着每个入口第一句就返回，一次库都不查。
 * 系统带出来的写（调平、冲抵、事件）跟在已经判过权限的动作后面：能办财务的人走 按身份写，其余走他自己平时的写权限。
 */
import { prisma } from "@/lib/prisma";
import { 查完再写 } from "@/lib/check-then-write";
import type { Prisma } from "@/generated/prisma";
import { 权限组织 } from "@/lib/enterprise/org";
import { 能办 } from "@/lib/enterprise/finance-people";
import type { 谁 } from "@/lib/enterprise/permissions";
import type { 组织 } from "@/lib/enterprise/org-core";
import { 是工作日, 下一天, 北京日 } from "@/lib/enterprise/cn-workday";
import { 是首款节点 } from "../finance-required";
import { 结算开着 } from "../settle-switch";
import { 多合同开着 } from "../contracts-switch";
import { 财务板块开着 } from "./switch";
import { 是老单 } from "./order-age";
import { 取新老单时刻 } from "./order-age-db";
import { 按身份写, 看不到项目话 } from "./write";
import { 阶段触发们, 天数算法们 } from "./states";
import { 分段写 } from "@/lib/sql-chunk";
import { 取项目合同金额 } from "../contracts";
import { 合同格列, 合同格币种 } from "@/lib/project/order-amount";
import { 分, 元, 应收of, 冲抵, 款齐of, 阶段调到应收, 拆老单, type 币额, type 阶段, type 到账, type 退款 } from "./money";

export type 阶段操作人 = 谁 & { name: string };
type 错 = { ok: false; error: string };
const 拒 = (error: string): 错 => ({ ok: false, error });
type Tx = Prisma.TransactionClient;

export const 阶段话 = {
  关着: "财务板块没打开",
  不能改: "付款阶段只有项目负责人和财务能改",
  平台单: "平台单按批次结款，不分付款阶段",
  没应收: "这一单还没填应收金额，先把合同金额录上",
  要原因: "签订合同已经完成，改应收日要写原因",
  每段: "每一段要写名称，金额或比例填一个",
  只财务冲: "改冲哪一段只有财务能办",
  到账没确认: "这笔回款没有确认，不能改冲抵",
  冲多了: "冲的钱超过了这笔回款，或超过了那一段的金额",
  段不对: "选的付款阶段不在这一单里，或币种和回款不一样",
} as const;

const 项目列 = { id: true, name: true, ownerId: true, pooledAt: true, deletedAt: true, phase: true, node: true, signDate: true, currency: true, ...合同格列 } as const;

/** 这一单现在该收多少（按币种）和取自哪；行们 null = 没填；"平台单" = 不分阶段 */
async function 读应收(tx: Tx, projectId: string) {
  const 结算开 = 结算开着();
  const [p, f, 合同们] = await Promise.all([
    tx.project.findUnique({ where: { id: projectId }, select: { currency: true, ...合同格列, ...(结算开 ? { settleAmount: true, settleCurrency: true, settleStatus: true } : {}) } }),
    tx.entProjectFinance.findUnique({ where: { projectId } }),
    多合同开着() ? tx.entProjectContract.findMany({ where: { projectId, status: "生效" }, select: { amount: true, currency: true } }) : Promise.resolve([]),
  ]);
  if (!p) return null;
  if (f?.platformOrder) return "平台单";
  const s = p as { settleAmount?: number | null; settleCurrency?: string | null; settleStatus?: string | null };
  const 格 = 取项目合同金额(p).数;
  return 应收of({
    取消: f?.cancelStatus ? { 已核: f.cancelStatus === "已核", 留下分: f.cancelKeepAmount == null ? null : 分(f.cancelKeepAmount), 币种: f.cancelKeepCurrency || 合同格币种(p) } : null,
    结算: s.settleStatus === "已确认" ? { 已确认: true, 金额分: s.settleAmount == null ? null : 分(s.settleAmount), 币种: s.settleCurrency || p.currency } : null,
    合同们: 合同们.map((c) => ({ 金额分: 分(c.amount), 币种: c.currency })),
    项目合同金额: 格 == null ? null : { 金额分: 分(格), 币种: 合同格币种(p) },
    订单确认: f?.orderConfirmAt && f.orderAmount != null ? { 金额分: 分(f.orderAmount), 币种: f.orderCurrency || p.currency } : null,
  });
}

/** 老单（开通前赢单）。一单定了就不再变，进事务前取 */
const 老单吗 = async (projectId: string) => 是老单((await 取新老单时刻([projectId])).get(projectId)!);

/** 老单的付款阶段只管「启用后」那一份：行们 = 这一份的应收；加过 = 启用后有过加钱的变更（减没了也要把阶段减下来） */
async function 启用后(tx: Tx, projectId: string, 应收: Exclude<Awaited<ReturnType<typeof 读应收>>, null | "平台单">) {
  const 变 = await tx.entContractChange.findMany({ where: { projectId, status: "已生效" }, select: { oldAmount: true, oldCurrency: true, newAmount: true, newCurrency: true } });
  const 变更们 = 变.flatMap((c) => [
    ...(c.newAmount == null ? [] : [{ 币种: c.newCurrency!, 分: 分(c.newAmount) }]),
    ...(c.oldAmount == null ? [] : [{ 币种: c.oldCurrency!, 分: -分(c.oldAmount) }]),
  ]);
  const 份 = 拆老单({ 应收: 应收.行们, 来源: 应收.来源, 变更们, 到账们: [], 退款们: [], 已取消: 应收.来源 === "取消" });
  return { 行们: 份.启用后.应收.filter((r) => r.分 > 0), 加过: 变.some((c) => (c.newAmount ?? 0) > (c.oldAmount ?? 0)) };
}

const 段查 = (tx: Tx, projectId: string) => tx.entPaymentStage.findMany({ where: { projectId, voidedAt: null }, orderBy: [{ sort: "asc" }, { id: "asc" }] });
type 段行 = Awaited<ReturnType<typeof 段查>>[number];
const 换段 = (s: 段行): 阶段 => ({ id: s.id, 序: s.sort, 金额分: 分(s.amount ?? 0), 币种: s.currency, 发货前要收: s.beforeShip, 质保金: s.retention });

async function 读钱(tx: Tx, projectId: string) {
  const [到, 退] = await Promise.all([
    tx.entProjectPayment.findMany({ where: { projectId }, orderBy: [{ paidAt: "asc" }, { createdAt: "asc" }, { id: "asc" }] }),
    tx.entRefund.findMany({ where: { projectId } }),
  ]);
  const 到账们: 到账[] = 到.map((r) => ({ id: r.id, 金额分: 分(r.amount), 币种: r.currency, 汇率: r.fxRate, 已确认: !!r.confirmedAt, 时刻: r.paidAt.getTime() }));
  const 退款们: 退款[] = 退.map((r) => ({ paymentId: r.paymentId, 金额分: 分(r.amount), 币种: r.currency, 已确认: r.status === "已确认" }));
  return { 到账们, 退款们 };
}

/**
 * 从头重算自动冲抵，所以重复调用、重复确认都不会重复冲。财务手改的行（manual）原样留着；
 * 撤销确认的回款连手改的一起删；退款先冲预收，不够的从最后面的段往回扣
 */
async function 重算冲抵(tx: Tx, projectId: string): Promise<void> {
  const 段们 = await 段查(tx, projectId);
  const { 到账们, 退款们 } = await 读钱(tx, projectId);
  const 原 = await tx.entPaymentAlloc.findMany({ where: { projectId } });
  const 确认的 = new Set(到账们.filter((p) => p.已确认).map((p) => p.id)), 在段 = new Set(段们.map((s) => s.id));
  const 手 = 原.filter((a) => a.manual && 确认的.has(a.paymentId) && 在段.has(a.stageId));
  const 手改 = 手.map((a) => ({ paymentId: a.paymentId, stageId: a.stageId, 金额分: 分(a.amount) }));
  const 手的 = new Set(手.map((a) => a.paymentId));
  const 新: { paymentId: string; stageId: string; 分: number }[] = [];
  for (const 币 of new Set(段们.map((s) => s.currency))) {
    const 阶 = 段们.filter((s) => s.currency === 币).map(换段);
    // 冲抵 先认手改的、再按到账先后冲；一笔一笔加进去，前后之差就是这一笔冲到哪
    const 款 = 到账们.filter((p) => p.已确认 && p.币种 === 币).sort((a, b) => Number(手的.has(b.id)) - Number(手的.has(a.id)) || a.时刻 - b.时刻);
    let 前 = new Map<string, number>();
    const 行: typeof 新 = [];
    for (let i = 0; i < 款.length; i++) {
      const 后 = 冲抵(阶, 款.slice(0, i + 1), [], 手改).每段;
      for (const [stageId, 数] of 后) { const 差 = 数 - (前.get(stageId) ?? 0); if (差 > 0) 行.push({ paymentId: 款[i].id, stageId, 分: 差 }); }
      前 = 后;
    }
    const 净 = 冲抵(阶, 款, 退款们, 手改).每段;
    for (const [stageId, 数] of 净) {
      let 扣 = (前.get(stageId) ?? 0) - 数;
      for (const r of [...行].reverse()) { if (r.stageId !== stageId) continue; const n = Math.min(扣, r.分); r.分 -= n; 扣 -= n; }
    }
    新.push(...行.filter((r) => r.分 > 0 && !手的.has(r.paymentId)));
  }
  const 删 = 原.filter((a) => !手.includes(a)).map((a) => a.id);
  if (删.length) await 分段写(删, (段) => tx.entPaymentAlloc.deleteMany({ where: { id: { in: 段 }, projectId } }));
  for (const r of 新) await tx.entPaymentAlloc.create({ data: { projectId, paymentId: r.paymentId, stageId: r.stageId, amount: 元(r.分) } });
}

// ---------------------------------------------------------------- 事件和应收日

/** 事件后第几天（北京日）：工作日按法定节假日和调休算 */
export function 算应收日(eventAt: Date, days: number | null, dayKind: string | null): Date {
  let d = 北京日(eventAt);
  for (let k = 0; k < (days ?? 0); ) { d = 下一天(d); if (dayKind !== "工作日" || 是工作日(d)) k++; }
  return new Date(`${d}T00:00:00+08:00`);
}

/** 存阶段时已经发生过的事件：签约看项目签约时间，开票看最早一张没作废的发票 */
async function 已发生(tx: Tx, p: { id: string; signDate: Date | null }): Promise<Map<string, Date>> {
  const 出 = new Map<string, Date>();
  if (p.signDate) 出.set("签约", p.signDate);
  const 票 = await tx.entProjectInvoice.findFirst({ where: { projectId: p.id, voidedAt: null }, orderBy: [{ invoiceDate: "asc" }, { createdAt: "asc" }], select: { invoiceDate: true, createdAt: true } });
  if (票) 出.set("开票", 票.invoiceDate ?? 票.createdAt);
  return 出;
}

// ---------------------------------------------------------------- 系统带出来的写

async function 带写<T>(me: 谁, projectId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const org = await 权限组织();
  const 跑 = () => 查完再写(fn);
  return 能办("财务", me, org) ? 按身份写("财务", me, org, 跑, [projectId]) : 跑();
}
/** 主动作已经落库了：这里出错只记下，下一次调用会整单重算补上 */
async function 不连累<T>(fn: () => Promise<T>): Promise<void> {
  try { await fn(); } catch (e) { console.error("[付款阶段] 跟着重算没成", e); }
}

/** 到账确认 / 撤销确认 / 退款确认以后调 */
export async function 重冲付款阶段(me: 谁, projectId: string): Promise<void> {
  if (!财务板块开着()) return;
  await 不连累(() => 带写(me, projectId, (tx) => 重算冲抵(tx, projectId)));
}

/**
 * 应收变了（改合同生效、取消核定、结算确认 / 撤销）以后调：各段合计跟到新应收。变少从最后一段往前减，
 * 变多加在最后一个没收清的段上，都收清了就加一段「追加款」。没有付款阶段、没填金额、平台单什么都不做
 */
export async function 调平付款阶段(me: 谁, projectId: string): Promise<void> {
  if (!财务板块开着()) return;
  const 老 = await 老单吗(projectId);
  await 不连累(() => 带写(me, projectId, async (tx) => {
    const 段们 = await 段查(tx, projectId);
    if (!段们.length) return;
    const r = await 读应收(tx, projectId);
    if (r === "平台单" || !r?.行们) return;
    // 老单没有启用后部分：阶段是补录历史的，只在比整单应收还多时往下减
    const 后 = 老 ? await 启用后(tx, projectId, r) : null, 只减 = !!后 && !后.行们.length && !后.加过;
    const 应收 = 后 && !只减 ? 后.行们 : r.行们;
    for (const 币 of new Set([...段们.map((s) => s.currency), ...应收.map((r) => r.币种)])) {
      const 本 = 段们.filter((s) => s.currency === 币), 目 = 应收.find((r) => r.币种 === 币)?.分 ?? 0;
      const 现 = 本.reduce((n, s) => n + 分(s.amount ?? 0), 0);
      if (只减 ? 现 <= 目 : 现 === 目) continue;
      const { 段们: 调后, 还要加 } = 阶段调到应收(本.map(换段), 目);
      const 改 = new Map(调后.map((s) => [s.id, s.金额分]));
      if (还要加) {
        const { 到账们, 退款们 } = await 读钱(tx, projectId);
        const 收 = 冲抵(本.map(换段), 到账们, 退款们).每段;
        const 没收清 = [...本].reverse().find((s) => (收.get(s.id) ?? 0) < 分(s.amount ?? 0) || !分(s.amount ?? 0));
        if (没收清) 改.set(没收清.id, 改.get(没收清.id)! + 还要加);
        else await tx.entPaymentStage.create({ data: { projectId, sort: Math.max(...段们.map((s) => s.sort)) + 1, name: "追加款", amount: 元(还要加), currency: 币, createdById: me.id } });
      }
      // 金额动过，原来的比例就对不上了，这个币种的比例一起清掉
      for (const s of 本) await tx.entPaymentStage.updateMany({ where: { id: s.id, projectId }, data: { amount: 元(改.get(s.id)!), percent: null, updatedById: me.id } });
    }
    await 重算冲抵(tx, projectId);
  }));
}

/** 事件发生（发货、验收、签约、开票）以后调：还没记过这个事件的段写 eventAt，没手填过应收日的跟着算出来 */
export async function 记阶段事件(me: 谁, projectId: string, 事件: (typeof 阶段触发们)[number], 时刻: Date): Promise<void> {
  if (!财务板块开着()) return;
  await 不连累(() => 带写(me, projectId, async (tx) => {
    for (const s of await 段查(tx, projectId)) {
      if (s.triggerEvent !== 事件 || s.eventAt) continue;
      await tx.entPaymentStage.updateMany({ where: { id: s.id, projectId, eventAt: null }, data: { eventAt: 时刻, ...(s.dueManual ? {} : { dueAt: 算应收日(时刻, s.days, s.dayKind) }) } });
    }
  }));
}

/** 项目上的签约日期写过以后调；没填就什么都不做 */
export async function 记签约事件(me: 谁, projectId: string): Promise<void> {
  if (!财务板块开着()) return;
  const p = await prisma.project.findUnique({ where: { id: projectId }, select: { signDate: true } });
  if (p?.signDate) await 记阶段事件(me, projectId, "签约", p.signDate);
}

// ---------------------------------------------------------------- 存

/** 一行 = 一段。dueDate 是手填的应收日（YYYY-MM-DD），不填就按事件算 */
export type 阶段输入 = {
  id?: string; name: string; percent?: number | null; amount?: number | null; currency?: string;
  triggerEvent?: string | null; days?: number | null; dayKind?: string | null; dueDate?: string | null;
  retention?: boolean; beforeShip?: boolean;
};

const 能改 = (me: 谁, org: 组织 | null, p: { ownerId: string; pooledAt: Date | null }) => 能办("财务", me, org) || (!p.pooledAt && p.ownerId === me.id);
const 钱话 = (n: number, 币: string) => `${元(n).toLocaleString("zh-CN", { maximumFractionDigits: 2 })} ${币}`;

/** 整单一起存（行的顺序就是先后）；没传回来的旧段打作废记号。各段合计必须等于应收；老单只对「启用后」那一份校验，没有这部分的不校验 */
export async function 存付款阶段(me: 阶段操作人, projectId: string, 行们: readonly 阶段输入[], 选: { 原因?: string; 现在?: Date } = {}): Promise<{ ok: true } | 错> {
  if (!财务板块开着()) return 拒(阶段话.关着);
  const org = await 权限组织(), 现在 = 选.现在 ?? new Date(), 原因 = (选.原因 ?? "").trim().slice(0, 200);
  const 老 = await 老单吗(String(projectId ?? ""));
  const 跑 = () => 查完再写(async (tx): Promise<{ ok: true } | 错> => {
    const p = await tx.project.findUnique({ where: { id: String(projectId ?? "") }, select: 项目列 });
    if (!p || p.deletedAt) return 拒(看不到项目话);
    if (!能改(me, org, p)) return 拒(阶段话.不能改);
    const r = await 读应收(tx, p.id);
    if (r === "平台单") return 拒(阶段话.平台单);
    const 后 = 老 && r ? await 启用后(tx, p.id, r) : null;
    if (!r?.行们 && !(老 && !行们.length)) return 拒(阶段话.没应收);
    const 校验 = !老 || !!后?.行们.length;
    const 应收 = (后?.行们.length ? 后.行们 : r?.行们) ?? [];
    const 旧 = await 段查(tx, p.id), 旧表 = new Map(旧.map((s) => [s.id, s]));
    const 好: { 币: string; 分: number; 行: 阶段输入 }[] = [];
    for (const x of 行们) {
      const 币 = x.currency || 应收[0]?.币种 || p.currency, 全 = 应收.find((r) => r.币种 === 币)?.分 ?? 0;
      const 数 = x.amount != null ? 分(x.amount) : x.percent != null ? Math.round((全 * x.percent) / 100) : NaN;
      if (!x.name?.trim() || !Number.isFinite(数) || 数 < 0 || (x.id && !旧表.has(x.id)) || (x.triggerEvent && !(阶段触发们 as readonly string[]).includes(x.triggerEvent)) || (x.dayKind && !(天数算法们 as readonly string[]).includes(x.dayKind)) || (x.days != null && (!Number.isInteger(x.days) || x.days < 0 || x.days > 3650)) || (x.dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(x.dueDate))) return 拒(阶段话.每段);
      好.push({ 币, 分: 数, 行: x });
    }
    for (const 币 of 校验 ? new Set([...应收.map((r) => r.币种), ...好.map((h) => h.币)]) : []) {
      const 本 = 好.filter((h) => h.币 === 币), 全 = 应收.find((r) => r.币种 === 币)?.分 ?? 0;
      // 全按比例且合计 100%：四舍五入的零头归最后一段
      if (本.length && 本.every((h) => h.行.amount == null) && Math.round(本.reduce((n, h) => n + h.行.percent!, 0) * 100) === 100_00) 本[本.length - 1].分 += 全 - 本.reduce((n, h) => n + h.分, 0);
      const 和 = 本.reduce((n, h) => n + h.分, 0);
      if (和 !== 全) return 拒(`各段合计 ${钱话(和, 币)}，应收 ${钱话(全, 币)}，${和 < 全 ? "还差" : "多了"} ${钱话(Math.abs(全 - 和), 币)}`);
    }
    const 签完 = p.phase === "订单" || 是首款节点(p.node);
    const 发生 = await 已发生(tx, p);
    const 写: { id?: string; data: Omit<Prisma.EntPaymentStageUncheckedCreateInput, "projectId">; 延?: { delayedFrom: Date | null; delayReason: string } }[] = [];
    for (const [i, { 币, 分: 数, 行: x }] of 好.entries()) {
      const 前 = x.id ? 旧表.get(x.id)! : null;
      const triggerEvent = x.triggerEvent || null, days = x.days ?? null, dayKind = x.dayKind || null;
      const eventAt = 前 && 前.triggerEvent === triggerEvent ? 前.eventAt ?? 发生.get(triggerEvent ?? "") ?? null : 发生.get(triggerEvent ?? "") ?? null;
      const dueAt = x.dueDate ? new Date(`${x.dueDate}T00:00:00+08:00`) : eventAt ? 算应收日(eventAt, days, dayKind) : null;
      const 改了日期 = !!前 && (前.triggerEvent !== triggerEvent || 前.days !== days || 前.dayKind !== dayKind || (前.dueManual || !!x.dueDate) && 前.dueAt?.getTime() !== dueAt?.getTime());
      if (改了日期 && 签完 && !原因) return 拒(阶段话.要原因);
      写.push({
        id: x.id,
        data: { sort: i + 1, name: x.name.trim(), percent: x.amount == null ? x.percent ?? null : null, amount: 元(数), currency: 币, triggerEvent, days, dayKind, eventAt, dueAt, dueManual: !!x.dueDate, retention: !!x.retention, beforeShip: !!x.beforeShip, updatedById: me.id },
        ...(改了日期 && 签完 ? { 延: { delayedFrom: 前!.dueAt, delayReason: 原因 } } : {}),
      });
    }
    const 留 = new Set(写.flatMap((w) => (w.id ? [w.id] : [])));
    const 去 = 旧.filter((s) => !留.has(s.id)).map((s) => s.id);
    if (去.length) await 分段写(去, (段) => tx.entPaymentStage.updateMany({ where: { id: { in: 段 }, projectId: p.id }, data: { voidedAt: 现在, updatedById: me.id } }));
    for (const w of 写) {
      if (w.id) await tx.entPaymentStage.updateMany({ where: { id: w.id, projectId: p.id }, data: { ...w.data, ...w.延 } });
      else await tx.entPaymentStage.create({ data: { ...w.data, projectId: p.id, createdById: me.id } });
    }
    await 重算冲抵(tx, p.id);
    // 日志全员可能看到，不写金额
    await tx.auditLog.create({ data: { userId: me.id, userName: me.name, action: "payment-stage-save", entity: "Project", entityId: p.id, at: 现在, summary: `改了付款阶段（${p.name}）${原因 ? `，原因：${原因}` : ""}`, detail: JSON.stringify({ 段数: 写.length, 原因: 原因 || null, 改期: 写.filter((w) => w.延).map((w) => ({ 段: w.id, 原应收日: w.延!.delayedFrom?.toISOString() ?? null, 现应收日: (w.data.dueAt as Date | null)?.toISOString() ?? null })) }) } });
    return { ok: true };
  });
  return 能办("财务", me, org) ? 按身份写("财务", me, org, 跑, [String(projectId ?? "")]) : 跑();
}

// ---------------------------------------------------------------- 财务改冲哪段

/** 财务指定一笔已确认回款冲哪几段；传空 = 交回自动冲抵。没分完的算预收 */
export async function 改冲抵(me: 阶段操作人, paymentId: string, 分法: readonly { stageId: string; amount: number }[], 现在: Date = new Date()): Promise<{ ok: true } | 错> {
  if (!财务板块开着()) return 拒(阶段话.关着);
  const org = await 权限组织();
  if (!能办("财务", me, org)) return 拒(阶段话.只财务冲);
  const r = await prisma.entProjectPayment.findUnique({ where: { id: String(paymentId ?? "") }, select: { projectId: true } });
  if (!r) return 拒(阶段话.到账没确认);
  return 按身份写("财务", me, org, () => 查完再写(async (tx): Promise<{ ok: true } | 错> => {
    const 款 = await tx.entProjectPayment.findUnique({ where: { id: paymentId }, select: { amount: true, currency: true, confirmedAt: true, project: { select: 项目列 } } });
    if (!款 || 款.project.deletedAt) return 拒(看不到项目话);
    if (!款.confirmedAt) return 拒(阶段话.到账没确认);
    const 段们 = await 段查(tx, r.projectId), 别 = await tx.entPaymentAlloc.findMany({ where: { projectId: r.projectId, manual: true, paymentId: { not: paymentId } } });
    let 共 = 0;
    for (const x of 分法) {
      const s = 段们.find((y) => y.id === x.stageId);
      if (!s || s.currency !== 款.currency || 分法.filter((y) => y.stageId === x.stageId).length > 1) return 拒(阶段话.段不对);
      const 数 = 分(x.amount), 已 = 别.filter((a) => a.stageId === s.id).reduce((n, a) => n + 分(a.amount), 0);
      if (!(数 > 0) || 已 + 数 > 分(s.amount ?? 0)) return 拒(阶段话.冲多了);
      共 += 数;
    }
    if (共 > 分(款.amount)) return 拒(阶段话.冲多了);
    await tx.entPaymentAlloc.deleteMany({ where: { paymentId, projectId: r.projectId } });
    for (const x of 分法) await tx.entPaymentAlloc.create({ data: { projectId: r.projectId, paymentId, stageId: x.stageId, amount: x.amount, manual: true, updatedById: me.id } });
    await 重算冲抵(tx, r.projectId);
    await tx.auditLog.create({ data: { userId: me.id, userName: me.name, action: "payment-alloc", entity: "Project", entityId: r.projectId, at: 现在, summary: `改了一笔回款冲哪一段（${款.project.name}）`, detail: JSON.stringify({ 回款: paymentId, 段: 分法.map((x) => x.stageId) }) } });
    return { ok: true };
  }), [r.projectId]);
}

// ---------------------------------------------------------------- 读

/**
 * 给界面和发货放行：逐币种的发货前应收、已收、还差（没有付款阶段的只给合同总额和已收，款齐 = null，不自动判）。
 * 只给项目负责人和财务，别人回 null
 */
export async function 付款情况(me: 谁, projectId: string) {
  if (!财务板块开着()) return null;
  const org = await 权限组织();
  const p = await prisma.project.findUnique({ where: { id: String(projectId ?? "") }, select: 项目列 });
  if (!p || p.deletedAt || !能改(me, org, p)) return null;
  const tx = prisma as unknown as Tx;
  const [段们, 应收, 钱, 手] = await Promise.all([段查(tx, p.id), 读应收(tx, p.id), 读钱(tx, p.id), prisma.entPaymentAlloc.findMany({ where: { projectId: p.id, manual: true } })]);
  const 总 = 应收 && 应收 !== "平台单" ? 应收.行们 ?? [] : [];
  const 币们 = [...new Set([...总.map((r) => r.币种), ...段们.map((s) => s.currency)])];
  const 按币 = 币们.map((币种) => {
    const 阶 = 段们.filter((s) => s.currency === 币种).map(换段);
    const 冲 = 冲抵(阶, 钱.到账们.filter((x) => x.币种 === 币种), 钱.退款们, 手.map((a) => ({ paymentId: a.paymentId, stageId: a.stageId, 金额分: 分(a.amount) })));
    const 齐 = 款齐of(阶, 冲);
    const 确 = 钱.到账们.filter((x) => x.已确认 && x.币种 === 币种);
    const 已收 = 确.reduce((n, x) => n + x.金额分, 0) - 钱.退款们.filter((r) => r.已确认 && 确.some((x) => x.id === r.paymentId)).reduce((n, r) => n + r.金额分, 0);
    return {
      币种, 合同总额: 总.find((r) => r.币种 === 币种) ? 元(总.find((r) => r.币种 === 币种)!.分) : null, 已收: 元(已收),
      发货前: 齐 ? { 应收: 元(齐.发货前应收), 已收: 元(齐.已收), 还差: 元(齐.还差), 款齐: 齐.款齐 } : null,
      各段已冲: Object.fromEntries([...冲.每段].map(([id, n]) => [id, 元(n)])),
    };
  });
  return { 段们, 按币 };
}
