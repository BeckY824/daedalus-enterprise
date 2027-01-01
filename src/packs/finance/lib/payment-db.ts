/**
 * 企业版项目回款（2026-10-31，迁移 100）：一笔一行（回款时间、币种、金额都必填），项目上的「当前回款」= 按币种加起来，不换汇。
 * 只加、删，不改：记错了删掉重记。谁能动 = 能改这个项目（负责人、老板、主管，公海里的先领取），再看字段权限「商机金额」那组。
 * 记了一笔、传了合同附件，项目配了节点必填（「回款」「合同附件」）就按必填推一次。
 * 这里不管登录、不管开关，界面的写在 packs/finance/ui/projects/payment-actions.ts
 */
import { 记操作 } from "@/lib/pack-write/notice";
import { 标这些已读 } from "@/lib/enterprise/notice-settle"; import { 事务里读 } from "@/lib/pack-read"; import { 清积压 } from "@/packs/finance/lib/board/todo-notice";
import type { EntProjectPayment } from "@/generated/prisma";
import { 分段查 } from "@/lib/sql-chunk";
import { 包库 } from "@/lib/pack-db";
import { 查完再写 } from "@/lib/check-then-write";
import { beijingDay, beijingWallIso } from "@/lib/business-clock";
import { 记卡记号 } from "@/lib/enterprise/ai-card-once";
import { 回款额 } from "@/lib/enterprise/ai-card-after";
import { parseDateInput } from "@/lib/date-input";
import { 是币种, 币种名, 按币种合计, type 币种合计 } from "@/lib/currency";
import { 字段权限of, 改不了的话 } from "@/lib/biz-core/field-perm";
import { 客户状态自动, 跟着项目重算 } from "@/lib/enterprise/cust-status-auto-db";
import { 生效组织规则 } from "@/lib/project-core/org-rules-store";
import { 按必填推进, 带推进 } from "@/lib/project/db"; import { 能管项目 } from "@/lib/biz-core/project-can";
import { 权限组织 } from "@/lib/biz-core/org";
import { 结算开着 } from "@/lib/project-core/settle-switch";
import { 回款汇率开着 } from "@/lib/project-core/payment-fx-switch";
import { 回款汇率列of, 到账日变了重取, 日字, 空列, type 回款汇率列 } from "@/packs/finance/lib/payment-fx-db";
import { 回款汇率可改, 规整手填, 手填来源, 月日 } from "@/packs/finance/lib/payment-fx";
import { 能看合同 } from "@/lib/project/contracts-db";
import { 能填结算, 是系统管理员 } from "@/lib/biz-core/permissions";
import { 回款已确认, 已确认锁住话 } from "@/lib/project-core/proof-rules";
import { 财务能管回款 } from "@/packs/finance/lib/proof-db";
import { 凭证开着 } from "@/lib/project-core/proof-switch";
import { 刚有人改过话 } from "@/lib/project/contract-card";
import { 视图写拦 } from "@/lib/biz-core/view-as";
import { 看全部, 凭证写 } from "@/lib/team-scope";
import { 归份要看老单, 归份选法of, 认归份, 要选话 } from "@/packs/finance/lib/board/pay-part-db";
import { 回款附加, 重号话们, 通知到账, 通知删了到账 } from "@/packs/finance/lib/board/proof-extra";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";
import { 启用后登记, 启用时间 } from "@/packs/finance/lib/board/settings";
import type { 已退款 } from "@/packs/finance/lib/payment-pct";
import type { 归哪份 } from "@/packs/finance/lib/board/money";
import { 查同款回款, 同款话, type 同款回款 } from "@/packs/finance/lib/payment-dup";

const prisma = 包库("财务");

type 谁 = { id: string; role: string };

export type 回款 = {
  id: string; paidAt: string; currency: string; amount: number; userId: string | null; createdAt: string;
  /** 以下只在「财务管理」开着时才有（金额第二刀 C 单）；关着整组不出现 */
  fxRate?: number | null; fxRateDay?: string | null; fxSource?: string | null; fxManual?: boolean; fxManualReason?: string | null;
  confirmedById?: string | null; confirmedAt?: string | null;
  /** 只在财务板块开着、且填了才有 */
  receiptNo?: string; payerName?: string; /** 银行扣的手续费（同币种） */ bankFee?: number;
  /** 只在财务板块和财务确认（凭证开着）都开着时带：这笔经财务确认过没有 */
  财务看过?: boolean;
};
export type 回款提交 = { paidAt: string; currency: string; amount: number; /** 只有老单启用后又加了新的才用 */ part?: 归哪份; /** 财务板块开着才认（回单流水号、付款方，可空） */ receiptNo?: string; payerName?: string; /** 点过「照记」：已经看过的那几笔同款回款的 id（payment-dup.ts） */ 照记?: string[]; /** 取不到汇率时有手填权限的人一起交（T-1138） */ fxRate?: number; fxReason?: string };

