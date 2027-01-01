/**
 * 财务页「待办」右侧对照面板的读法（T-1077）：到账 / 退款 / 合同三类，一次读一条。只读，钱一律走现成读法和 money.ts。
 * 关着回 null；非财务 / 系统管理员拒；办过的回「已经处理」。附件只给编号和名字，取文件仍走 /api/attachments/[id] 的权限。
 */
import { 读附件, 读项目, 读人员, 事务里读 } from "@/lib/pack-read";
import { 包库 } from "@/lib/pack-db";
import { 看全部 } from "@/lib/team-scope";
import { 读组织 } from "@/lib/enterprise/org";
import { 能办 } from "@/lib/enterprise/finance-people";
import { 北京日 } from "@/lib/enterprise/cn-workday";
import type { SessionUser } from "@/lib/auth";
import { 凭证开着 } from "@/lib/project-core/proof-switch";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";
import { 付款情况 } from "@/packs/finance/lib/board/stage-view-db";
import { 读付款阶段卡 } from "@/packs/finance/lib/board/stage-card";
import { 换段, 段归, 老单吗 } from "@/packs/finance/lib/board/stage-db";
import { 重号话们 } from "@/packs/finance/lib/board/proof-extra";
import { 分, 元, 款齐of, 原到账编号, type 阶段 } from "@/packs/finance/lib/board/money";
import { 启用时间 } from "@/packs/finance/lib/board/settings";
import { 合计合同, type 合同金额 } from "@/lib/project-core/contracts";
import { 改后合同们 } from "@/packs/finance/lib/board/contract-change-db";
import { 连带提示, 看不全提示 } from "@/packs/finance/lib/board/change-guard";
import { 看不到 } from "@/packs/finance/lib/board/write";
import { 变更状态们, 退款状态们, type 变更状态 } from "@/lib/project/finance-board/states";
import { 合同格列, 合同格币种 } from "@/lib/project/order-amount";
import { 是待核取消 } from "@/packs/finance/lib/board/cancel-pending";
import { 平台待核取消们, 读待确认退货 } from "@/packs/finance/lib/board/platform-todo";
import { 订单额分 } from "@/packs/finance/lib/board/cancel-db";
import { 读应收 } from "@/packs/finance/lib/board/stage-receivable";
import { 改写合同列, 套合同合计 } from "@/lib/project/contracts-db";
import { 改写已开票列 } from "@/packs/finance/lib/proof-db";
import { 结算格of, 确认后提成取 } from "@/packs/finance/lib/settle-card";
import { 读算法包 } from "@/packs/finance/lib/fee-algo";
import { 待结算条件 } from "@/packs/finance/lib/board/board-todo";
import { 待填底价们 } from "@/packs/finance/lib/board/price-ask";
import { 读建议价, type 建议价页 } from "@/packs/finance/lib/board/price-db";
import { 打得开项目 } from "@/lib/project/finance-board/visible";
import type { 结算格 } from "@/packs/finance/lib/settle-view";

const prisma = 包库("财务");

export type 面板类 = "到账" | "退款" | "合同" | "取消" | "退货" | "结算" | "底价";
/** 注 = 文件名后面那一小句：传的日期 / 第几版 */
export type 原件 = { id: string; name: string; mime: string; 注?: string };
/** 应收 / 已收 / 还差 是 null = 请核（异币种、换了币种结算、没分段等，不折算） */
/** 本笔 = 待确认的这笔冲到这一段多少（只在跨段或有多出时带） */
export type 段数 = { 段: string; 币种: string; 应收: number | null; 已收: number | null; 还差: number | null; 本笔?: number; /** 已收之外、银行手续费补掉的部分（T-1653）；有才带 */ 手续费?: number };
/** 退完还剩 = 原到账 - 已确认退过的 - 这一笔；同一笔到账、同币种 */
export type 退款账 = { 原到账: number; 已退: number; 还剩: number };
/** 补充协议是另加一份：原合同合计、加上后合计，分币种列，不相加 */
export type 合计们 = { 原: 合同金额["分币种"]; 后: 合同金额["分币种"] };
export type 待办详情 =
  /** 现 = 点开这一刻的金额和币种（合同连状态）；多出 = 到账超出各付款阶段的钱 */
  /** 提示 = 合同改完要跟着办的事 */
  | { 提示?: string[]; 底价?: { 页: 建议价页; 方案: { id: string; name: string }[] }; ok: true; 现: { 金额: number | null; 币种: string | null; 看到的?: 变更状态 }; 多出: number | null; 原件叫: string; 原件: 原件[]; 段: 段数[]; 付款方: string | null; 到账日: string | null; 流水号: string | null; 重号: string | null; 原因: string | null; 种类?: string; 合计?: 合计们; 退款账?: 退款账 | null; 已收?: 合同金额["分币种"]; 结算?: 结算格; 发票只读?: boolean }
  | { ok: false; error: string };

