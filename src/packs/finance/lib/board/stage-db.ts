/**
 * 付款阶段（T-1056 第二趟，方案「二之二」3–5）：存、应收变了自动调平、到账冲抵、事件算应收日、款齐。
 * 算钱全走 money.ts。总开关关着每个入口第一句就返回，一次库都不查。
 * 系统带出来的写（调平、冲抵、事件）跟在已经判过权限的动作后面：能办财务的人走 按身份写，其余走他自己平时的写权限。
 */
import { 读项目 } from "@/lib/pack-read";
import { 到卡, 付款阶段落点 } from "@/lib/project/proof-card";
import { 包库, type 包库型 } from "@/lib/pack-db"; const prisma = 包库("财务");
import { 查完再写 } from "@/lib/check-then-write";
import type { Prisma } from "@/generated/prisma";
import { 权限组织 } from "@/lib/enterprise/org";
import { 能办 } from "@/lib/enterprise/finance-people";
import { notify } from "@/lib/enterprise/notify";
import { 财务收件人们 } from "@/packs/finance/lib/board/recipients";
import { 财务收件 } from "@/packs/finance/lib/board/finance-send";
import type { 谁 } from "@/lib/enterprise/permissions";
import type { 组织 } from "@/lib/enterprise/org-core";
import { 是工作日, 下一天, 北京日 } from "@/lib/enterprise/cn-workday";
import { 是首款节点 } from "@/packs/finance/lib/finance-required";
import { 财务板块开着 } from "@/lib/project/finance-board/switch";
import { 按身份写, 按单办, 看不到项目话, 公海话 } from "@/packs/finance/lib/board/write";
import { 验收时刻, 现有验收日 } from "@/packs/finance/lib/board/accept-day";
import { 财务板块写, 看全部 } from "@/lib/team-scope";
import { 认回打码名, type 名字读 } from "@/lib/enterprise/name-restore";
import { 阶段触发们, 天数算法们 } from "@/lib/project/finance-board/states";
import { 分段写 } from "@/lib/sql-chunk";
import { 分, 元, 冲抵, 按底调到应收, 按减款前调到应收, 拆转抵, 原到账编号, type 币额, type 阶段 } from "@/packs/finance/lib/board/money";
import { 项目列, 读应收, 老单吗, 启用后, 换到账, 换退款, 读变更 } from "@/packs/finance/lib/board/stage-receivable";

export { 项目列, 老单吗, 两份欠款, 欠着, 换退款 } from "@/packs/finance/lib/board/stage-receivable";
import { 阶段话 } from "@/lib/project/finance-board/stage-words";
import type { 加回标记 } from "@/lib/pack-slots";
import { 是发货起算, 起算时刻, 读批次, 到齐的段, 段已收, 重算发货应收在 } from "@/packs/finance/lib/board/ship-due";
import { 冲抵串 } from "@/packs/finance/lib/board/alloc-seen";

export { 阶段话 };

export type 阶段操作人 = 谁 & { name: string };
type 错 = { ok: false; error: string };
export type { 加回标记 };
const 拒 = (error: string): 错 => ({ ok: false, error });
type Tx = 包库型<"财务">;

export const 段查 = (tx: Tx, projectId: string) => tx.entPaymentStage.findMany({ where: { projectId, voidedAt: null }, orderBy: [{ sort: "asc" }, { id: "asc" }] });
type 段行 = Awaited<ReturnType<typeof 段查>>[number];
/** 录的时候的金额；旧行没记，按现值 */
export const 底of = (s: 段行) => s.baseAmount ?? s.amount ?? 0;
export const 换段 = (s: 段行): 阶段 => ({ id: s.id, 序: s.sort, 金额分: 分(s.amount ?? 0), 币种: s.currency, 发货前要收: s.beforeShip, 质保金: s.retention });

/** 分份 = 老单有启用后那一份时，原来的段和新加的段、原来的钱和新加的钱各冲各的；没选过归哪份的到账算原来的，退款跟着原到账走 */
export async function 读钱(tx: Tx, projectId: string, 老: boolean) {
  const [到, 退, 读到, 汇] = await Promise.all([
    tx.entProjectPayment.findMany({ where: { projectId }, orderBy: [{ paidAt: "asc" }, { createdAt: "asc" }, { id: "asc" }] }),
    tx.entRefund.findMany({ where: { projectId } }),
    读应收(tx, projectId),
    tx.entProjectFx.findMany({ where: { projectId }, select: { currency: true, rate: true } }),
  ]);
  /** null = 平台单或没填应收，多收算不出 */
  const 应收 = 读到 && 读到 !== "平台单" && 读到.行们 ? { ...读到, 行们: 读到.行们 } : null;
  const 后 = 老 && 应收 ? await 启用后(tx, projectId, 应收) : null;
  // 记过「新加的」钱或开过「新加的」段就一直分着冲：补充协议作废、净增加回到 0 也不并（并了新加的钱会自动冲到原来的段）
  const 分份 = !!后 && (后.行们.length > 0 || 后.缺汇率.length > 0 || 到.some((r) => r.part === "新加的") || (await tx.entPaymentStage.count({ where: { projectId, voidedAt: null, part: "新加的" } })) > 0);
  const 原样 = { 到账们: 到.map(换到账), 退款们: 退.map(换退款) };
  return { ...(分份 ? 拆转抵(原样.到账们, 原样.退款们) : 原样), 分份, 缺汇率: 后?.缺汇率 ?? [], 后, 应收, 混: !!读到 && 读到 !== "平台单" && 读到.混, 赢单汇率: Object.fromEntries(汇.map((x) => [x.currency, x.rate])), 退行: 退 };
}
export type 钱 = Awaited<ReturnType<typeof 读钱>>;

/** EntPaymentStage.source：结算确认时系统开的追加款 */
export const 结算段 = "结算";
/** 调过的组（同一份同一币种里有一段现值和录的数不一样）：整组的比例都不显示，录的比例留着 */
export const 组键 = (part: string | null, 币: string) => `${part ?? ""}|${币}`;
export const 调过的组 = (段们: readonly 段行[]) => new Set(段们.filter((s) => 分(s.amount ?? 0) !== 分(底of(s))).map((s) => 组键(s.part, s.currency)));

