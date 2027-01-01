/**
 * 核对表导入 · 一步一步写（T-0576）。服务端专用，由 recon-batch.ts 调。
 *   - 计划里「要写」的格按单排成步骤，每步只调现成的写函数，这里不算钱；补的只有「照核对表改合同金额 / 居间费」（页面的 改项目 财务没权限）。
 *   - 每步写着「写之前库里该是什么」（期）：比对时读下来的原样，前面几步写过的换成写过的数。和库里不一样 = 有人在页面上改过，以页面为准、不写。
 *   - 快照按组存：金额和它的币种、回款和它的汇率是一组，撤回时整组比、整组还。
 */
import { 改项目, 改项目们 } from "@/lib/pack-write/project";
import { 记操作 } from "@/lib/pack-write/notice";
import type { Prisma } from "@/generated/prisma"; import { 事务里读 } from "@/lib/pack-read";
import { parseDateInput } from "@/lib/date-input";
import type { FxDeps } from "@/lib/fx";
import { 查完再写 } from "@/lib/check-then-write";
import { 金额 } from "@/lib/currency";
import { 权限组织 } from "@/lib/enterprise/org";
import { 能填结算, type 谁 } from "@/lib/enterprise/permissions";
import { 视图写拦 } from "@/lib/enterprise/view-as";
import { 看全部, 结算写 } from "@/lib/team-scope";
import { 存项目底价 } from "@/packs/finance/lib/commission-db";
import { 刚有人改过话 } from "@/lib/project/contract-card";
import { 合计合同 } from "@/lib/project-core/contracts";
import { 作废合同, 改合同, 改写合同列 } from "@/lib/project/contracts-db";
import { 查低价, 单笔 } from "@/packs/finance/lib/board/price-db";
import { 多合同开着 } from "@/lib/project-core/contracts-switch";
import { 项目钱要走改合同 } from "@/packs/finance/lib/board/change-guard";
import { 调平付款阶段 } from "@/packs/finance/lib/board/stage-db";
import { 可开票币种 } from "@/lib/project-core/invoice-amount";
import { 改可开票金额 } from "@/packs/finance/lib/invoice-adjust";
import { 已成交条件 } from "@/packs/finance/lib/invoice-list";
import { 核对改回款 } from "@/packs/finance/lib/payment-db";
import { 手填回款汇率 } from "@/packs/finance/lib/payment-fx-db";
import { 项目成交钱改成 } from "@/lib/project/profile-rules";
import { 作废发票, 改发票, 确认回款 } from "@/packs/finance/lib/proof-db";
import { 其他原因前缀, 发票已作废话, 确认后不能改话, 结算确认后不能改发票话 } from "@/lib/project-core/proof-rules";
import { 去合同明细话, 不能导入话, type 原行们, type 核对计划, type 计划格 } from "@/packs/finance/lib/recon-import";
import { 已确认字, 确认写法, type 数据页 } from "@/packs/finance/lib/recon-sheet";
import { 结算底价名 } from "@/lib/project-core/settle-names";
import { 填结算, 改已开票金额, 确认结算 } from "@/packs/finance/lib/settle-write";
import { 结算开着 } from "@/lib/project-core/settle-switch";
import { 不提醒底价 } from "@/packs/finance/lib/board/base-price-tell";
import type { 包库型 } from "@/lib/pack-db";

export type 值 = string | number | boolean | null;
export type 列值 = Record<string, 值>;
export type 实体 = "项目" | "合同" | "回款" | "发票";
export type 步类 = "合同" | "合同作废" | "项目钱" | "回款" | "汇率" | "发票" | "发票作废" | "结算" | "补底价" | "已开票" | "可开票" | "回款确认" | "结算确认";
export type 步 = { 单: string; 页: 数据页; 行号: number; 行编号: string; 类: 步类; 实体: 实体; 字段: string[]; 值: 列值; 期: 列值 };
export type 操作人 = 谁 & { name: string; role: string };