/** 一笔最多记到这么大（防手滑多打几个 0 以外，也防 Float 失真） */
export const 单笔上限 = 1e12;

/** 规整一笔回款：日期 YYYY-MM-DD、币种认得、金额 > 0。不对回一句人话 */
export function 规整回款(x: unknown): { paidAt: Date; currency: string; amount: number } | { error: string } {
  const v = (x ?? {}) as Partial<回款提交>;
  const paidAt = parseDateInput(v.paidAt);
  if (!paidAt) return { error: "回款时间要选一天" };
  if (!是币种(v.currency)) return { error: "币种要选一个" };
  const amount = typeof v.amount === "number" ? v.amount : Number.NaN;
  if (!Number.isFinite(amount) || amount <= 0) return { error: "回款金额要大于 0" };
  if (amount > 单笔上限) return { error: "回款金额太大了，看看是不是多打了几个 0" };
  return { paidAt, currency: v.currency, amount: Math.round(amount * 100) / 100 };
}

/** 当前回款：按币种合计（金额大的币种排前） */
export function 当前回款(们: { currency: string; amount: number }[]): 币种合计[] {
  return 按币种合计(们, (r) => r.amount, (r) => r.currency);
}

export async function 列回款(projectId: string): Promise<回款[]> {
  return (await prisma.entProjectPayment.findMany({ where: { projectId }, orderBy: 回款序 })).map(await 回款转of());
}

/** 已确认的退款，项目页「当前回款」要减；财务板块关着不查、回空。不判身份，调用方先判 */
export async function 列已退(projectId: string): Promise<已退款[]> {
  if (!财务板块开着()) return [];
  return prisma.entRefund.findMany({ where: { projectId, status: "已确认" }, select: { paymentId: true, currency: true, amount: true } });
}

/** 一批项目的回款（核对表导出用）：和 列回款 同一个排序、同一个转法；不判身份，调用方先判 */
export async function 列回款们(projectIds: readonly string[]): Promise<Map<string, 回款[]>> {
  const 转 = await 回款转of();
  const 出 = new Map<string, 回款[]>();
  for (const r of await 分段查(projectIds, (段) => prisma.entProjectPayment.findMany({ where: { projectId: { in: 段 } }, orderBy: 回款序 }))) (出.get(r.projectId) ?? 出.set(r.projectId, []).get(r.projectId)!).push(转(r));
  return 出;
}

const 回款序 = [{ paidAt: "asc" as const }, { createdAt: "asc" as const }];
async function 回款转of() {
  const 开 = 结算开着();
  const 汇率开 = 回款汇率开着();
  const 板块 = 财务板块开着();
  const 要确认 = 板块 && 凭证开着();
  const 打开 = 要确认 ? await 启用时间() : null;
  return (r: EntProjectPayment): 回款 => ({
    id: r.id, paidAt: r.paidAt.toISOString(), currency: r.currency, amount: r.amount, userId: r.userId, createdAt: r.createdAt.toISOString(),
    ...(汇率开 ? { fxRate: r.fxRate, fxRateDay: r.fxRateDay, fxSource: r.fxSource, fxManual: r.fxManual, fxManualReason: r.fxManualReason } : {}),
    ...(开 ? { confirmedById: r.confirmedById, confirmedAt: r.confirmedAt?.toISOString() ?? null } : {}),
    ...(要确认 && (r.confirmedAt || 启用后登记(r.createdAt, 打开)) ? { 财务看过: !!r.confirmedAt } : {}), ...(板块 && r.receiptNo ? { receiptNo: r.receiptNo } : {}), ...(板块 && r.payerName ? { payerName: r.payerName } : {}), ...(板块 && r.bankFee ? { bankFee: r.bankFee } : {}),
  });
}

const 不在 = { ok: false as const, error: "这个项目已经不在了，刷新看看" };
const 管不了 = (p: { pooledAt: Date | null }) => ({ ok: false as const, error: p.pooledAt ? "这个项目在公海里，先领取再改" : "只有项目负责人、老板或主管能记回款" });