/** 打开编辑时看到的段们长什么样：只认人能改的内容（到没到、应收日跟着事件走的不算）。调过的组比例本来就不显示，也不算进来 */
export function 段版本(段们: readonly 段行[]): string {
  const 调过 = 调过的组(段们);
  return JSON.stringify(段们.map((s) => [s.id, s.name, s.amount, 调过.has(组键(s.part, s.currency)) ? null : s.percent, s.currency, s.triggerEvent, s.days, s.dayKind, s.shipBatch, s.dueManual ? s.dueAt?.getTime() : null, s.retention, s.beforeShip]));
}

/** 段归哪份：part 空 = 原来的 */
export const 段归 = (s: { part: string | null }) => (s.part === "新加的" ? "新加的" as const : "原来的" as const);
/** 能互相冲的段和到账分组：不分份时就是全部一组 */
export const 分组 = (段们: readonly 段行[], x: 钱) => x.分份
  ? (["原来的", "新加的"] as const).map((归) => ({ 段们: 段们.filter((s) => 段归(s) === 归), 到账们: x.到账们.filter((p) => p.归 === 归) }))
  : [{ 段们: [...段们], 到账们: x.到账们 }];

/**
 * 从头重算自动冲抵，所以重复调用、重复确认都不会重复冲。财务手改的行（manual）原样留着；
 * 撤销确认的回款连手改的一起删；退款先冲预收，不够的从最后面的段往回扣
 */