export const 不在范围话 = "这个订单不在了，或者已经不在「开票」页的范围里";
export const 页面改过话 = "刚有人在系统里改过，以系统为准";

// ---------------------------------------------------------------- 库里现在的样子

/** 算出来的一列（不写库、不进快照）：这一单现在的合同币种，录了合同的取合同明细。居间费、可开票、已开票、没结算时的底价都按它记，自己那几列里看不出它变没变 */
const 合币列 = "现在的合同币种";
const 底 = "底价行."; // 提成表（EntCommission）的列放进项目这一行时的前缀
/** 一行里撤回要还的列，按组（项目的加了列，下面 还项目 也要列上）。第一格 = 比「还是不是当时写的」用的列，第二格 = 跟着还的列（谁、什么时候） */
const 组们: Record<实体, readonly { 名: string; 比: readonly string[]; 带: readonly string[] }[]> = {
  项目: [
    { 名: "合同金额", 比: ["contractAmount", "contractCurrency"], 带: [] }, { 名: "居间费", 比: ["brokerFee"], 带: [] }, { 名: "可开票金额", 比: ["invoiceAmountOverride"], 带: [] },
    { 名: "结算金额", 比: ["settleAmount", "settleCurrency", "settleStatus", "settleConfirmedAt"], 带: ["settleSource", "settleById", "settleAt", "settleConfirmedById"] },
    { 名: 结算底价名, 比: [`${底}basePrice`, `${底}basePriceCurrency`], 带: [`${底}updatedById`] }, { 名: "已开票金额", 比: ["invoicedAmount"], 带: [] },
    { 名: "固定的提成", 比: [`${底}fixedAt`, `${底}fixedTotal`], 带: [] },
  ],
  合同: [{ 名: "合同号", 比: ["contractNo"], 带: [] }, { 名: "合同类型", 比: ["kind"], 带: [] }, { 名: "合同金额", 比: ["amount", "currency"], 带: [] }, { 名: "状态", 比: ["status", "voidedAt"], 带: ["voidedById"] }],
  回款: [
    // 日期、币种、汇率互相牵着（换日期、换币种会重取汇率），只还一半会对不上：整笔一组
    { 名: "回款", 比: ["paidAt", "amount", "currency", "fxRate"], 带: ["fxRateDay", "fxSource", "fxManual", "fxManualReason"] },
    { 名: "财务确认", 比: ["confirmedAt"], 带: ["confirmedById", "noProofKind"] },
  ],
  发票: [
    { 名: "发票号码", 比: ["invoiceNo"], 带: ["orderCount", "invoiceTotal", "noHead"] }, { 名: "开票日期", 比: ["invoiceDate"], 带: [] }, { 名: "发票金额", 比: ["amount", "currency"], 带: [] },
    { 名: "状态", 比: ["voidedAt"], 带: ["voidedById", "voidReason"] },
  ],
};
export const 时刻列 = new Set(["paidAt", "confirmedAt", "voidedAt", "invoiceDate", "settleAt", "settleConfirmedAt", `${底}fixedAt`]);
const 化 = (v: unknown): 值 => (v instanceof Date ? v.toISOString() : ((v ?? null) as 值));
const 化行 = (r: Record<string, unknown>, 前缀 = ""): 列值 => Object.fromEntries(Object.entries(r).filter(([, v]) => v === null || typeof v !== "object" || v instanceof Date).map(([k, v]) => [前缀 + k, 化(v)]));
const 空底价行: 列值 = Object.fromEntries(["basePrice", "basePriceCurrency", "updatedById", "fixedAt", "fixedTotal"].map((k) => [底 + k, null]));