type 写结果 =
  | { ok: false; error: string; 缺汇率?: true }
  | { ok: true; name: string; customerId: string; 笔: { paidAt: Date; currency: string; amount: number }; 自动推到?: string[]; 汇率待补?: boolean; 归?: 归哪份 };

/** 取汇率用的「款到日」：优先用提交上来的 YYYY-MM-DD 原串，否则按业务时区把存的那天格式化 */
function 输入日(x: unknown, paidAt: Date): string {
  const v = (x as { paidAt?: unknown } | null)?.paidAt;
  return typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : 日字(paidAt);
}

/** 今天（北京日）的中间价还没公布，不是出错 */
const 还没公布 = (原因: string | undefined, 日: string, deps?: { now?: () => Date }) => 原因 === "not_yet" && 日 === beijingDay(deps?.now?.() ?? new Date());
const 还没公布话 = "今天的汇率还没公布，一般北京时间 9:15 以后";
const 取不到汇率话 = (币: string, 日: string, 原因?: string, deps?: { now?: () => Date }) => 还没公布(原因, 日, deps) ? 还没公布话 : `取不到 ${月日(日)}${币种名(币)}的汇率`;
const 缺汇率话 = (币: string, 日: string, 能手填: boolean, 原因?: string, deps?: { now?: () => Date }) => {
  const 请人 = `急的话请${凭证开着() ? "财务或系统管理员" : "系统管理员"}记这笔并手填汇率`;
  const 自己 = "到项目页回款卡手填汇率和原因后记这笔";
  // 过了 9:15（含）还取不到：可能只是晚了几分钟，也可能那天不公布（放假表没录的年份）。这行会留到隔天，写具体日期不写「今天」
  const 过点 = beijingWallIso(deps?.now?.() ?? new Date()).slice(11, 16) >= "09:15";
  return 还没公布(原因, 日, deps)
    ? `${过点 ? `${月日(日)}的汇率还没取到，过一会儿再试；一直取不到的话明天再记，到账日照实填${月日(日)}` : `${还没公布话}，公布后再记`}；这笔没有存。${能手填 ? `急用可${自己}` : 请人}`
    : `${取不到汇率话(币, 日)}，这笔没有存。请稍后再记一次；${能手填 ? `或${自己}` : 请人}`;
};