export async function 重算冲抵(tx: Tx, projectId: string, 老: boolean): Promise<void> {
  const 段们 = await 段查(tx, projectId);
  const 钱 = await 读钱(tx, projectId, 老);
  const { 退款们 } = 钱;
  const 原 = await tx.entPaymentAlloc.findMany({ where: { projectId } });
  const 组们 = 分组(段们, 钱);
  // 手改的只认「确认过、和那一段同一组」的
  const 手 = 原.filter((a) => a.manual && 组们.some((g) => g.到账们.some((p) => p.id === a.paymentId && p.已确认) && g.段们.some((s) => s.id === a.stageId)));
  const 手改 = 手.map((a) => ({ paymentId: a.paymentId, stageId: a.stageId, 金额分: 分(a.amount) }));
  const 手的 = new Set(手.map((a) => a.paymentId));
  const 新: { paymentId: string; stageId: string; 分: number }[] = [];
  for (const { 段们, 到账们 } of 组们) for (const 币 of new Set(段们.map((s) => s.currency))) {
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
  for (const r of 新) await tx.entPaymentAlloc.create({ data: { projectId, paymentId: 原到账编号(r.paymentId), stageId: r.stageId, amount: 元(r.分) } });
}

// ---------------------------------------------------------------- 事件和应收日

/** 事件后第几天（北京日）：工作日按法定节假日和调休算 */
export function 算应收日(eventAt: Date, days: number | null, dayKind: string | null): Date {
  let d = 北京日(eventAt);
  for (let k = 0; k < (days ?? 0); ) { d = 下一天(d); if (dayKind !== "工作日" || 是工作日(d)) k++; }
  return new Date(`${d}T00:00:00+08:00`);
}

/** 有效发票：没作废、不是红字（金额为负） */
const 有效票 = (projectId: string) => ({ projectId, voidedAt: null, OR: [{ amount: null }, { amount: { gte: 0 } }] });

/** 存阶段时已经发生过的事件：签约看项目签约时间，开票看最早一张没作废的发票（发货、签收见 ship-due.ts），验收看 accept-day.ts 验收时刻 */
async function 已发生(tx: Tx, p: { id: string; signDate: Date | null }): Promise<Map<string, Date>> {
  const 出 = new Map<string, Date>();
  if (p.signDate) 出.set("签约", p.signDate);
  const 票 = await tx.entProjectInvoice.findFirst({ where: 有效票(p.id), orderBy: [{ invoiceDate: "asc" }, { createdAt: "asc" }], select: { invoiceDate: true, createdAt: true } });
  if (票) 出.set("开票", 票.invoiceDate ?? 票.createdAt);
  const 验 = await 验收时刻(tx, p.id);
  if (验) 出.set("验收", 验);
  return 出;
}

/** 这份减款之后还签过同币种的加款没有（同一毫秒算之后，偏严） */
export const 后来签过加款 = async (tx: Tx, c: { id: string; projectId: string; currency: string; createdAt: Date }) =>
  (await tx.entProjectContract.count({ where: { id: { not: c.id }, projectId: c.projectId, status: "生效", kind: "补充协议", currency: c.currency, amount: { gt: 0 }, createdAt: { gte: c.createdAt } } })) > 0;

// ---------------------------------------------------------------- 系统带出来的写

async function 带写<T>(me: 谁, projectId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const org = await 权限组织();
  // 都跟在认过权限的主动作后面：财务看不到这个项目也要跟着算
  return 能办("财务", me, org) ? 按单办(me, org, projectId, () => 查完再写((tx) => 看全部(() => fn(tx)))) : 查完再写(fn);
}
/** 主动作已经落库了：这里出错只记下，下一次调用会整单重算补上；补不回来的由 出错了 另外交代 */
async function 不连累<T>(fn: () => Promise<T>, 出错了?: () => Promise<void>): Promise<void> {
  try { await fn(); } catch (e) {
    console.error("[付款阶段] 跟着重算没成", e);
    await 出错了?.().catch(() => console.error("[付款阶段] 待核也没记上"));
  }
}
/** 减款撤掉 / 改小时调平出错、各段又没记减款前的数：下次重算不知道要加回，请财务核对（T-1112） */
async function 调平没成待核(projectId: string): Promise<void> {
  if (await prisma.entPaymentStage.count({ where: { projectId, preCutAmount: { not: null } } })) return;
  const p = await 读项目("财务").project.findUnique({ where: { id: projectId }, select: { name: true } });
  await notify(await 财务收件(await 权限组织(), await 财务收件人们(包库("财务")), projectId), { kind: "财务待办", title: `项目「${p?.name ?? ""}」付款阶段没调好`, body: "减款撤掉或改小后，付款阶段没有跟着调好，系统不会自己补。请财务核对各段金额和「发货前要收」。", link: 到卡(projectId, 付款阶段落点) });
}

/** 到账确认 / 撤销确认 / 退款确认以后调 */
export async function 重冲付款阶段(me: 谁, projectId: string): Promise<void> {
  if (!财务板块开着()) return;
  const 老 = await 老单吗(projectId);
  await 不连累(() => 带写(me, projectId, (tx) => 重算冲抵(tx, projectId, 老)));
}

/**
 * 应收变了（改合同生效、取消核定、结算确认 / 撤销）以后调：各段合计跟到新应收。每次从录的数重算：比录的少就从最后一段往前减，
 * 加回来恢复原样，超过的部分加在最后一个没收清的段上，都收清了就加一段「追加款」。没有付款阶段、没填金额、平台单什么都不做。
 * 老单原来那份只在结算超过原额时往上加，多的那部分仍算原来的钱（方案二之二-8：结算差额归历史）；结算时开的追加款减回 0 就作废
 * 有减款的单各段另记「减款前是多少」（preCutAmount），减款撤掉、改小照它还原，不靠下面两个标记（T-1112）。
 * 加回 / 后有加款 只给没有这份记录的旧减款（偏严）：加回 = 这次减款变小了，另开的追加款原来任一段勾了「发货前要收」就勾上；
 * 后有加款 = 这笔减款之后还签过加款，钱不往不勾的追加款上加，另开一段勾上的
 */
export async function 调平付款阶段(me: 谁, projectId: string, 选: 加回标记 = {}): Promise<void> {
  if (!财务板块开着()) return;
  const 老 = await 老单吗(projectId);
  await 不连累(() => 带写(me, projectId, async (tx) => {
    const 段们 = await 段查(tx, projectId);
    if (!段们.length) return;
    const r = await 读应收(tx, projectId);
    if (r === "平台单" || !r?.行们) return;
    if (r.合同全废) return 重算冲抵(tx, projectId, 老); // 合同全作废：各段照列，不减没；重签生效后再调
    const 后 = 老 ? await 启用后(tx, projectId, { ...r, 行们: r.行们 }) : null;
    if (后?.缺汇率.length) return 重算冲抵(tx, projectId, 老); // 算不准就不动各段
    // 老单分两份各调各的：原来的（补录历史）最多回到录的数（没补录全的不替人补）；新加的跟着启用后那一份加减。新单就一份
    const 份们 = 后
      ? [{ part: null, 段们: 段们.filter((s) => 段归(s) === "原来的"), 应收: 后.历史, 只减: true }, { part: "新加的", 段们: 段们.filter((s) => 段归(s) === "新加的"), 应收: 后.行们, 只减: false }]
      : [{ part: null, 段们, 应收: r.行们, 只减: false }];
    const 钱 = await 读钱(tx, projectId, 老);
    // 对照 = 当减款从没签过的应收，分法同上；没有合同记录的单没有减款
    const 控读 = r.来源 === "合同" ? await 读应收(tx, projectId, false, true) : null;
    const 控 = 控读 && 控读 !== "平台单" && 控读.来源 === "合同" && 控读.行们 ? { ...控读, 行们: 控读.行们 } : null;
    const 控后 = 老 && 控 ? await 启用后(tx, projectId, 控, true) : null;
    const 控应收 = (part: string | null) => (!控 ? null : !后 ? 控.行们 : part ? 控后!.行们 : 控后!.历史);
    let 序 = Math.max(...段们.map((s) => s.sort));
    const 结比 = 后 && r.来源 === "结算" ? await 原来结算前后(tx, projectId, r.行们[0].币种, 后.历史) : null;
    for (const 份 of 份们) {
      const 应收 = 份.应收, 到账们 = 钱.分份 ? 钱.到账们.filter((p) => p.归 === (份.part ?? "原来的")) : 钱.到账们;
      const 比 = 份.只减 && 份.段们.length ? 结比 : null;
      for (const 币 of new Set([...份.段们.map((s) => s.currency), ...(份.只减 ? (比 ? [比.币] : []) : [...应收, ...(控应收(份.part) ?? [])].map((r) => r.币种))])) {
        const 本 = 份.段们.filter((s) => s.currency === 币), 底 = 本.reduce((n, s) => n + 分(底of(s)), 0);
        const 应 = Math.max(0, 应收.find((r) => r.币种 === 币)?.分 ?? 0);
        // 结算把原来那份定成一种币：录的数几种币折在一起比，比结算前多的那部分加上去
        const 本底 = 比?.币 === 币 ? 比.底 : 底, 超 = 比?.币 === 币 ? Math.max(0, 应 - 比.前) : 0;
        const 目 = 份.只减 ? Math.min(本底, 应 - 超) + 超 : 应;
        const 现合 = 本.reduce((n, s) => n + 分(s.amount ?? 0), 0);
        const 控行 = 控应收(份.part), 控应 = Math.max(0, 控行?.find((x) => x.币种 === 币)?.分 ?? 0);
        const 控目 = 份.只减 ? Math.min(本底, 控应 - 超) + 超 : 控应;
        const 有减 = !!控 && r.减币们.has(币);
        // 走记录：段上记着减款前的数；或者有减款、而现在各段还盖得住减款前的应收（= 这笔减款还没减进来，现值就是减款前）。
        // 盖不住又没记录 = 减完才有记录这回事的旧单，走旧办法
        const 走记录 = !!控 && (本.some((s) => s.preCutAmount != null) || (有减 && 现合 >= 控目));
        const 写: { s: 段行; 数: number; 减前: number | null | undefined }[] = [];
        let 开: { 数: number; 减前: number | null; 勾: boolean } | null = null;
        if (走记录) {
          const 出 = 按减款前调到应收(本.map((s) => ({ ...换段(s), 底分: 分(底of(s)), 减前分: s.preCutAmount == null ? null : 分(s.preCutAmount) })), 目, 控目, 到账们, 钱.退款们);
          const 改 = new Map(出.段们.map((s) => [s.id, s.金额分]));
          for (const s of 本) 写.push({ s, 数: 改.get(s.id)!, 减前: 有减 ? 元(出.减前分.get(s.id)!) : null });
          // 现在是 0 的不开行（列表里不添 0 元段）：这块钱在上面各段的记录里缺着，减款撤掉时照老规矩补上
          if (出.新段?.金额分) 开 = { 数: 出.新段.金额分, 减前: 有减 ? 元(出.新段.减前分) : null, 勾: false };
        } else {
          if (现合 === 目) continue;
          const { 段们: 调后, 还要加 } = 按底调到应收(本.map((s) => ({ ...换段(s), 底分: 分(底of(s)) })), 目, 到账们, 钱.退款们);
          const 改 = new Map(调后.map((s) => [s.id, s.金额分]));
          // 老单「新加的」那份应收没超过从没减过的、自己又没有勾着的段：多出来的是减款后才签的加款，对照单上本来就不勾
          const 要勾 = !!选.加回 && !(份.part && 控 && 目 <= 控目 && !本.some((s) => s.beforeShip && !s.retention)) && 段们.some((s) => s.beforeShip && !s.retention);
          let 另 = 还要加;
          if (要勾 && 选.后有加款) for (const s of 本) {
            const 涨 = 改.get(s.id)! - 分(s.amount ?? 0);
            if (!分(底of(s)) && !s.beforeShip && 涨 > 0) { 改.set(s.id, 分(s.amount ?? 0)); 另 += 涨; }
          }
          for (const s of 本) 写.push({ s, 数: 改.get(s.id)!, 减前: undefined });
          if (另) 开 = { 数: 另, 减前: null, 勾: 要勾 };
        }
        if (开) await tx.entPaymentStage.create({ data: { projectId, sort: ++序, name: "追加款", amount: 元(开.数), baseAmount: 0, preCutAmount: 开.减前, currency: 币, beforeShip: 开.勾, part: 份.part, createdById: me.id, ...(r.来源 === "结算" ? { source: 结算段 } : {}) } });
        // 比例和录的数一起留着：调过的时候读的那头不显示，撤销结算回到原数就又回来了
        for (const { s, 数, 减前 } of 写) {
          if (数 === 分(s.amount ?? 0) && (减前 === undefined || 减前 === s.preCutAmount)) continue;
          await tx.entPaymentStage.updateMany({ where: { id: s.id, projectId }, data: { amount: 元(数), baseAmount: 底of(s), preCutAmount: 减前, updatedById: me.id, ...(s.source === 结算段 && !数 && !减前 ? { voidedAt: new Date() } : {}) } });
        }
      }
    }
    await 重算冲抵(tx, projectId, 老);
  }), 选.加回 ? () => 调平没成待核(projectId) : undefined);
}

/**
 * 老单原来那份，按结算币种比结算前后：前 = 结算前原来那份的应收，底 = 原来那几段录的数。
 * 几种币按赢单汇率折到结算币种；缺汇率回 null，照各币种自己算
 */
async function 原来结算前后(tx: Tx, projectId: string, 结币: string, 后史: readonly 币额[]): Promise<{ 币: string; 前: number; 底: number } | null> {
  const 前应 = await 读应收(tx, projectId, true);
  if (!后史.length || !前应 || 前应 === "平台单" || !前应.行们) return null;
  const [前, 段们, 汇] = await Promise.all([
    启用后(tx, projectId, { ...前应, 行们: 前应.行们 }),
    段查(tx, projectId),
    tx.entProjectFx.findMany({ where: { projectId }, select: { currency: true, rate: true } }),
  ]);
  const 率 = (币: string) => (币 === "CNY" ? 1 : 汇.find((x) => x.currency === 币)?.rate || 0);
  const 折 = (行们: readonly 币额[]) => {
    if (行们.every((r) => r.币种 === 结币 || !r.分)) return 行们.reduce((n, r) => n + (r.币种 === 结币 ? r.分 : 0), 0);
    if (!率(结币) || 行们.some((r) => r.分 && !率(r.币种))) return null;
    return Math.round(行们.reduce((n, r) => n + r.分 * 率(r.币种), 0) / 率(结币));
  };
  const 前数 = 折(前.历史), 底数 = 折(段们.filter((s) => 段归(s) === "原来的").map((s) => ({ 币种: s.currency, 分: 分(底of(s)) })));
  return 前数 == null || 底数 == null ? null : { 币: 结币, 前: 前数, 底: 底数 };
}

// ---------------------------------------------------------------- 结算前的快照

type 快照 = {
  确认时刻: number;
  指纹: string;
  段: { id: string; sort: number; amount: number | null; baseAmount: number | null; percent: number | null; beforeShip: boolean; retention: boolean; part: string | null; currency: string }[];
  手改: { paymentId: string; stageId: string; amount: number; updatedById: string | null; 款: string }[];
  /** 因这次结算确认作废的退款单 */
  作废单: string[];
  阶段改过?: boolean;
};
export type 结算前 = Pick<快照, "指纹" | "段" | "手改">;

/** 合同这头变没变：不算结算的应收，加打开以后生效的各次变更 */
async function 合同指纹(tx: Tx, projectId: string): Promise<string> {
  const [r, 变] = await Promise.all([读应收(tx, projectId, true), 读变更(tx, projectId)]);
  const 排 = (行们: readonly 币额[] | null) => (行们 ?? []).map((x) => `${x.币种}:${x.分}`).sort();
  return JSON.stringify(r === "平台单" || !r ? r : [r.来源, 排(r.行们), 排(变.变更们)]);
}
/** 回款确认过、转抵过没变：变了的手改冲法已经不作数 */
const 款记号 = (r: { confirmedAt: Date | null; offsetAmount: number | null }) => `${r.confirmedAt?.getTime() ?? 0}|${r.offsetAmount ?? 0}`;

/** 结算确认的同一事务里、改状态之前调 */
export async function 结算前照一份(tx: Tx, projectId: string): Promise<结算前> {
  const [段们, 手, 款, 指纹] = await Promise.all([
    段查(tx, projectId),
    tx.entPaymentAlloc.findMany({ where: { projectId, manual: true } }),
    tx.entProjectPayment.findMany({ where: { projectId }, select: { id: true, confirmedAt: true, offsetAmount: true } }),
    合同指纹(tx, projectId),
  ]);
  return {
    指纹,
    段: 段们.map((s) => ({ id: s.id, sort: s.sort, amount: s.amount, baseAmount: s.baseAmount, percent: s.percent, beforeShip: s.beforeShip, retention: s.retention, part: s.part, currency: s.currency })),
    手改: 手.flatMap((a) => { const p = 款.find((x) => x.id === a.paymentId); return p ? [{ paymentId: a.paymentId, stageId: a.stageId, amount: a.amount, updatedById: a.updatedById, 款: 款记号(p) }] : []; }),
  };
}

const 读快照 = async (tx: Tx, projectId: string): Promise<快照 | null> => {
  const f = await tx.entProjectFinance.findUnique({ where: { projectId }, select: { settleSnapshot: true } });
  return f?.settleSnapshot ? (JSON.parse(f.settleSnapshot) as 快照) : null;
};
/** 财务业务角色写不了财务板块的表：身份各入口已判过，这里只放开这一单 */
const 写快照 = (tx: Tx, projectId: string, 值: 快照 | null) => 财务板块写("财务", [projectId], async () => {
  const settleSnapshot = 值 && JSON.stringify(值);
  if (settleSnapshot) await tx.entProjectFinance.upsert({ where: { projectId }, create: { projectId, settleSnapshot }, update: { settleSnapshot } });
  else await tx.entProjectFinance.updateMany({ where: { projectId }, data: { settleSnapshot } });
});

/** 结算确认的同一事务里调。没有付款阶段、也没有作废退款单的单不留记录 */
export const 存结算快照 = (tx: Tx, projectId: string, 前: 结算前, 确认时刻: Date, 作废单: string[]) =>
  写快照(tx, projectId, 前.段.length || 作废单.length ? { ...前, 确认时刻: 确认时刻.getTime(), 作废单 } : null);

/**
 * 撤销结算确认的同一事务里调（项目状态已经改回待确认）。合同和付款阶段结算后没动过：各段照快照写回、结算时开的段作废、按现在的到账重新冲。
 * 写回 = false 时由调用方走调平重算；改过 = 快照在但合同或阶段变过。没有快照（老的结算记录）= 照旧重算
 */
export async function 还原结算前(tx: Tx, me: 谁, projectId: string, 老: boolean, 确认时刻: number, 现在: Date): Promise<{ 写回: boolean; 改过: boolean; 作废单: string[] }> {
  const 照 = await 读快照(tx, projectId);
  if (!照) return { 写回: false, 改过: false, 作废单: [] };
  await 写快照(tx, projectId, null);
  if (照.确认时刻 !== 确认时刻) return { 写回: false, 改过: false, 作废单: [] };
  const { 作废单 } = 照;
  if (!照.段.length) return { 写回: false, 改过: false, 作废单 };
  if (照.阶段改过 || 照.指纹 !== (await 合同指纹(tx, projectId))) return { 写回: false, 改过: true, 作废单 };
  await 财务板块写("财务", [projectId], async () => {
    const 开的 = (await 段查(tx, projectId)).filter((s) => s.source === 结算段 && !照.段.some((x) => x.id === s.id)).map((s) => s.id);
    if (开的.length) await 分段写(开的, (段) => tx.entPaymentStage.updateMany({ where: { id: { in: 段 }, projectId }, data: { voidedAt: 现在, updatedById: me.id } }));
    for (const { id, ...data } of 照.段) await tx.entPaymentStage.updateMany({ where: { id, projectId }, data: { ...data, voidedAt: null, updatedById: me.id } });
    const 款 = await tx.entProjectPayment.findMany({ where: { projectId, confirmedAt: { not: null } }, select: { id: true, confirmedAt: true, offsetAmount: true } });
    // 结算后又手改过的、回款撤过确认或转抵过的，按现在的来
    const 现手 = new Set((await tx.entPaymentAlloc.findMany({ where: { projectId, manual: true }, select: { paymentId: true } })).map((a) => a.paymentId));
    for (const { 款: 记号, ...a } of 照.手改) {
      const p = 款.find((x) => x.id === a.paymentId);
      if (!p || 款记号(p) !== 记号 || 现手.has(a.paymentId)) continue;
      await tx.entPaymentAlloc.deleteMany({ where: { projectId, paymentId: a.paymentId, stageId: a.stageId } });
      await tx.entPaymentAlloc.create({ data: { projectId, ...a, manual: true } });
    }
    await 重算冲抵(tx, projectId, 老);
  });
  return { 写回: true, 改过: false, 作废单 };
}

/** 按冲在段上的到账分：全 = 收齐了，部分 = 收了一些；没到账的不在里面 */
async function 到账情况(tx: Tx, projectId: string, 段们: readonly 段行[]): Promise<Map<string, "全" | "部分">> {
  const 收 = await 段已收(tx, projectId);
  return new Map(段们.filter((s) => (收.get(s.id) ?? 0) > 0).map((s) => [s.id, 分(s.amount ?? 0) > 0 && 收.get(s.id)! >= 分(s.amount ?? 0) ? "全" : "部分"]));
}

export async function 重算发货应收(me: 谁, projectId: string): Promise<void> {
  if (财务板块开着()) await 不连累(() => 带写(me, projectId, (tx) => 重算发货应收在(tx, projectId)));
}

/** 事件发生（验收、签约、开票）以后调：还没记过这个事件的段写 eventAt，没手填过应收日的跟着算出来 */
export async function 记阶段事件(me: 谁, projectId: string, 事件: (typeof 阶段触发们)[number], 时刻: Date): Promise<void> {
  if (!财务板块开着()) return;
  await 不连累(() => 带写(me, projectId, (tx) => 记阶段事件在(tx, projectId, 事件, 时刻)));
}

/** 同上，写进调用方自己那笔事务（用调用方的写权限） */
export async function 记阶段事件在(tx: Tx, projectId: string, 事件: (typeof 阶段触发们)[number], 时刻: Date): Promise<void> {
  if (!财务板块开着()) return;
  const 段们 = await 段查(tx, projectId);
  // 验收还有一件事：部分到账的段清不掉，记的那天已经作废的，挪到现在这天（剩下的还要催）
  const 情况 = 事件 === "验收" ? await 到账情况(tx, projectId, 段们) : null;
  const 作数 = 情况 ? await 现有验收日(tx, projectId) : null;
  for (const s of 段们) {
    if (s.triggerEvent !== 事件) continue;
    if (s.eventAt && !(情况?.get(s.id) === "部分" && !s.dueManual && !作数!.has(北京日(s.eventAt)))) continue;
    await tx.entPaymentStage.updateMany({ where: { id: s.id, projectId }, data: { eventAt: 时刻, ...(s.dueManual ? {} : { dueAt: 算应收日(时刻, s.days, s.dayKind) }) } });
  }
}

/** 误勾「验收通过」又取消：那次记出来的应收日清掉（事件时刻是勾的时刻，改过日期的是填的那天），催款跟着停。人手改过应收日的、到账已经冲在上面的不动 */
export async function 撤验收事件在(tx: Tx, projectId: string, 勾于: Date | null, 填的: Date | null = null): Promise<void> {
  if (!财务板块开着()) return;
  const 记过 = new Set([勾于, 填的].filter((x): x is Date => !!x).map((x) => 北京日(x)));
  const 清 = (await tx.entPaymentStage.findMany({ where: { projectId, triggerEvent: "验收", eventAt: { not: null }, dueManual: false, allocs: { none: {} } }, select: { id: true, eventAt: true } }))
    .filter((s) => 记过.has(北京日(s.eventAt!))).map((s) => s.id);
  if (清.length) await 分段写(清, (段) => tx.entPaymentStage.updateMany({ where: { id: { in: 段 }, projectId }, data: { eventAt: null, dueAt: null } }));
  // 还有验收报告的，验收这件事仍然有
  const 仍 = await 验收时刻(tx, projectId);
  if (仍) await 记阶段事件在(tx, projectId, "验收", 仍);
}

/** 验收这件事整个没有了（唯一的报告删掉、又没勾）：记出来的应收日清掉。手填过应收日的、到账已经冲在上面的不动 */
export async function 清验收事件在(tx: Tx, projectId: string): Promise<void> {
  if (!财务板块开着()) return;
  await tx.entPaymentStage.updateMany({ where: { projectId, triggerEvent: "验收", eventAt: { not: null }, dueManual: false, allocs: { none: {} } }, data: { eventAt: null, dueAt: null } });
}

/** 改验收日期以后：验收起算的段按新的一天重算（记过事件的也改）。手填过的应收日不动。只 = 按段上原来的时刻挑着挪（附件动了引起的，全额到账的段不挪；人改日期不传 只） */
export async function 重算验收事件在(tx: Tx, projectId: string, 时刻: Date, 只?: (原: Date | null) => boolean): Promise<void> {
  const 段们 = await 段查(tx, projectId);
  const 情况 = 只 ? await 到账情况(tx, projectId, 段们) : null;
  for (const s of 段们) {
    if (s.triggerEvent !== "验收" || (只 && (情况!.get(s.id) === "全" || !只(s.eventAt)))) continue;
    await tx.entPaymentStage.updateMany({ where: { id: s.id, projectId }, data: { eventAt: 时刻, ...(s.dueManual ? {} : { dueAt: 算应收日(时刻, s.days, s.dayKind) }) } });
  }
}

/** 发票作废以后调：由开票起算的段，按剩下最早一张有效发票重算；一张都没有就清掉。手填过的应收日不动 */
export async function 重算开票事件(me: 谁, projectId: string): Promise<void> {
  if (!财务板块开着()) return;
  await 不连累(() => 带写(me, projectId, async (tx) => {
    const 票 = await tx.entProjectInvoice.findFirst({ where: 有效票(projectId), orderBy: [{ invoiceDate: "asc" }, { createdAt: "asc" }], select: { invoiceDate: true, createdAt: true } });
    const 时刻 = 票 ? 票.invoiceDate ?? 票.createdAt : null;
    for (const s of await 段查(tx, projectId)) {
      if (s.triggerEvent !== "开票" || !s.eventAt) continue;
      await tx.entPaymentStage.updateMany({ where: { id: s.id, projectId }, data: { eventAt: 时刻, ...(s.dueManual ? {} : { dueAt: 时刻 ? 算应收日(时刻, s.days, s.dayKind) : null }) } });
    }
  }));
}

/** 传验收报告：附件这一笔和记「验收」事件同一事务。成了 回 false（没写上）就不记 */
export async function 带验收事件<T>(projectId: string, 时刻: Date, 写: (db: Pick<typeof prisma, "attachment">) => Promise<T>, 成了: (r: T) => boolean = () => true): Promise<T> {
  if (!财务板块开着()) return 写(prisma);
  return 查完再写(async (tx) => {
    const r = await 写(tx);
    if (成了(r)) await 记阶段事件在(tx, projectId, "验收", (await 验收时刻(tx, projectId)) ?? 时刻);
    return r;
  });
}

/** 项目上的签约日期写过以后调；没填就什么都不做 */
export async function 记签约事件(me: 谁, projectId: string): Promise<void> {
  if (!财务板块开着()) return;
  const p = await 读项目("财务").project.findUnique({ where: { id: projectId }, select: { signDate: true } });
  if (p?.signDate) await 记阶段事件(me, projectId, "签约", p.signDate);
}

// ---------------------------------------------------------------- 存

/** 一行 = 一段。dueDate 是手填的应收日（YYYY-MM-DD），不填就按事件算 */
export type 阶段输入 = {
  id?: string; name: string; percent?: number | null; amount?: number | null; currency?: string;
  triggerEvent?: string | null; days?: number | null; dayKind?: string | null; dueDate?: string | null; shipBatch?: number | null;
  retention?: boolean; beforeShip?: boolean;
};

export const 能改 = (me: 谁, org: 组织 | null, p: { ownerId: string; pooledAt: Date | null }) => 能办("财务", me, org) || (!p.pooledAt && p.ownerId === me.id);
const 钱话 = (n: number, 币: string) => `${元(n).toLocaleString("zh-CN", { maximumFractionDigits: 2 })} ${币}`;

/** 段名是页面默认填的打码名时认回原名（T-1099） */
async function 认段名(projectId: string, 行们: readonly 阶段输入[]): Promise<{ ok: true; 行们: readonly 阶段输入[] } | 错> {
  const 认 = await 看全部(async () => {
    const p = await 读项目("财务").project.findUnique({ where: { id: projectId }, select: { customerId: true } });
    if (!p) return null; // 项目没了：后面照常拒
    const 旧 = await prisma.entPaymentStage.findMany({ where: { projectId }, select: { name: true } });
    return 认回打码名(prisma as unknown as 名字读, p.customerId, 旧.map((s) => s.name), 行们.map((x) => x.name ?? ""));
  });
  if (!认) return { ok: true, 行们 };
  return 认.ok ? { ok: true, 行们: 行们.map((x, i) => (x.name == null ? x : { ...x, name: 认.值[i] })) } : 拒(认.error);
}

/** 整单一起存（行的顺序就是先后）；没传回来的旧段打作废记号。各段合计必须等于应收；老单只对「启用后」那一份（新加的段）校验，没有这部分的不校验 */
export async function 存付款阶段(me: 阶段操作人, projectId: string, 行们: readonly 阶段输入[], 选: { 原因?: string; 现在?: Date; 版?: string } = {}): Promise<{ ok: true } | 错> {
  if (!财务板块开着()) return 拒(阶段话.关着);
  const org = await 权限组织(), 现在 = 选.现在 ?? new Date(), 原因 = (选.原因 ?? "").trim().slice(0, 200);
  const 老 = await 老单吗(String(projectId ?? ""));
  const 认 = await 认段名(String(projectId ?? ""), 行们);
  if (!认.ok) return 认;
  行们 = 认.行们;
  const 跑 = () => 查完再写(async (tx): Promise<{ ok: true } | 错> => {
    const p = await tx.project.findUnique({ where: { id: String(projectId ?? "") }, select: 项目列 });
    if (!p || p.deletedAt) return 拒(看不到项目话);
    if (!能改(me, org, p)) return 拒(阶段话.不能改);
    if (p.pooledAt) return 拒(公海话);
    const r = await 读应收(tx, p.id);
    if (r === "平台单") return 拒(阶段话.平台单);
    if (r?.混) return 拒(阶段话.减款混币);
    const 后 = 老 && r ? await 启用后(tx, p.id, r) : null;
    if (后?.缺汇率.length) return 拒(阶段话.缺汇率(后.缺汇率.join("、")));
    if (!r?.行们 && !(老 && !行们.length)) return 拒(阶段话.没应收);
    const 校验 = !老 || !!后?.行们.length;
    const 应收 = (后?.行们.length ? 后.行们 : r?.行们) ?? [];
    const 旧 = await 段查(tx, p.id), 旧表 = new Map(旧.map((s) => [s.id, s]));
    if (选.版 != null && 选.版 !== 段版本(旧)) return 拒(阶段话.有人改过);
    // 段归哪份存下来就不变；新开的段：老单有启用后那一份时算新加的
    const 分份 = 老 && !!后?.行们.length, 归of = (id?: string) => (id ? 旧表.get(id)?.part ?? null : 分份 ? "新加的" : null);
    const 好: { 币: string; 分: number; 行: 阶段输入 }[] = [];
    for (const x of 行们) {
      const 原段 = 分份 && x.id && 归of(x.id) !== "新加的" ? 旧表.get(x.id) : null; // 原来那份的段：只给比例的不按新应收重算
      const 币 = x.currency || 原段?.currency || (应收.find((r) => r.分 > 0) ?? 应收[0])?.币种 || p.currency, 全 = 应收.find((r) => r.币种 === 币)?.分 ?? 0;
      const 数 = x.amount != null ? 分(x.amount) : 原段 ? 分(原段.amount ?? 0) : x.percent != null ? Math.round((全 * x.percent) / 100) : NaN;
      if (!x.name?.trim() || !Number.isFinite(数) || 数 < 0 || (x.id && !旧表.has(x.id)) || (x.triggerEvent && !(阶段触发们 as readonly string[]).includes(x.triggerEvent)) || (x.dayKind && !(天数算法们 as readonly string[]).includes(x.dayKind)) || (x.days != null && (!Number.isInteger(x.days) || x.days < 0 || x.days > 3650)) || (x.dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(x.dueDate)) || (x.shipBatch != null && (!Number.isInteger(x.shipBatch) || x.shipBatch < 1 || x.shipBatch > 999))) return 拒(阶段话.每段);
      好.push({ 币, 分: 数, 行: x });
    }
    const 要核 = 好.filter((h) => !分份 || 归of(h.行.id) === "新加的");
    for (const 币 of 校验 ? new Set([...应收.map((r) => r.币种), ...要核.map((h) => h.币)]) : []) {
      const 本 = 要核.filter((h) => h.币 === 币), 全 = 应收.find((r) => r.币种 === 币)?.分 ?? 0;
      // 全按比例且合计 100%：四舍五入的零头归最后一段
      if (本.length && 本.every((h) => h.行.amount == null) && Math.round(本.reduce((n, h) => n + h.行.percent!, 0) * 100) === 100_00) 本[本.length - 1].分 += 全 - 本.reduce((n, h) => n + h.分, 0);
      const 和 = 本.reduce((n, h) => n + h.分, 0);
      // 多出来又有新开的段：多半是想补录原来的那部分，把为什么不行写给人看
      const 为什么 = 分份 && 和 > 全 && 本.some((h) => !h.行.id) ? `。${阶段话.原来不能补录}` : "";
      if (和 !== 全) return 拒(`各段合计 ${钱话(和, 币)}，应收 ${钱话(全, 币)}，${和 < 全 ? "还差" : "多了"} ${钱话(Math.abs(全 - 和), 币)}${为什么}`);
    }
    const 签完 = p.phase === "订单" || 是首款节点(p.node);
    const 发生 = await 已发生(tx, p), 批们 = await 读批次(tx, p.id), 到齐 = await 到齐的段(tx, p.id, 旧), 冲过 = new Set((await tx.entPaymentAlloc.findMany({ where: { projectId: p.id }, select: { stageId: true } })).map((a) => a.stageId));
    const 写: { id?: string; data: Omit<Prisma.EntPaymentStageUncheckedCreateInput, "projectId">; 延?: { delayedFrom: Date | null; delayReason: string } }[] = [];
    // 同一份同一币种的金额一个没动（只改名字、日期）= 录的数留着；动了 = 这一组按现在填的重新记
    const 动过 = new Set<string>(), 调过 = 调过的组(旧);
    for (const h of 好) if (h.分 && !(h.行.id && 旧表.get(h.行.id)!.currency === h.币 && 分(旧表.get(h.行.id)!.amount ?? 0) === h.分)) 动过.add(组键(归of(h.行.id), h.币));
    for (const s of 旧) if (分(s.amount ?? 0) && !好.some((h) => h.行.id === s.id)) 动过.add(组键(s.part, s.currency));
    // 记着减款前数的段删掉了，这一组的记录就不全了，一起清掉
    const 记录断 = new Set(旧.filter((s) => s.preCutAmount != null && !好.some((h) => h.行.id === s.id)).map((s) => 组键(s.part, s.currency)));
    for (const [i, { 币, 分: 数, 行: x }] of 好.entries()) {
      const 前 = x.id ? 旧表.get(x.id)! : null;
      const baseAmount = 前 && !动过.has(组键(归of(x.id), 币)) ? 底of(前) : 元(数);
      const 清记录 = !前 || 动过.has(组键(归of(x.id), 币)) || 记录断.has(组键(归of(x.id), 币));
      const triggerEvent = x.triggerEvent || null, days = x.days ?? null, dayKind = x.dayKind || null;
      const shipBatch = 是发货起算(triggerEvent) ? x.shipBatch ?? null : null, 同起算 = !!前 && 前.triggerEvent === triggerEvent && 前.shipBatch === shipBatch;
      const eventAt = 是发货起算(triggerEvent) ? (同起算 && 到齐.has(前!.id) ? 前!.eventAt : 起算时刻(批们, triggerEvent, shipBatch) ?? (同起算 && 冲过.has(前!.id) ? 前!.eventAt : null)) : 前 && 前.triggerEvent === triggerEvent ? 前.eventAt ?? 发生.get(triggerEvent ?? "") ?? null : 发生.get(triggerEvent ?? "") ?? null;
      const dueAt = x.dueDate ? new Date(`${x.dueDate}T00:00:00+08:00`) : eventAt ? 算应收日(eventAt, days, dayKind) : null;
      const 改了日期 = !!前 && (前.triggerEvent !== triggerEvent || 前.days !== days || 前.dayKind !== dayKind || 前.shipBatch !== shipBatch || (前.dueManual || !!x.dueDate) && 前.dueAt?.getTime() !== dueAt?.getTime());
      if (改了日期 && 签完 && !原因) return 拒(阶段话.要原因);
      写.push({
        id: x.id,
        // 调过的段页面拿到的比例是空的，只改名字、日期再存回来：录的比例不丢
        data: { sort: i + 1, name: x.name.trim(), percent: x.amount == null ? x.percent ?? null : 前 && !动过.has(组键(归of(x.id), 币)) && 调过.has(组键(归of(x.id), 币)) ? 前.percent : null, amount: 元(数), baseAmount, ...(清记录 ? { preCutAmount: null } : {}), currency: 币, part: 归of(x.id), triggerEvent, days, dayKind, shipBatch, eventAt, dueAt, dueManual: !!x.dueDate, retention: !!x.retention, beforeShip: !!x.beforeShip, updatedById: me.id },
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
    const 形 = (s: { currency?: string | null; amount?: number | null; percent?: number | null; beforeShip?: boolean; retention?: boolean; part?: string | null }) => [s.currency, 分(s.amount ?? 0), s.percent ?? null, !!s.beforeShip, !!s.retention, s.part ?? null];
    const 照 = await 读快照(tx, p.id);
    if (照 && JSON.stringify(旧.map((s) => [s.id, ...形(s)])) !== JSON.stringify(写.map((w) => [w.id, ...形(w.data)]))) await 写快照(tx, p.id, { ...照, 阶段改过: true });
    await 重算冲抵(tx, p.id, 老);
    // 日志全员可能看到，不写金额
    await tx.auditLog.create({ data: { userId: me.id, userName: me.name, action: "payment-stage-save", entity: "Project", entityId: p.id, at: 现在, summary: `改了付款阶段（${p.name}）${原因 ? `，原因：${原因}` : ""}`, detail: JSON.stringify({ 段数: 写.length, 原因: 原因 || null, 改期: 写.filter((w) => w.延).map((w) => ({ 段: w.id, 原应收日: w.延!.delayedFrom?.toISOString() ?? null, 现应收日: (w.data.dueAt as Date | null)?.toISOString() ?? null })) }) } });
    return { ok: true };
  });
  return 能办("财务", me, org) ? 按身份写("财务", me, org, 跑, [String(projectId ?? "")]) : 跑();
}

// ---------------------------------------------------------------- 财务改冲哪段

/** 财务指定一笔已确认回款冲哪几段；传空 = 交回自动冲抵。没分完的算预收。看到 = 打开框时的 冲抵串，库里变过就拒 */
export async function 改冲抵(me: 阶段操作人, paymentId: string, 分法: readonly { stageId: string; amount: number }[], 现在: Date = new Date(), 看到?: string): Promise<{ ok: true } | 错> {
  if (!财务板块开着()) return 拒(阶段话.关着);
  const org = await 权限组织();
  if (!能办("财务", me, org)) return 拒(阶段话.只财务冲);
  const r = await prisma.entProjectPayment.findUnique({ where: { id: String(paymentId ?? "") }, select: { projectId: true } });
  if (!r) return 拒(阶段话.到账没确认);
  const 老 = await 老单吗(r.projectId);
  return 按身份写("财务", me, org, () => 查完再写(async (tx): Promise<{ ok: true } | 错> => {
    const 款 = await tx.entProjectPayment.findUnique({ where: { id: paymentId }, select: { amount: true, currency: true, confirmedAt: true, project: { select: 项目列 } } });
    if (!款 || 款.project.deletedAt) return 拒(看不到项目话);
    if (款.project.pooledAt) return 拒(公海话);
    if (!款.confirmedAt) return 拒(阶段话.到账没确认);
    if (看到 != null && 看到 !== 冲抵串(await tx.entPaymentAlloc.findMany({ where: { paymentId, projectId: r.projectId } }))) return 拒(阶段话.冲抵改过);
    const 段们 = await 段查(tx, r.projectId), 别 = await tx.entPaymentAlloc.findMany({ where: { projectId: r.projectId, manual: true, paymentId: { not: paymentId } } });
    let 共 = 0;
    for (const x of 分法) {
      const s = 段们.find((y) => y.id === x.stageId);
      if (!s || s.currency !== 款.currency || 分法.filter((y) => y.stageId === x.stageId).length > 1) return 拒(阶段话.段不对);
      const 数 = 分(x.amount), 已 = 别.filter((a) => a.stageId === s.id).reduce((n, a) => n + 分(a.amount), 0);
      if (!(数 > 0) || 已 + 数 > 分(s.amount ?? 0)) return 拒(阶段话.冲多了);
      共 += 数;
    }
    const 钱 = await 读钱(tx, r.projectId, 老), 本款 = 钱.到账们.find((x) => x.id === paymentId), 款归 = 本款?.归;
    if (共 > (本款?.金额分 ?? 0)) return 拒(阶段话.冲多了); // 转抵走的那部分不能再手改
    if (钱.分份 && 分法.some((x) => 段归(段们.find((s) => s.id === x.stageId)!) !== 款归)) return 拒(款归 === "新加的" ? 阶段话.新加的钱 : 阶段话.原来的钱);
    await tx.entPaymentAlloc.deleteMany({ where: { paymentId, projectId: r.projectId } });
    for (const x of 分法) await tx.entPaymentAlloc.create({ data: { projectId: r.projectId, paymentId, stageId: x.stageId, amount: x.amount, manual: true, updatedById: me.id } });
    // 结算以后财务又定过这笔冲哪段：撤销结算时按现在的来，不写回旧的
    const 照 = await 读快照(tx, r.projectId);
    if (照) await 写快照(tx, r.projectId, { ...照, 手改: 照.手改.filter((x) => x.paymentId !== paymentId) });
    await 重算冲抵(tx, r.projectId, 老);
    await tx.auditLog.create({ data: { userId: me.id, userName: me.name, action: "payment-alloc", entity: "Project", entityId: r.projectId, at: 现在, summary: `改了一笔回款冲哪一段（${款.project.name}）`, detail: JSON.stringify({ 回款: paymentId, 段: 分法.map((x) => x.stageId) }) } });
    return { ok: true };
  }), [r.projectId]);
}