export type 现状 = { 列: 列值; 项: { id: string; name: string; 在: boolean; 已确认: boolean; 固定: boolean } };
/** 一行现在的样子 + 它那个订单的状态。行没了 = 空 */
export async function 读现状(tx: 包库型<"财务">, 实: 实体, id: string): Promise<现状 | null> {
  return 看全部(async () => {
    const 行 = 实 === "项目" ? { projectId: id }
      : 实 === "合同" ? await 事务里读("财务", "金额", tx).entProjectContract.findUnique({ where: { id } })
      : 实 === "回款" ? await tx.entProjectPayment.findUnique({ where: { id } })
      : await tx.entProjectInvoice.findUnique({ where: { id } });
    if (!行) return null;
    const p = await 事务里读("财务", "项目", tx).project.findUnique({ where: { id: 行.projectId } });
    if (!p) return null;
    const c = await tx.entCommission.findUnique({ where: { projectId: p.id } });
    const 在 = (await 事务里读("财务", "项目", tx).project.count({ where: { AND: [已成交条件, { id: p.id }] } })) === 1;
    return {
      列: 实 === "项目" ? { ...化行(p), [合币列]: 可开票币种((await 改写合同列([p], tx))[0]), ...空底价行, ...(c ? 化行(c, 底) : {}) } : 化行(行),
      项: { id: p.id, name: p.name, 在, 已确认: p.settleStatus === 已确认字, 固定: !!c?.fixedAt },
    };
  });
}

export type 快照 = { 组: string[]; 前: 列值; 后: 列值; /** 写完那一刻：这个订单的结算确认了没、提成固定了没 */ 已确认: boolean; 固定: boolean };
/** 一步写之前和写之后差在哪几组：有一列变就整组记 */
export function 做快照(实: 实体, 前: 现状, 后: 现状): 快照 {
  const 变 = 组们[实].filter((z) => [...z.比, ...z.带].some((k) => 前.列[k] !== 后.列[k]));
  const 取 = (x: 列值) => Object.fromEntries(变.flatMap((z) => [...z.比, ...z.带]).map((k) => [k, x[k] ?? null]));
  return { 组: 变.map((z) => z.名), 前: 取(前.列), 后: 取(后.列), 已确认: 后.项.已确认, 固定: 后.项.固定 };
}
export const 组of = (实: 实体, 名: string) => 组们[实].find((z) => z.名 === 名)!;
/** 要还的列 → 两张表各写什么 */
export function 拆两表(数据: 列值): { 主: Record<string, unknown>; 底价行: Record<string, unknown> } {
  const 还 = (k: string, v: 值) => (时刻列.has(k) && typeof v === "string" ? new Date(v) : v);
  const 主: Record<string, unknown> = {}, 底价行: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(数据)) if (k.startsWith(底)) 底价行[k.slice(底.length)] = 还(k, v); else 主[k] = 还(k, v);
  return { 主, 底价行 };
}
/** 撤回时还项目那几列。列名写明（没给的是 undefined = 不动）：project-node-write-guard 要看得出没写节点、结局 */
export async function 还项目(tx: 包库型<"财务">, id: string, 主: Record<string, unknown>): Promise<void> {
  const 列 = 主 as Prisma.ProjectUncheckedUpdateInput;
  await 改项目("财务", tx, id, {
    contractAmount: 列.contractAmount, contractCurrency: 列.contractCurrency, brokerFee: 列.brokerFee, invoiceAmountOverride: 列.invoiceAmountOverride, invoicedAmount: 列.invoicedAmount,
    settleAmount: 列.settleAmount, settleCurrency: 列.settleCurrency, settleStatus: 列.settleStatus, settleConfirmedAt: 列.settleConfirmedAt,
    settleSource: 列.settleSource, settleById: 列.settleById, settleAt: 列.settleAt, settleConfirmedById: 列.settleConfirmedById,
  });
}

// ---------------------------------------------------------------- 排步骤

const 挑 = (r: 列值, 列: readonly string[]): 列值 => Object.fromEntries(列.filter((k) => r[k] !== undefined).map((k) => [k, r[k]]));
const 日 = (v: 值) => parseDateInput(v)!.toISOString();