/** 记一笔回款 */
export async function 记回款(me: 谁, projectId: string, x: unknown, deps?: Parameters<typeof 回款汇率列of>[2]): Promise<写结果 & { id?: string; 提醒?: string; 同款?: 同款回款 }> {
  const org = await 权限组织();
  const 好 = 规整回款(x);
  if ("error" in 好) return { ok: false, error: 好.error };
  const 挡 = 改不了的话(await 字段权限of(me.id), ["商机金额"]);
  // 凭证没开：和以前一字不差，字段权限不让改就直接拒（财务名单那条路只在凭证开着时才有）
  if (挡 && !凭证开着()) return { ok: false, error: 挡 };
  const 规则 = await 生效组织规则();
  const 状态开 = await 客户状态自动();
  // 外币：款到日取汇率，在事务外取（取不到：财务板块开着时不让存（T-1138），关着时存成「汇率待补」）；关着财务管理 / 人民币：一句不多查
  const 汇率 = await 回款汇率列of(好.currency, 输入日(x, 好.paidAt), deps);
  const 老 = await 归份要看老单(String(projectId ?? ""));
  // 凭证写：财务名单里的人（只读管理员）经 财务能管回款 记回款时，只放回款 / 发票 / 附件三张表；能管项目的人走原来的路，不受影响
  const 结果 = await 凭证写(() => 查完再写(async (tx) => {
    const p = await 事务里读("财务", "项目", tx).project.findUnique({ where: { id: String(projectId ?? "") } });
    if (!p || p.deletedAt) return 不在;
    const 负责 = 能管项目(me, p, org);
    if (!负责 && !(await 财务能管回款(tx, me, org, p.id))) return 挡 ? { ok: false as const, error: 挡 } : 管不了(p);
    if (负责 && 挡) return { ok: false as const, error: 挡 };
    // 老单启用后又加了新的：两样都欠必须选，不替人猜；其它单不写这一列
    const 选法 = await 归份选法of(tx, p.id, 老);
    const 归 = 选法 ? 认归份((x as { part?: unknown }).part) ?? 选法.默认 : undefined;
    if (归 === null) return { ok: false as const, error: 要选话 };
    // 财务板块开着：缺汇率不许提交（T-1138，EV-164）；有手填权限的可以同时交汇率和原因
    let 手填: { rate: number; reason: string } | null = null;
    if (汇率.待补 && 财务板块开着()) {
      const 能手填 = (能填结算(me, org) || 是系统管理员(me, org)) && await 事务里读("财务", "项目", tx).projectMember.findMany({ where: { projectId: p.id, inviteStatus: "JOINED" }, select: { userId: true } }).then((m) => 能看合同(me, org, { ...p, 已加入: m.map((x) => x.userId) }));
      const 交 = x as { fxRate?: unknown; fxReason?: unknown };
      if (!能手填 || 交.fxRate === undefined) return { ok: false as const, error: 缺汇率话(好.currency, 输入日(x, 好.paidAt), 能手填, 汇率.原因, deps), 缺汇率: true as const };
      const 规整 = 规整手填(交.fxRate, 交.fxReason);
      if ("error" in 规整) return { ok: false as const, error: 规整.error, 缺汇率: true as const };
      手填 = 规整;
    }
    const 同款 = await 查同款回款(tx, me, org, p, 好, (x as { 照记?: unknown }).照记);
    if (同款) return { ok: false as const, error: 同款话(同款), 同款 };
    const r = await tx.entProjectPayment.create({ data: { projectId: p.id, ...好, userId: me.id, ...汇率.列, ...(手填 ? { fxRate: 手填.rate, fxSource: 手填来源, fxManual: true, fxManualReason: 手填.reason } : {}), ...(归 ? { part: 归 } : {}), ...回款附加(x) } });
    if (手填) await 记操作("财务", tx, { userId: me.id, userName: (me as { name?: string }).name ?? "", action: "payment-fx-manual", entity: "Project", entityId: p.id, summary: `手填了一笔回款的汇率：1 ${好.currency} = ${手填.rate} 元（${p.name}）`, detail: JSON.stringify({ 回款: r.id, 币种: 好.currency, 改后: { fxRate: 手填.rate }, 原因: 手填.reason }) });
    await 记卡记号(tx, me.id, { 记录: r.id, 客户: p.customerId, 项目: p.id, 种类: "回款", 额: 回款额(r) }); // AI 卡只落一次（T-1361）
    // 财务名单的人只记回款这一行，不替负责人推进节点
    const 推进 = 负责 ? await 按必填推进(tx, 规则, me, p.id) : [];
    if (推进.length) await 跟着项目重算(tx, 状态开, [p.customerId]);
    return { ok: true as const, id: r.id, name: p.name, customerId: p.customerId, 笔: 好, ...(归 ? { 归 } : {}), ...带推进(推进), ...(汇率.待补 && !手填 ? { 汇率待补: true } : {}) };
  }));
  if (!结果.ok || !结果.id) return 结果;
  await 通知到账(me.id, String(projectId), 结果.id);
  const 提醒 = (await 重号话们([结果.id])).get(结果.id);
  return { ...结果, ...(提醒 ? { 提醒 } : {}) };
}

/** 删一笔回款（记错了删掉重记）。删了不往回退节点 */
export async function 删回款(me: 谁, paymentId: string): Promise<写结果 & { projectId?: string }> {
  const org = await 权限组织();
  const 挡 = 改不了的话(await 字段权限of(me.id), ["商机金额"]);
  // 凭证没开：和以前一字不差，字段权限不让改就直接拒（财务名单那条路只在凭证开着时才有）
  if (挡 && !凭证开着()) return { ok: false, error: 挡 };
  const 果: 写结果 & { projectId?: string } = await 凭证写(() => 查完再写(async (tx) => {
    const r = await tx.entProjectPayment.findUnique({ where: { id: String(paymentId ?? "") }, include: { project: true } });
    if (!r) return { ok: false as const, error: "这笔回款已经不在了，刷新看看" };
    const p = r.project;
    if (p.deletedAt) return 不在;
    const 负责 = 能管项目(me, p, org);
    if (!负责 && !(await 财务能管回款(tx, me, org, p.id))) return 挡 ? { ok: false as const, error: 挡 } : 管不了(p);
    if (负责 && 挡) return { ok: false as const, error: 挡 };
    // 财务确认过的回款锁住（金额第二刀 B1）：先请系统管理员撤销确认。不看开关——确认过就是确认过；没确认过的行这一列是空，不影响老行为
    if (回款已确认(r)) return { ok: false as const, error: 已确认锁住话 };
    // 条件删：只有「还没确认」的行会被删；同时来一个确认和一个删，以库里先到的为准（后到的删不掉）
    if ((await tx.entProjectPayment.deleteMany({ where: { id: r.id, confirmedAt: null } })).count !== 1) return { ok: false as const, error: 已确认锁住话 };
    return { ok: true as const, projectId: p.id, name: p.name, customerId: p.customerId, 笔: { paidAt: r.paidAt, currency: r.currency, amount: r.amount } };
  }));
  if (果.ok) await 标这些已读({ 键: [`pay-confirm:${String(paymentId)}`] }).then(清积压).catch((e) => console.warn("[回款] 删后标已读没做成：", e));
  // 已经删成了，通知出错不能报成没删
  if (果.ok && 果.projectId) await 通知删了到账(me.id, 果.projectId, String(paymentId)).catch((e) => console.warn("[回款] 删了一笔的通知没发出：", e));
  return 果;
}