const 办过: 待办详情 = { ok: false, error: "这一条已经处理过了，刷新看看" };
const 在公海: 待办详情 = { ok: false, error: "客户已进公海，领回后再核" };
const 空 = { 多出: null, 付款方: null, 到账日: null, 流水号: null, 重号: null, 原因: null };
const 附件列 = { id: true, name: true, mime: true } as const;
const 请核 = (段: string, 币种: string): 段数 => ({ 段, 币种, 应收: null, 已收: null, 还差: null });

/** 一组段的应收、已收、还差，算法就是款齐那一套（把这几段都当发货前要收） */
function 段们的数(段: string, 币种: string, 们: readonly 阶段[], 已冲: ReadonlyMap<string, number>, 费段: ReadonlyMap<string, number>): 段数 {
  const r = 款齐of(们.map((s) => ({ ...s, 发货前要收: true, 质保金: false })), { 每段: 已冲 })!;
  const 费 = 们.reduce((n, s) => n + (费段.get(s.id) ?? 0), 0);
  return { 段, 币种, 应收: 元(r.发货前应收), 已收: 元(r.已收 - 费), 还差: 元(r.还差), ...(费 ? { 手续费: 元(费) } : {}) };
}

const 读回款 = (id: string) => prisma.entProjectPayment.findUnique({ where: { id }, include: { project: { select: { deletedAt: true } } } });
type 回款行 = NonNullable<Awaited<ReturnType<typeof 读回款>>>;

const 凭证件 = async (paymentId: string) => (凭证开着() ? 读附件("财务").attachment.findMany({ where: { paymentId, returnedAt: null }, select: 附件列, orderBy: { createdAt: "asc" } }) : []);

async function 款信息(r: 回款行) {
  return { 付款方: r.payerName, 到账日: 北京日(r.paidAt), 流水号: r.receiptNo, 重号: (await 重号话们([r.id])).get(r.id) ?? null, 原件: await 凭证件(r.id) };
}