/**
 * 每单固定顺序：合同 → 合同金额 / 居间费 → 回款 → 汇率 → 发票 → 结算（底价）→ 已开票 → 可开票 → 回款确认 → 结算确认（固定提成，放最后）。
 * 只看计划里「要写」的格；原行 = 比对时读下来的库里原样
 */
export function 排步骤(计划: 核对计划, 原行: 原行们): 步[] {
  const 单们 = new Map<string, 计划格[]>();
  for (const g of 计划.格们) if (g.结果 === "要写") (单们.get(g.订单编号) ?? 单们.set(g.订单编号, []).get(g.订单编号)!).push(g);
  const 出: 步[] = [];
  for (const [单, 格们] of 单们) {
    const 行们 = (页: 数据页) => {
      const m = new Map<string, Map<string, 计划格>>();
      for (const g of 格们) if (g.页 === 页) (m.get(g.行编号) ?? m.set(g.行编号, new Map()).get(g.行编号)!).set(g.字段, g);
      return [...m.values()];
    };
    const 加 = (类: 步类, 实: 实体, 们: (计划格 | undefined)[], 值: 列值, 期: 列值) => {
      const 有 = 们.filter((g): g is 计划格 => !!g);
      出.push({ 单, 页: 有[0].页, 行号: 有[0].行号, 行编号: 有[0].行编号, 类, 实体: 实, 字段: 有.map((g) => g.字段), 值, 期 });
    };
    /** 填了的格才放进去：字段 → 库里的列 */
    const 填 = (行: Map<string, 计划格>, 表: Record<string, string>): 列值 => Object.fromEntries(Object.entries(表).filter(([f]) => 行.has(f)).map(([f, 列]) => [列, 行.get(f)!.新]));
    const 主 = 行们("主表")[0] ?? new Map<string, 计划格>();
    const 项: 列值 = { ...化行(原行.项目.get(单)!), ...空底价行, ...(原行.提成.has(单) ? 化行(原行.提成.get(单)!, 底) : {}) };

    // 合同币种会被这一单自己前面的步骤改（合同明细的、主表的）：跟着算，后面几步比的是「应该是什么」
    const 原项 = 原行.项目.get(单)!, 同们 = [...原行.合同.values()].filter((c) => c.projectId === 单).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1)).map((c) => ({ ...c }));
    const 算合币 = () => { 项[合币列] = 可开票币种({ contractCurrency: 多合同开着() && 同们.length ? 合计合同(同们, 原项).币种 : (项.contractCurrency as string | null), currency: 原项.currency }); };
    算合币();

    for (const 行 of 行们("合同")) {
      const 头 = [...行.values()], c = 化行(原行.合同.get(头[0].行编号)!), 看 = 挑(c, ["contractNo", "kind", "amount", "currency", "status"]);
      if (行.has("状态")) 加("合同作废", "合同", 头, { 原因: 计划.作废原因[`合同:${头[0].行编号}`] }, 看);
      else 加("合同", "合同", 头, { ...挑(c, ["contractNo", "kind", "amount", "currency"]), ...填(行, { 合同号: "contractNo", 合同类型: "kind", 合同金额: "amount", 合同币种: "currency" }) }, 看);
      Object.assign(同们.find((x) => x.id === 头[0].行编号)!, 行.has("状态") ? { status: "作废" } : 填(行, { 合同金额: "amount", 合同币种: "currency" }));
    }
    算合币();
    const 钱格 = ["合同金额", "合同币种", "居间费"].map((k) => 主.get(k));
    if (钱格.some(Boolean)) {
      // 填了合同金额就把币种一起写明：库里没记过合同币种的，写函数会当成人民币，表上写的是项目币种
      const 改 = { ...(主.has("合同金额") ? { contractCurrency: 项[合币列] } : {}), ...填(主, { 合同金额: "contractAmount", 合同币种: "contractCurrency", 居间费: "brokerFee" }) };
      加("项目钱", "项目", 钱格, 改, 挑(项, ["contractAmount", "contractCurrency", "brokerFee", 合币列]));
      if (改.contractCurrency) { 项.contractCurrency = 改.contractCurrency; 算合币(); }
    }

    const 款 = 行们("回款").map((行) => ({ 行, c: 化行(原行.回款.get([...行.values()][0].行编号)!) }));
    const 款列 = ["paidAt", "amount", "currency", "fxRate", "fxManual", "confirmedAt"];
    for (const { 行, c } of 款) {
      const 改格 = ["回款日期", "回款金额", "回款币种"].map((k) => 行.get(k));
      if (!改格.some(Boolean)) continue;
      const 改 = 填(行, { 回款日期: "paidAt", 回款金额: "amount", 回款币种: "currency" });
      加("回款", "回款", 改格, { ...改, 另填汇率: 行.has("汇率") }, 挑(c, 款列));
      Object.assign(c, 改, 改.paidAt ? { paidAt: 日(改.paidAt) } : {});
      if (改.paidAt || 改.currency) { delete c.fxRate; delete c.fxManual; } // 重取到多少，写之前不知道，后面几步不比汇率
    }
    for (const { 行, c } of 款) {
      if (!行.has("汇率")) continue;
      加("汇率", "回款", [行.get("汇率")], { rate: 行.get("汇率")!.新 }, 挑(c, 款列));
      Object.assign(c, { fxRate: 行.get("汇率")!.新, fxManual: true });
    }
    for (const 行 of 行们("发票")) {
      const 头 = [...行.values()], c = 化行(原行.发票.get(头[0].行编号)!), 原 = 挑(c, ["amount", "currency", "invoiceDate", "invoiceNo", "orderCount", "invoiceTotal"]);
      const 看 = { ...原, voidedAt: c.voidedAt };
      if (行.has("状态")) 加("发票作废", "发票", 头, { 原因: 计划.作废原因[`发票:${头[0].行编号}`] }, 看);
      else 加("发票", "发票", 头, { ...原, ...填(行, { 发票号码: "invoiceNo", 开票日期: "invoiceDate", 发票金额: "amount", 发票币种: "currency" }) }, 看);
    }

    const 结列 = ["settleAmount", "settleCurrency", "settleStatus", "invoicedAmount", `${底}basePrice`, `${底}basePriceCurrency`, `${底}updatedById`, `${底}fixedAt`], 带币列 = [...结列, 合币列];
    const 已确认 = 项.settleStatus === 已确认字, 底格 = 主.get(结算底价名), 开格 = 主.get("已开票金额");
    const 结格 = [主.get("结算金额"), 主.get("结算币种"), 底格, 开格];
    if (!已确认 && 结格.some(Boolean) && (主.get("结算金额")?.新 ?? 项.settleAmount) !== null) {
      const 数 = (主.get("结算金额")?.新 ?? 项.settleAmount) as number, 币 = (主.get("结算币种")?.新 ?? 项.settleCurrency ?? 项.currency) as string;
      加("结算", "项目", 结格, { 结算金额: 数, 币种: 币, ...(底格 ? { 底价: 底格.新 } : {}), ...(开格 ? { 已开票金额: 开格.新 } : {}) }, 挑(项, 底格 || 开格 ? 带币列 : 结列));
      Object.assign(项, { settleAmount: 数, settleCurrency: 币, settleStatus: "待确认" }, 底格 ? { [`${底}basePrice`]: 底格.新, [`${底}basePriceCurrency`]: 币 } : {});
    } else {
      if (底格) {
        加("补底价", "项目", [底格], { 底价: 底格.新 }, 挑(项, 带币列));
        项[`${底}basePrice`] = 底格.新;
      }
      if (开格) 加("已开票", "项目", [开格], { 已开票金额: 开格.新 }, 挑(项, ["settleAmount", "settleStatus", "invoicedAmount", 合币列]));
    }
    // 可开票金额没手改过时是按合同金额、居间费算的，前面几步一写它就变：金额只比库里手改的那一列，再比合同币种
    if (主.has("可开票金额")) 加("可开票", "项目", [主.get("可开票金额")], { 可开票金额: 主.get("可开票金额")!.新 }, 挑(项, ["invoiceAmountOverride", 合币列]));
    for (const { 行, c } of 款) if (行.has("财务确认")) 加("回款确认", "回款", [行.get("财务确认")], { 写法: 行.get("财务确认")!.新 }, 挑(c, 款列));
    if (主.has("结算确认状态")) {
      const 价 = `${底}basePrice`;
      加("结算确认", "项目", [主.get("结算确认状态")], { 结算金额: 项.settleAmount, 币种: 项.settleCurrency ?? 项.currency, 底价: 项[价] }, 挑(项, ["settleAmount", "settleCurrency", "settleStatus", 价]));
    }
  }
  return 出;
}