/** 传了一个合同附件、项目方案或验收报告（10-31；验收报告 11-08）：项目配了节点必填就按必填推一次。返回推到的节点（没推 = 空） */
export async function 合同附件后推进(me: 谁, projectId: string): Promise<string[]> {
  const org = await 权限组织();
  const 规则 = await 生效组织规则();
  const 状态开 = await 客户状态自动();
  return 查完再写(async (tx) => {
    const p = await 事务里读("财务", "项目", tx).project.findUnique({ where: { id: projectId }, select: { id: true, customerId: true, ownerId: true, pooledAt: true, deletedAt: true } });
    if (!p || p.deletedAt || !能管项目(me, p, org)) return [];
    const 推进 = await 按必填推进(tx, 规则, me, p.id);
    if (推进.length) await 跟着项目重算(tx, 状态开, [p.customerId]);
    return 推进;
  });
}

/**
 * 改一笔回款的到账日（金额第二刀 C 单；A 单起回款「只加删不改」，这是唯一允许改的一格，只给「财务管理」开着时用，关着拒）：
 * 非人民币、没手填过的按新日期重取汇率（取数在事务外，取不到：财务板块开着时不改，关着存成「汇率待补」）；手填过的保留手填；已确认的拒改。权限同记回款。
 * 目前没有界面入口（B 单确认流程接上时再决定放哪），服务端先备好。
 */
export async function 改回款到账日(me: 谁, paymentId: string, 新日: unknown, deps?: Parameters<typeof 到账日变了重取>[2]): Promise<写结果 & { projectId?: string; 汇率待补?: boolean }> {
  if (!回款汇率开着()) return { ok: false, error: "回款汇率没开，回款到账日不能改" };
  const 好 = 规整回款({ paidAt: 新日, currency: "CNY", amount: 1 });
  if ("error" in 好) return { ok: false, error: 好.error };
  const org = await 权限组织();
  const 挡 = 改不了的话(await 字段权限of(me.id), ["商机金额"]);
  if (挡) return { ok: false, error: 挡 };
  const 先 = await prisma.entProjectPayment.findUnique({ where: { id: String(paymentId ?? "") } });
  if (!先) return { ok: false, error: "这笔回款已经不在了，刷新看看" };
  const 锁 = 回款汇率可改({ ...先, confirmedAt: 先.confirmedAt });
  if (!锁.ok && 先.currency !== "CNY") return { ok: false, error: 锁.error };
  const 汇率 = await 到账日变了重取(先, 日字(好.paidAt), deps);
  if (汇率.待补 && 财务板块开着()) return { ok: false, error: `${取不到汇率话(先.currency, 日字(好.paidAt), 汇率.原因, deps)}，到账日没有改。请稍后再试` };
  return 查完再写(async (tx) => {
    const r = await tx.entProjectPayment.findUnique({ where: { id: 先.id }, include: { project: true } });
    if (!r) return { ok: false as const, error: "这笔回款已经不在了，刷新看看" };
    const p = r.project;
    if (p.deletedAt) return 不在;
    if (!能管项目(me, p, org)) return 管不了(p);
    const 再 = 回款汇率可改(r);
    if (!再.ok && r.currency !== "CNY") return { ok: false as const, error: 再.error };
    await tx.entProjectPayment.update({ where: { id: r.id }, data: { paidAt: 好.paidAt, ...汇率.列 } });
    return { ok: true as const, projectId: p.id, name: p.name, customerId: p.customerId, 笔: { paidAt: 好.paidAt, currency: r.currency, amount: r.amount }, 汇率待补: 汇率.待补 };
  });
}