/** 合同待审看的件：这份变更签回的；没有就给项目里现在的合同件 */
async function 合同件们(c: { id: string; projectId: string; contractId: string | null }) {
  const 件 = (where: object) => 读附件("财务").attachment.findMany({
    where: { projectId: c.projectId, ...where }, select: { ...附件列, createdAt: true, contractVersion: true }, orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
  const 签回 = await 件({ contractChangeId: c.id });
  // 项目页「合同附件」传的件只有分类、没挂到哪份合同；这份合同以前签回的件挂了合同号
  return { 签回: 签回.length > 0, 件们: 签回.length ? 签回 : await 件({ priceLogId: null, OR: [{ tag: "合同" }, ...(c.contractId ? [{ contractId: c.contractId }] : [])] }) };
}

/** 退完还剩；到账没确认、同一笔里混了别的币种 = 算不出，回 null */
async function 退完(f: { projectId: string; amount: number; currency: string }, r: 回款行): Promise<退款账 | null> {
  if (!r.confirmedAt || r.currency !== f.currency) return null;
  const 退过 = (await prisma.entRefund.findMany({ where: { projectId: f.projectId, status: 退款状态们[1] }, select: { paymentId: true, amount: true, currency: true } }))
    .filter((x) => 原到账编号(x.paymentId) === r.id);
  if (退过.some((x) => x.currency !== f.currency)) return null;
  const 已退 = 退过.reduce((n, x) => n + 分(x.amount), 0), 还剩 = 分(r.amount) - 已退 - 分(f.amount);
  return 还剩 < 0 ? null : { 原到账: r.amount, 已退: 元(已退), 还剩: 元(还剩) };
}

/**
 * 这个附件是不是待办上某一条摆出来的原件（T-1240）：看不到该客户的财务名单成员靠它打开。
 * 只给看，删改照旧按附件接口原来的规矩；办过就收回。
 */
export async function 待办原件(me: SessionUser, id: string) {
  if (!财务板块开着() || !能办("财务", me, await 读组织())) return null;
  return 看全部(async () => {
    const a = await 读附件("财务").attachment.findUnique({ where: { id } });
    if (!a || a.returnedAt) return null;
    if (a.paymentId) {
      const r = await 读回款(a.paymentId);
      if (!r || r.project.deletedAt || !凭证开着()) return null;
      const 打开 = await 启用时间();
      if (!r.confirmedAt) return 打开 && r.createdAt >= 打开 ? a : null;
      const 退着 = await prisma.entRefund.findMany({ where: { projectId: r.projectId, status: 退款状态们[0] }, select: { paymentId: true } });
      return 退着.some((f) => 原到账编号(f.paymentId) === r.id) ? a : null;
    }
    if (!a.projectId) return null;
    const 变更们 = await prisma.entContractChange.findMany({ where: { projectId: a.projectId, status: { in: [变更状态们[0], 变更状态们[2]] }, project: { deletedAt: null } } });
    for (const c of 变更们) if ((await 合同件们(c)).件们.some((x) => x.id === a.id)) return a;
    return null;
  });
}

/** 这笔还没确认的钱会冲到哪几段：同币种里按顺序填没收齐的（老单只看它归的那一份） */
async function 到账段(me: SessionUser, r: 回款行): Promise<{ 段: 段数[]; 多出: number | null }> {
  const 只段 = (段: 段数[]) => ({ 段, 多出: null });
  const 情 = await 付款情况(me, r.projectId);
  if (!情) return 只段([]);
  const 币 = r.currency;
  if (情.不自动判) return 只段([请核("换了币种结算", 币)]);
  const 按 = 情.按币.find((b) => b.币种 === 币);
  if (!情.段们.length) {
    return 只段(按?.合同总额 != null ? [{ 段: "没分付款阶段", 币种: 币, 应收: 按.合同总额, 已收: 按.已收, 还差: null }] : [请核("没分付款阶段", 币)]);
  }
  const 归 = (await 老单吗(r.projectId)) ? 段归(r) : null;
  const 同币 = 情.段们.filter((s) => s.currency === 币 && (!归 || 段归(s) === 归));
  if (!同币.length) return 只段([请核("和付款阶段的币种不同", 币)]);
  const 已冲 = new Map(Object.entries(按?.各段已冲 ?? {}).map(([id, n]) => [id, 分(n)]));
  const 费段 = new Map(Object.entries(按?.各段手续费 ?? {}).map(([id, n]) => [id, 分(n)]));
  const 落: 段数[] = [];
  let 剩 = 分(r.amount);
  for (const s of 同币) {
    const 取 = Math.min(剩, 分(s.amount ?? 0) - (已冲.get(s.id) ?? 0));
    if (取 <= 0) continue;
    落.push({ ...段们的数(s.name, 币, [换段(s)], 已冲, 费段), 本笔: 元(取) });
    剩 -= 取;
  }
  if (!落.length) return { 段: [段们的数("各段都收齐了", 币, 同币.map(换段), 已冲, 费段)], 多出: 元(剩) };
  if (落.length === 1 && !剩) delete 落[0].本笔;
  return { 段: 落, 多出: 剩 ? 元(剩) : null };
}

/** 退的那笔到账现在冲在哪几段 */
async function 退款段(me: SessionUser, projectId: string, paymentId: string): Promise<段数[]> {
  const 卡 = await 读付款阶段卡(me, projectId);
  if (!卡) return [];
  const 冲 = 卡.回款.find((x) => x.id === paymentId)?.冲 ?? [];
  return 冲.flatMap(({ stageId }) => {
    const s = 卡.段们.find((x) => x.id === stageId);
    if (!s) return [];
    if (卡.不自动判) return [请核(s.name, s.currency)];
    return [段们的数(s.name, s.currency, [{ id: s.id, 序: 0, 金额分: 分(s.amount), 币种: s.currency, 发货前要收: true, 质保金: false }], new Map([[s.id, 分(s.已冲)]]), new Map([[s.id, 分(s.手续费 ?? 0)]]))];
  });
}

export async function 读待办详情(me: SessionUser, 类: 面板类, id: string): Promise<待办详情 | null> {
  if (!财务板块开着()) return null;
  if (!能办("财务", me, await 读组织())) return { ok: false, error: "只有财务和系统管理员能看" };
  const 号 = String(id ?? "");
  return 看全部(async (): Promise<待办详情> => {
    if (类 === "到账") {
      const r = await 读回款(号);
      if (!r || r.project.deletedAt || r.confirmedAt) return 办过;
      return { ok: true, ...空, ...(await 款信息(r)), 现: { 金额: r.amount, 币种: r.currency }, 原件叫: "到账凭证", ...(await 到账段(me, r)) };
    }
    if (类 === "退款") {
      const f = await prisma.entRefund.findUnique({ where: { id: 号 }, include: { project: { select: { deletedAt: true } } } });
      if (!f || f.project.deletedAt || f.status !== 退款状态们[0]) return 办过;
      const 原 = 原到账编号(f.paymentId), r = await 读回款(原);
      return { ok: true, ...空, 原件: [], ...(r ? await 款信息(r) : {}), 现: { 金额: f.amount, 币种: f.currency }, 原件叫: "退的那笔到账的凭证", 段: await 退款段(me, f.projectId, 原), 原因: f.reason, 退款账: r ? await 退完(f, r) : null };
    }
    if (类 === "退货") {
      const r = await 读待确认退货(号);
      if (!r) return 办过;
      return { ok: true, ...空, 现: { 金额: r.returnAmount, 币种: r.settle.currency }, 原件叫: "", 原件: [], 段: [] };
    }
    if (类 === "取消") {
      const p = await 读项目("财务").project.findUnique({ where: { id: 号 }, select: { id: true, deletedAt: true, pooledAt: true, currency: true, settleStatus: true, settleAmount: true, settleCurrency: true, ...合同格列 } });
      const 平台 = (await 平台待核取消们(号)).length > 0;
      if (!p || p.deletedAt || !(平台 || (await 是待核取消(号)))) return 办过;
      if (p.pooledAt) return 在公海;
      if (平台) {
        const f = await prisma.entProjectFinance.findUnique({ where: { projectId: 号 }, select: { orderAmount: true, orderCurrency: true } });
        const 已收 = ((await 付款情况(me, 号))?.按币 ?? []).map((b) => ({ 币种: b.币种, 数: b.已收 }));
        return { ok: true, ...空, 现: { 金额: f?.orderAmount ?? null, 币种: f?.orderCurrency ?? p.currency }, 原件叫: "", 原件: [], 段: [], 已收 };
      }
      // 币种和上限跟 cancel-db 确认取消时用的是同一套
      const 原 = await 读应收(包库("财务"), 号), 行 = 原 === "平台单" ? null : 原?.行们;
      const 币 = (行?.length === 1 ? 行[0].币种 : null) || 合同格币种(p);
      const 额 = await 订单额分(包库("财务"), p, 币);
      const 已收 = ((await 付款情况(me, 号))?.按币 ?? []).map((b) => ({ 币种: b.币种, 数: b.已收 }));
      return { ok: true, ...空, 现: { 金额: 额 == null ? null : 元(额), 币种: 币 }, 原件叫: "", 原件: [], 段: [], 已收 };
    }
    if (类 === "结算") {
      const p = await 读项目("财务").project.findUnique({ where: { id: 号 } });
      if (!p || p.deletedAt) return 办过;
      const 叫们 = new Map((await 读人员("财务").user.findMany({ select: { id: true, name: true } })).map((u) => [u.id, u.name]));
      const 叫 = (u: string | null) => (u ? 叫们.get(u) ?? "已不在的成员" : null);
      if (p.settleStatus === "已确认") return { ok: false, error: `已由 ${叫(p.settleConfirmedById) ?? "别人"} 确认过了` };
      const 打开 = await 启用时间();
      if (!打开 || !(await 读项目("财务").project.count({ where: { AND: [{ id: 号 }, 待结算条件(打开)] } }))) return 办过;
      if (p.pooledAt) return 在公海;
      const 合同后 = (await 改写合同列([{ id: p.id, contractAmount: p.contractAmount, contractCurrency: p.contractCurrency, currency: p.currency }]))[0];
      const 行 = (await 改写已开票列([套合同合计(p, 合同后)]))[0];
      const 结算 = await 结算格of(me, await 读组织(), 行, 叫, false, 包库("财务"), await 读算法包([p.id]), undefined, undefined, 确认后提成取(me));
      if (!结算) return 办过;
      return { ok: true, ...空, 现: { 金额: 结算.金额, 币种: 结算.币种 }, 原件叫: "", 原件: [], 段: [], 结算, 发票只读: (行 as { 已开币种?: string | null }).已开币种 != null };
    }
    if (类 === "底价") {
      // 清单列谁就开给谁：判断用清单那一个函数（丢单、公海、填过的它都不列）；前面几问只为把拒的原因说清，话里不带数
      const org = (await 读组织())!;
      if (!(await 打得开项目(me, org, 号))) return { ok: false, error: "这个项目您打不开" };
      const p = await 读项目("财务").project.findUnique({ where: { id: 号 }, select: { deletedAt: true, pooledAt: true } });
      if (!p || p.deletedAt) return 办过;
      if (p.pooledAt) return 在公海;
      const 页 = await 读建议价(me, 号);
      if (!页?.能看 || !页.能填) return { ok: false, error: "只有财务能填参考底价" };
      if (页.价) return { ok: false, error: "已经填过了，刷新看看" };
      // 旧通知点进来、现在不用填的，说清为什么，别说成「处理过了」
      if (!(await 待填底价们(me, org)).some((x) => x.id === 号)) return 页.话 ? { ok: false, error: 页.话 } : 办过;
      const 方案 = await 读附件("财务").attachment.findMany({ where: { projectId: 号, tag: "方案", returnedAt: null }, select: { id: true, name: true }, orderBy: { createdAt: "asc" } });
      return { ok: true, ...空, 现: { 金额: 页.成交.amount, 币种: 页.成交.currency }, 原件叫: "", 原件: [], 段: [], 底价: { 页, 方案 } };
    }
    if (类 !== "合同") return 办过;
    const c = await prisma.entContractChange.findUnique({ where: { id: 号 }, include: { project: { select: { deletedAt: true, currency: true, ...合同格列 } } } });
    if (!c || c.project.deletedAt || (c.status !== 变更状态们[0] && c.status !== 变更状态们[2])) return 办过;
    const { 签回, 件们 } = await 合同件们(c);
    const 重审 = c.status === 变更状态们[2];
    const 现额 = 重审 ? c.signedAmount : c.newAmount, 现币 = (重审 ? c.signedCurrency : c.newCurrency) ?? c.oldCurrency;
    const 们 = await 事务里读("财务", "金额", prisma).entProjectContract.findMany({ where: { projectId: c.projectId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
    const 原 = 合计合同(们, c.project), 后 = c.kind === "作废" || (现额 != null && 现币) ? 合计合同(改后合同们(们, { ...c, newAmount: 现额, newCurrency: 现币 }), c.project) : null;
    const 合计: 合计们 | undefined = c.kind === "补充协议" && 后 ? { 原: 原.分币种, 后: 后.分币种 } : undefined;
    // 审之前就写清改完要跟着办什么（T-1569）；带已收、已开票的数，看不到项目的财务只给一句不带数的
    const 话 = 后 ? await 连带提示(包库("财务"), c.projectId, 原, 后) : [];
    const 提示 = 话.length && (await 看不到(c.projectId)) ? [看不全提示] : 话;
    return {
      ok: true, ...空, 原因: c.reason, 段: [], 种类: c.kind, 合计, ...(提示.length ? { 提示 } : {}),
      现: { 金额: 现额, 币种: 现币, 看到的: c.status as 变更状态 },
      原件叫: 签回 ? "签回的件" : "项目里的合同附件",
      原件: 件们.map(({ createdAt, contractVersion, ...a }) => ({ ...a, 注: !签回 ? `${北京日(createdAt)} 传` : contractVersion != null ? `第 ${contractVersion} 版` : undefined })),
    };
  });
}