/** 写之前在同一个事务里核：行还在、订单还在范围里、这一步看的列和当时一样。不一样 = 回一句话、不写 */
export function 核期(s: 步, 现: 现状 | null): string | null {
  if (!现) return "系统里找不到这一行";
  if (!现.项.在) return 不在范围话;
  return Object.entries(s.期).every(([k, v]) => (现.列[k] ?? null) === v) ? null : 页面改过话;
}

// ---------------------------------------------------------------- 写一步

/** 照核对表改项目上的合同金额 / 币种、居间费（新函数 A）。只给核对表导入调；录了合同的单合同金额归合同明细 */
export async function 核对改项目钱(me: 操作人, projectId: string, 改: { contractAmount?: unknown; contractCurrency?: unknown; brokerFee?: unknown }): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!结算开着()) return { ok: false, error: 不能导入话 };
  await 视图写拦("Project.settle");
  if (!能填结算(me, await 权限组织())) return { ok: false, error: 不能导入话 };
  return 结算写(() => 查完再写((tx) => 看全部(async () => {
    const p = await 事务里读("财务", "项目", tx).project.findFirst({ where: { AND: [已成交条件, { id: projectId }] }, select: { id: true, name: true, phase: true, node: true, currency: true, dealDemand: true, contractAmount: true, contractCurrency: true, depositAmount: true, depositCurrency: true, brokerFee: true, otherFee: true } });
    if (!p) return { ok: false as const, error: 不在范围话 };
    if ((改.contractAmount !== undefined || 改.contractCurrency !== undefined) && 多合同开着() && (await 事务里读("财务", "金额", tx).entProjectContract.count({ where: { projectId: p.id } }))) return { ok: false as const, error: 去合同明细话 };
    const 好 = 项目成交钱改成(改, p);
    if (!好.ok) return 好;
    const 挡改 = 项目钱要走改合同(p, 好.值, 改.contractAmount !== undefined || 改.contractCurrency !== undefined);
    if (挡改) return { ok: false as const, error: 挡改 };
    const 列 = (x: { contractAmount: number | null; contractCurrency: string | null; brokerFee: number | null }) => ({ contractAmount: x.contractAmount, contractCurrency: x.contractCurrency, brokerFee: x.brokerFee });
    const 前 = 列(p), 后 = 列(好.值);
    // 改合同金额同样和建议成交价比（T-1056，关着时 查低价 直接放行）
    const 低 = 后.contractAmount != null && 后.contractAmount > 0 && (前.contractAmount !== 后.contractAmount || 前.contractCurrency !== 后.contractCurrency) ? await 查低价(tx, p.id, 单笔(后.contractAmount, 后.contractCurrency || p.currency), (前.contractAmount ?? 0) > 0 ? 单笔(前.contractAmount, 前.contractCurrency || p.currency) : null) : null;
    if (低) return { ok: false as const, error: 低 };
    const 赢 = await 改项目们("财务", tx, { id: p.id, ...前 }, { contractAmount: 后.contractAmount, contractCurrency: 后.contractCurrency, brokerFee: 后.brokerFee });
    if (赢.count !== 1) return { ok: false as const, error: 刚有人改过话 };
    const 字 = (n: number | null, 币: string | null) => (n === null ? "空" : 金额(n, 币 || p.currency));
    const 说 = [
      前.contractAmount !== 后.contractAmount || 前.contractCurrency !== 后.contractCurrency ? `合同金额 ${字(前.contractAmount, 前.contractCurrency)} → ${字(后.contractAmount, 后.contractCurrency)}` : "",
      前.brokerFee !== 后.brokerFee ? `居间费 ${字(前.brokerFee, 前.contractCurrency)} → ${字(后.brokerFee, 后.contractCurrency)}` : "",
    ].filter(Boolean).join("，");
    await 记操作("财务", tx, { userId: me.id, userName: me.name, action: "recon-money", entity: "Project", entityId: p.id, summary: `照核对表改了${说}（${p.name}）`, detail: JSON.stringify({ 改前: 前, 改后: 后 }) });
    return { ok: true as const };
  })));
}