/**
 * 财务照核对表改一笔回款的日期 / 金额 / 币种（T-0576；只给核对表导入调，页面上仍是删了重记）。身份同 财务能管回款；已确认的拒；不替负责人推进节点（同 记回款）。
 *   - 换了币种：旧汇率（含手填的）一律作废，按新币种重取，取不到标「汇率待补」；换成人民币 = 汇率各列清空。
 *   - 只换日期：手填的汇率留着，不是手填的按新日期重取。另填汇率 = 紧接着要手填一个，不联网取。
 */
export async function 核对改回款(me: 谁 & { name: string }, paymentId: string, 改: Partial<回款提交>, 选项: { 另填汇率?: boolean; deps?: Parameters<typeof 回款汇率列of>[2] } = {}): Promise<{ ok: true; projectId: string; 汇率待补: boolean } | { ok: false; error: string }> {
  if (!凭证开着()) return { ok: false, error: "「发票与回款凭证的财务确认」没打开，回款不能在这里改" };
  await 视图写拦("EntProjectPayment.update");
  const org = await 权限组织();
  const 先 = await 看全部(() => prisma.entProjectPayment.findUnique({ where: { id: paymentId } }));
  if (!先) return { ok: false, error: "这笔回款已经不在了，刷新看看" };
  const 好 = 规整回款({ paidAt: 改.paidAt ?? 先.paidAt.toISOString(), currency: 改.currency ?? 先.currency, amount: 改.amount ?? 先.amount });
  if ("error" in 好) return { ok: false, error: 好.error };
  const 换币 = 好.currency !== 先.currency, 换日 = 日字(好.paidAt) !== 日字(先.paidAt);
  let 汇: { 列: Partial<回款汇率列>; 待补: boolean; 原因?: string } = { 列: 换币 ? 空列 : {}, 待补: false };
  if (回款汇率开着() && 好.currency !== "CNY" && !选项.另填汇率 && (换币 || (换日 && !先.fxManual))) 汇 = await 回款汇率列of(好.currency, 日字(好.paidAt), 选项.deps);
  if (汇.待补 && 财务板块开着()) return { ok: false, error: `${取不到汇率话(好.currency, 日字(好.paidAt), 汇.原因, 选项.deps)}，这笔没有改。请稍后再导，或在核对表这一行填上汇率` };
  return 凭证写(() => 查完再写((tx) => 看全部(async () => {
    const r = await tx.entProjectPayment.findUnique({ where: { id: 先.id }, include: { project: { select: { id: true, name: true, deletedAt: true } } } });
    if (!r) return { ok: false as const, error: "这笔回款已经不在了，刷新看看" };
    if (r.project.deletedAt) return 不在;
    if (!(await 财务能管回款(tx, me, org, r.projectId))) return { ok: false as const, error: "只有财务或系统管理员能照核对表改回款" };
    if (回款已确认(r)) return { ok: false as const, error: 已确认锁住话 };
    const 数据 = { ...(改.paidAt !== undefined ? { paidAt: 好.paidAt } : {}), ...(改.currency !== undefined ? { currency: 好.currency } : {}), ...(改.amount !== undefined ? { amount: 好.amount } : {}), ...汇.列 };
    const 赢 = await tx.entProjectPayment.updateMany({ where: { id: r.id, paidAt: 先.paidAt, currency: 先.currency, amount: 先.amount, fxRate: 先.fxRate, fxManual: 先.fxManual, confirmedAt: null }, data: 数据 });
    if (赢.count !== 1) return { ok: false as const, error: 刚有人改过话 };
    const 要 = (x: { paidAt: Date; currency: string; amount: number; fxRate?: number | null }) => ({ paidAt: x.paidAt.toISOString(), currency: x.currency, amount: x.amount, fxRate: x.fxRate ?? null });
    await 记操作("财务", tx, { userId: me.id, userName: me.name, action: "recon-payment", entity: "Project", entityId: r.projectId, summary: `照核对表改了一笔回款（${r.project.name}）`, detail: JSON.stringify({ 回款: r.id, 改前: 要(r), 改后: 要({ ...r, ...数据 }) }) });
    return { ok: true as const, projectId: r.projectId, 汇率待补: 汇.待补 };
  })));
}