/** 只调现成的写函数。它们自己的「看到的 / 期望」不再另传：核期 在同一个事务里比得更细 */
export async function 写一步(me: 操作人, s: 步, 依据: string, deps?: Partial<FxDeps>): Promise<{ ok: boolean; error?: string }> {
  return 不提醒底价(() => 做一步(me, s, 依据, deps));
}

async function 做一步(me: 操作人, s: 步, 依据: string, deps?: Partial<FxDeps>): Promise<{ ok: boolean; error?: string }> {
  const v = s.值, 号 = s.行编号, 现在 = new Date();
  switch (s.类) {
    case "合同": return 改合同(me, 号, v);
    case "合同作废": return 作废合同(me, 号, { 原因: String(v.原因) });
    case "项目钱": {
      const r = await 核对改项目钱(me, 号, v);
      if (r.ok) await 调平付款阶段(me, 号); // 合同金额改了，付款阶段跟着调（T-1056）
      return r;
    }
    case "回款": { const { 另填汇率, ...改 } = v; return 核对改回款(me, 号, 改, { 另填汇率: 另填汇率 === true, deps }); }
    case "汇率": return 手填回款汇率(me, 号, { rate: v.rate, reason: 依据 });
    case "发票": return 改发票(me, 号, { ...v, red: Number(s.期.amount) < 0, redChecked: true, prevAmount: s.期.amount, prevCurrency: s.期.currency, prevInvoiceTotal: s.期.invoiceTotal, amountReason: `${其他原因前缀}${依据}` });
    case "发票作废": return 作废发票(me, 号, String(v.原因), 现在, false, true);
    case "结算": return 填结算(me, 号, { 结算金额: v.结算金额 as number, 币种: v.币种 as string, ...(v.底价 !== undefined ? { 底价: v.底价 as number } : {}), ...(v.已开票金额 !== undefined ? { 已开票金额: v.已开票金额 as number } : {}) }, 现在, deps);
    case "补底价": return 存项目底价(me, 号, v.底价 as number, 现在);
    case "已开票": return 改已开票金额(me, 号, v.已开票金额 as number, undefined, 依据, 现在);
    case "可开票": return 改可开票金额(me, 号, v.可开票金额, 依据, 现在);
    case "回款确认": return 确认回款(me, 号, 现在, 确认写法[String(v.写法)] ?? undefined);
    case "结算确认": return 确认结算(me, 号, { 结算金额: v.结算金额 as number, 币种: v.币种 as string, 底价: v.底价 as number | null }, 现在, { 自动取汇率: deps ?? {} });
  }
}

const 发票原话 = new Set([页面改过话, 不在范围话, 发票已作废话, 确认后不能改话, 结算确认后不能改发票话]);
/** 写函数回的话能不能落盘：改发票遇到同号会带出别的订单名、登记人，换成一句不带名字的 */
export const 落盘话 = (s: 步, 话: string): string => (s.实体 !== "发票" || 发票原话.has(话) ? 话 : "这张发票没写成（可能和别的订单同号，或含几单、整张票金额对不上），请在页面上改");
