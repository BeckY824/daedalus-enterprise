/**
 * 结算写入（金额第一刀·C 单 1212A-67C；拆单里叫「结算写入」）：财务在订单阶段填结算金额 / 币种 / 已开票金额 / 底价，确认，系统管理员撤销确认。
 * 服务端专用（读库、写库），不要进浏览器包。页面（D 单）经 server action 调这三个函数。
 *
 * 通用规矩：
 *   - 第一句判 结算开着()：关着一律拒（话 = 结算关着话）；关着时库里的结算数据留着、读取时忽略（见 order-amount.ts）。
 *   - 谁能填 / 确认 = 能填结算（permissions.ts）：系统管理员 + 当下仍是两位财务之一的人（= 能标已开票）。撤销确认只有系统管理员（能撤销结算确认）。
 *     销售、销售管理、条线总管理、教练、只读、没设角色一律拒。
 *   - 只许订单阶段、没删（回收站的拒）、结局不是异常状态（作废 / 纠纷取消 / 停滞）的项目。
 *   - 写库包在 结算写 里（team-scope.ts）：财务的业务角色是只读管理员，只放 Project / EntCommission 两张表；改项目 / 留痕 / 固定提成在同一个事务里，日志没写上整笔回滚。
 *   - 返回都是 { ok: true, ... } | { ok: false, error: 给人看的一句话 }，不抛。
 *
 * 状态机：空 →（填）待确认 →（确认）已确认 →（系统管理员撤销，原因必填）待确认；已确认后财务不能直接改（确认后谁能改 集中在下面一处，Even 回 B 改它）。
 *   填、确认、撤销各写一条操作日志（settle-fill / settle-confirm / settle-revoke，谁、何时、旧值新值；日志里不写提成金额，财务也看得到客户历史变更）。
 * 提成：
 *   - 确认当场固定（底价已有）；没有底价 → 先不固定，补了底价当场固定（commission-db.ts 固定实际提成 的门：已确认 ∧ 结算金额非空 ∧ 底价非空）。
 *   - 撤销确认只退回「因这次确认才固定」的提成：固定时刻 >= 这次的确认时刻（确认和补底价都算）；固定时刻早于确认时刻的是上线前（或确认之前）已固定的，
 *     照样撤得了，提成一分不动、重新确认也不重算（要改走「更正实际提成」）。判断全在这一个文件（提成因确认固定），Even 回 A / B 变了只改这里。
 */
import { 结算对一下 } from "@/packs/finance/lib/board/todo-notice"; import { 事务里读 } from "@/lib/pack-read";
import { 底价低了告财务 } from "@/packs/finance/lib/board/base-price-tell";
import { 调平付款阶段, 老单吗, 结算前照一份, 存结算快照, 还原结算前, 阶段话 } from "@/packs/finance/lib/board/stage-db";
import { 结算后理退款, 撤结后恢复退款, 通知作废 } from "@/packs/finance/lib/board/refund-db";
import { 财务板块开着 } from "@/lib/project/finance-board/switch";
import { 退款恢复 } from "@/packs/finance/lib/board/notice-settle-finance";
import type { Prisma } from "@/generated/prisma";
import { 查完再写 } from "@/lib/check-then-write";
import { 是币种, 金额 } from "@/lib/currency";
import { 权限组织 } from "@/lib/enterprise/org";
import { 视图写拦 } from "@/lib/enterprise/view-as";
import { 能填结算, 能撤销结算确认, type 谁 } from "@/lib/enterprise/permissions";
import { 看全部, 结算写 } from "@/lib/team-scope";
import { 补底价键, 固定实际提成, 财务能写底价 } from "@/packs/finance/lib/commission-db";
import { 固定行算式合计, 清固定列 } from "@/packs/finance/lib/commission-tiers-db";
import { 没固定的原因 } from "@/packs/finance/lib/settle-unfixed";
import { 预告变了话, 预告只看得到 } from "@/packs/finance/lib/settle-confirm-preview";
import { 有效底价, 显示底价 } from "@/packs/finance/lib/commission";
import { 结算开着 } from "@/lib/project/settle-switch";
import { 发票已开票合计 } from "@/packs/finance/lib/proof-db";
import { 已开票跟发票走话 } from "@/lib/project/proof-rules";
import { 解锁赢单汇率, 结算汇率预取, 结算汇率门, 确认汇率门, 锁结算汇率 } from "@/packs/finance/lib/order-fx-db";
import type { FxDeps } from "@/lib/fx";
import { 结算状态值 } from "@/lib/project/order-amount";
import { 核对算式 } from "@/lib/money-formula";
import {
  填结算动作, 确认结算动作, 撤销结算动作, 改已开票动作, 结算来源,
  结算关着话, 不能填结算话, 不能撤销结算话, 项目不在话, 不是订单话, 异常项目话, 已确认不能填话, 没填不能确认话, 没确认不能撤销话, 没确认不能改开票话, 改开票要原因话, 改开票原因太长话,
  撤销要原因话, 原因太长话, 原因上限, 币种必填话, 币种不认话, 金额格式话, 金额负数话, 金额零话, 金额太大话, 小数位话,
  提成已固定不能改底价话, 本人填过底价话, 填数对不上话, 确认数对不上话, 撤销确认对不上话, 退回已更正提成动作,
} from "@/lib/project/settle-words";
import type { 包库型 } from "@/lib/pack-db";

/** 谁在操作：id、角色、名字（名字写进留痕） */
export type 结算操作人 = 谁 & { name: string };

/** 结算状态（库里 Project.settleStatus）：空 = 没填；待确认；已确认 */
export type 结算状态 = "待确认" | "已确认" | null;

/** 填结算的入参。结算金额、币种必填；已开票金额、底价不传 = 不动，传 null = 清空 */
export type 结算填入 = {
  /** 结算金额：> 0 的有限数；负数拒、0 拒（拆单没写 0 怎么算，先拒并说明），最多两位小数 */
  结算金额: number;
  /** 结算币种：必填，不许空；只认系统支持的币种代码（CNY / USD …，小写自动转大写） */
  币种: string;
  /** 已开票金额：> 0；null = 清空，不传 = 不动；币种跟合同币种，不另存 */
  已开票金额?: number | null;
  /** 底价（沿用项目底价那一格 EntCommission.basePrice，币种记 = 结算币种）：> 0 或 null 清空，不传 = 不动；提成已固定的不许改 */
  底价?: number | null;
  /**
   * 页面打开时看到的结算金额、币种、底价（和币种）、已开票金额（防「别人刚改的被我盖回去」）：传了就和库里比，不一样一律拒（填数对不上话），库里不动。
   * 页面（server action）必传；不传 = 不查（只给不经页面的脚本、老用例用）
   */
  看到的?: 填看到的;
  /**
   * 数是按算式算出来的（1218A T-0507）：{ 结算金额?: 原式, 底价?: 原式 }。传了服务端自己再算一遍，对不上就拒；原式写进操作日志（结算金额的写摘要和明细，底价的只写明细，摘要里不露底价）。不传 = 没用算式
   */
  算式?: { 结算金额?: string; 底价?: string };
  /** 外币结算、自动没取到汇率时，同一张表里一起填的汇率和原因（回款汇率 + 财务管理都开着才用；取到了就不用） */
  汇率?: { rate?: unknown; reason?: unknown };
};

/** 填结算时页面看到的五样：没有的传 null（库里也空才算对得上）；底价币种只在有底价时比 */
export type 填看到的 = { 结算金额: number | null; 币种: string | null; 底价: number | null; 底价币种: string | null; 已开票金额: number | null };

/** 三个函数共有的返回里带的项目信息（刷新页面用） */
export type 结算项目信息 = { name: string; customerId: string };

/** 填 / 确认 / 撤销的成功返回 */
export type 结算成功 = 结算项目信息 & {
  /** 这次有没有真的改库（没变 = false，不写留痕） */
  变了: boolean;
  /** 操作之后项目的结算状态 */
  状态: 结算状态;
};
export type 填结算成功 = 结算成功 & {
  /** 填的时候不会固定提成（固定只在确认、确认后补底价那一刻发生），恒 false；留着让界面和确认返回同一个形状 */
  固定了提成: boolean;
  /** 同表手录了、这次又自动取到：用手录的，话里说当天中间价 */
  汇率话?: string;
};
export type 确认结算成功 = 结算成功 & {
  /** 这次确认当场固定了提成（底价已有）；没有底价 = false，补底价那刻再固定 */
  固定了提成: boolean;
  /** 没固定的原因（给界面说一句）：底价没填 / 提成线下结清 / 待判定 / 异常 / 币种对不上 / 之前已固定；固定了或没变 = 空 */
  没固定原因?: string;
};
export type 撤销结算成功 = 结算成功 & {
  /** 撤销时一起退回的、因这次确认才固定的提成条数（0 或 1） */
  退回提成: number;
  /** 结算以后合同或付款阶段改过、没能照原样写回时给人看的话 */
  付款阶段说明?: string;
};
export type 结算结果<T> = ({ ok: true } & T) | { ok: false; error: string; /** 要在界面里手录汇率 + 原因（没取到 / 不知哪天 / 缺原因 / 太长 / 不合法） */ 需手录汇率?: true };

const 异常结局 = "异常状态";
type 错 = { ok: false; error: string };
const 拒 = (error: string): 错 => ({ ok: false, error });

/**
 * 确认之后谁能直接改结算金额 / 币种 / 已开票金额：现在没有人（E-1254 方案 A：填错了由系统管理员撤销确认，改好再确认）。
 * Even 回 B（确认后财务自己可以直接改、每次留记录）时只改这一处：返回 true 的人，填结算在已确认状态下也放行（仍记留痕）
 */
export function 确认后能直接改(_me: 谁, _org: Awaited<ReturnType<typeof 权限组织>>): boolean {
  return false;
}

const 金额上限 = 1e12;
const 两位 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const 值字 = (n: number | null | undefined, 币?: string | null) => (n == null ? "空" : 金额(n, 币 || undefined));

/** 一格钱的校验：必须是 > 0 的有限数、最多两位小数；返回一句话，没问题 = null */
function 金额问题(v: unknown, 名: string): string | null {
  if (typeof v !== "number" || !Number.isFinite(v)) return 金额格式话(名);
  if (v < 0) return 金额负数话(名);
  if (v === 0) return 金额零话(名);
  if (v > 金额上限) return 金额太大话(名);
  if (Math.abs(v * 100 - Math.round(v * 100)) > 1e-6) return 小数位话(名);
  return null;
}

const 币同 = (a: string | null | undefined, b: string | null | undefined) => (a ?? "").trim().toUpperCase() === (b ?? "").trim().toUpperCase();
const 钱同 = (a: number | null | undefined, b: number | null | undefined) => (a == null ? null : 两位(a)) === (b == null ? null : 两位(b));

/** 入参里的「看到的」：没传 = undefined（不查）；传了但格式不对 = null（按对不上拒）；否则规整后的五样 */
function 规整填看到的(x: unknown): 填看到的 | null | undefined {
  if (x === undefined) return undefined;
  if (!x || typeof x !== "object") return null;
  const o = x as Record<string, unknown>;
  const 数 = (v: unknown): number | null | "坏" => (v === null ? null : typeof v === "number" && Number.isFinite(v) ? v : "坏");
  const 串 = (v: unknown): string | null | "坏" => (v === null || v === undefined ? null : typeof v === "string" ? v : "坏");
  const [a, b, c, d, e] = [数(o.结算金额), 串(o.币种), 数(o.底价), 串(o.底价币种), 数(o.已开票金额)];
  if (a === "坏" || b === "坏" || c === "坏" || d === "坏" || e === "坏") return null;
  return { 结算金额: a, 币种: b, 底价: c, 底价币种: d, 已开票金额: e };
}

/**
 * 库里现在的五样和页面看到的是不是一样（金额按两位小数比、币种忽略大小写；底价币种没记 = 项目币种，只在有底价时比）。
 * 填 / 确认的是财务和系统管理员，隐藏结算底价（T-0696）对他们不生效：底价照核。隐 参数留给不核底价的调用方
 */
function 填看到的对得上(看: 填看到的, p: 项目行, c: { basePrice: number | null; basePriceCurrency: string | null } | null, 隐 = false): boolean {
  return 钱同(p.settleAmount, 看.结算金额) && ((p.settleCurrency ?? null) === null ? 看.币种 == null || 看.币种 === "" : 币同(p.settleCurrency, 看.币种))
    && 钱同(p.invoicedAmount, 看.已开票金额)
    && (隐 || (钱同(有效底价(c?.basePrice), 有效底价(看.底价)) && (!c || 有效底价(c.basePrice) == null || !看.底价币种 || 币同(c.basePriceCurrency || p.currency, 看.底价币种))));
}

/** 填的入参整体校验：返回规整后的值或一句话 */
function 校验填入(填: unknown): { ok: true; 值: { 结算金额: number; 币种: string; 已开票金额?: number | null; 底价?: number | null; 算式?: { 结算金额?: string; 底价?: string } } } | 错 {
  if (!填 || typeof 填 !== "object") return 拒("要填什么？");
  const x = 填 as Record<string, unknown>;
  const 金额错 = 金额问题(x.结算金额, "结算金额");
  if (金额错) return 拒(金额错);
  const 币 = typeof x.币种 === "string" ? x.币种.trim().toUpperCase() : "";
  if (!币) return 拒(币种必填话);
  if (!是币种(币)) return 拒(币种不认话(币));
  const 值: { 结算金额: number; 币种: string; 已开票金额?: number | null; 底价?: number | null; 算式?: { 结算金额?: string; 底价?: string } } = { 结算金额: 两位(x.结算金额 as number), 币种: 币 };
  for (const [键, 名] of [["已开票金额", "已开票金额"], ["底价", "底价"]] as const) {
    if (x[键] === undefined) continue;
    if (x[键] === null) { 值[键] = null; continue; }
    const 错 = 金额问题(x[键], 名);
    if (错) return 拒(错);
    值[键] = 两位(x[键] as number);
  }
  // 算式：服务端再算一遍，对不上拒；原式只在对上时留下（写日志）
  if (x.算式 !== undefined && x.算式 !== null) {
    if (typeof x.算式 !== "object") return 拒("算式格式不对，请刷新页面重填");
    const 算 = x.算式 as Record<string, unknown>;
    const 留: { 结算金额?: string; 底价?: string } = {};
    for (const 键 of ["结算金额", "底价"] as const) {
      if (算[键] === undefined || 算[键] === null) continue;
      const 核 = 核对算式(算[键], 值[键], 键, 金额上限);
      if ("话" in 核) return 拒(核.话);
      if (核.原式 !== null) 留[键] = 核.原式;
    }
    if (留.结算金额 || 留.底价) 值.算式 = 留;
  }
  return { ok: true, 值 };
}

const 项目列 = {
  id: true, name: true, customerId: true, ownerId: true, phase: true, result: true, deletedAt: true, currency: true,
  settleAmount: true, settleCurrency: true, settleStatus: true, settleSource: true, settleById: true, settleAt: true, settleConfirmedById: true, settleConfirmedAt: true,
  invoicedAmount: true, commissionOfflineSettledAt: true, commissionOfflinePendingAt: true,
} satisfies Prisma.ProjectSelect;
type 项目行 = Prisma.ProjectGetPayload<{ select: typeof 项目列 }>;

/** 三个函数共用的开头：开关 → 企业版 → 视图写拦 → 身份。返回 org 或拒 */
async function 开头(me: 结算操作人, 谁能: "填" | "撤"): Promise<{ ok: true; org: Awaited<ReturnType<typeof 权限组织>> } | 错> {
  // 结算开着() 已含企业版（新功能开着 = 企业版 + 授权 + 开关显式 true），不另判企业版()
  if (!结算开着()) return 拒(结算关着话);
  await 视图写拦("Project.settle");
  const org = await 权限组织();
  if (谁能 === "填" ? !能填结算(me, org) : !能撤销结算确认(me, org)) return 拒(谁能 === "填" ? 不能填结算话 : 不能撤销结算话);
  return { ok: true, org };
}

/** 找项目（按我的读范围；看不到的、真删了的回「不在了」）并核阶段：只许订单阶段、没删、不是异常状态 */
async function 找订单(tx: 包库型<"财务">, projectId: string): Promise<{ ok: true; p: 项目行 } | 错> {
  const p = await 事务里读("财务", "项目", tx).project.findUnique({ where: { id: String(projectId ?? "") }, select: 项目列 });
  if (!p || p.deletedAt) return 拒(项目不在话);
  if (p.phase !== "订单") return 拒(不是订单话);
  if (p.result === 异常结局) return 拒(异常项目话);
  return { ok: true, p };
}

const 状态of = (s: string | null): 结算状态 => (s === 结算状态值.已确认 ? "已确认" : s === 结算状态值.待确认 ? "待确认" : null);

/**
 * 填结算（存待确认）。已确认的不许填结算金额 / 底价（确认后不能直接改；要系统管理员先撤销确认）；确认后只有「改已开票金额」（改已开票金额，另一个入口）能动已开票金额；填的和库里一样 = 没变、不写留痕。
 * 底价传了就写（沿用 EntCommission.basePrice，币种记结算币种）；提成已固定的底价不许改。同一事务写项目、底价、留痕
 */
export async function 填结算(me: 结算操作人, projectId: string, 填: 结算填入, 现在: Date = new Date(), 取汇率deps?: Partial<FxDeps>): Promise<结算结果<填结算成功>> {
  const 头 = await 开头(me, "填");
  if (!头.ok) return 头;
  const 验 = 校验填入(填);
  if (!验.ok) return 验;
  const 值0 = 验.值;
  const 看 = 规整填看到的((填 as { 看到的?: unknown }).看到的);
  if (看 === null) return 拒(填数对不上话);
  // 外币结算：先在事务外自动取汇率（开关没开 / 人民币 / 已有率 = 不取）
  const 预取 = await 结算汇率预取(String(projectId ?? ""), 验.值.币种, 取汇率deps);
  let 改了底价 = false;
  const 果0 = await 结算写(() => 查完再写((tx) => 看全部(async () => {
    改了底价 = false;
    const 找 = await 找订单(tx, projectId);
    if (!找.ok) return 找;
    const p = 找.p;
    if (p.settleStatus === 结算状态值.已确认 && !确认后能直接改(me, 头.org)) return 拒(已确认不能填话);
    const c = await tx.entCommission.findUnique({ where: { projectId: p.id } });
    // 有有效发票的项目（凭证开着）：页面上的已开票金额是发票合计，对账按它比；已开票金额不再从这里写（要改去改发票）
    const 发 = await 发票已开票合计(tx, p);
    if (看 && !填看到的对得上(看, 发 ? { ...p, invoicedAmount: 发.数 } : p, c)) return 拒(填数对不上话);
    if (发 && 值0.已开票金额 !== undefined && !钱同(值0.已开票金额, 发.数)) return 拒(已开票跟发票走话);
    const 值 = 发 && 值0.已开票金额 !== undefined ? { ...值0, 已开票金额: undefined } : 值0;
    const 前 = { 结算金额: p.settleAmount, 币种: p.settleCurrency, 状态: 状态of(p.settleStatus), 已开票金额: p.invoicedAmount, 底价: c?.basePrice ?? null };
    let 要改底价 = 值.底价 !== undefined;
    // 提成已固定：底价不许改；底价同值、只换币种也不许（已固定行的底价币种要和固定时一致，提成币种按它走）
    if (要改底价 && c?.fixedAt && ((c.basePrice ?? null) !== 值.底价 || (值.底价 != null && (c.basePriceCurrency || p.currency) !== 值.币种))) return 拒(提成已固定不能改底价话);
    // 负责人本人填过的底价，财务不能改、不能清（E-1540 第 5 条）：换数、同值换币种都算改；没动底价、同值同币种照常存结算，底价那一行不写
    if (要改底价 && me.id !== p.ownerId && !(await 财务能写底价(tx, p.ownerId, c, 头.org))) {
      if (!钱同(c?.basePrice, 值.底价) || (c?.basePriceCurrency || p.currency) !== 值.币种) return 拒(本人填过底价话);
      要改底价 = false;
    }
    const 新开票 = 值.已开票金额 === undefined ? p.invoicedAmount : 值.已开票金额;
    const 新底价 = 要改底价 ? (值.底价 ?? null) : (c?.basePrice ?? null);
    const 底价币种变 = 要改底价 && 值.底价 != null && (c?.basePriceCurrency ?? null) !== 值.币种;
    const 没变 = p.settleAmount === 值.结算金额 && p.settleCurrency === 值.币种 && p.settleStatus === 结算状态值.待确认
      && (p.invoicedAmount ?? null) === (新开票 ?? null) && (!要改底价 || ((c?.basePrice ?? null) === (值.底价 ?? null) && !底价币种变));
    // 外币结算没有汇率就拦（回款汇率 + 财务管理都开着才管；取到的 / 同表手录的落一行，都在写项目之前判）
    const 汇率提示: { 话?: string } = {};
    const 汇率错 = await 结算汇率门(tx, me, p, 值.币种, 预取, 填.汇率, 现在, 汇率提示);
    if (汇率错) return { ok: false as const, error: 汇率错, 需手录汇率: true as const };
    const 信息 = { name: p.name, customerId: p.customerId };
    if (没变) return { ok: true as const, ...信息, 变了: false, 状态: 状态of(p.settleStatus), 固定了提成: false, ...(汇率提示.话 ? { 汇率话: 汇率提示.话 } : {}) };
    // 写入条件带上刚读到的几样：就算读和写之间有别处改过，也只会改到 0 行，不会盖回去
    const 写 = await tx.project.updateMany({
      where: { id: p.id, settleAmount: p.settleAmount, settleCurrency: p.settleCurrency, settleStatus: p.settleStatus, invoicedAmount: p.invoicedAmount },
      data: {
        settleAmount: 值.结算金额, settleCurrency: 值.币种, settleStatus: 结算状态值.待确认, settleSource: 结算来源.财务填,
        settleById: me.id, settleAt: 现在, settleConfirmedById: null, settleConfirmedAt: null,
        ...(值.已开票金额 !== undefined ? { invoicedAmount: 值.已开票金额 } : {}),
      },
    });
    if (!写.count) return 拒(填数对不上话);
    if (要改底价 && (c ? c.basePrice !== (值.底价 ?? null) || 底价币种变 : 值.底价 != null)) {
      改了底价 = true;
      await tx.entCommission.upsert({
        where: { projectId: p.id },
        create: { projectId: p.id, basePrice: 值.底价 ?? null, basePriceCurrency: 值.底价 == null ? null : 值.币种, updatedById: me.id },
        update: { basePrice: 值.底价 ?? null, basePriceCurrency: 值.底价 == null ? null : 值.币种, updatedById: me.id },
      });
      // 填上底价：同项目的「补底价」提醒标已读（同 存项目底价）
      if (值.底价 != null) await tx.entNotice.updateMany({ where: { dedupeKey: 补底价键(p.id), readAt: null }, data: { readAt: 现在 } });
    }
    const 后 = { 结算金额: 值.结算金额, 币种: 值.币种, 状态: "待确认" as const, 已开票金额: 新开票 ?? null, 底价: 新底价 };
    await tx.auditLog.create({
      data: {
        userId: me.id, userName: me.name, action: 填结算动作, entity: "Project", entityId: p.id, at: 现在,
        summary: `项目「${p.name}」填结算：结算金额 ${值字(前.结算金额, 前.币种)} → ${值字(后.结算金额, 后.币种)}（待确认）${值.算式?.结算金额 ? `，结算金额按算式 ${值.算式.结算金额}` : ""}`,
        detail: JSON.stringify({ 改前: 前, 改后: 后, 负责人: p.ownerId, ...(值.算式 ? { 算式: 值.算式 } : {}) }),
      },
    });
    return { ok: true as const, ...信息, 变了: true, 状态: "待确认" as const, 固定了提成: false, ...(汇率提示.话 ? { 汇率话: 汇率提示.话 } : {}) };
  })));
  if (果0.ok && 改了底价) await 底价低了告财务(String(projectId), 现在);
  return 果0;
}

/** 改已开票金额页面看到的两样：已开票金额、结算金额（防「别人刚改的被我盖回去」；传了就和库里比，不一样一律拒） */
export type 开票看到的 = { 已开票金额: number | null; 结算金额: number | null };

/**
 * 确认之后改「已开票金额」（E-1254 只锁结算金额，开票常在确认之后分次发生，所以另开这一个入口）：
 * 同 填结算 的开关 / 视图写拦 / 身份（财务名单 + 系统管理员）；只许订单阶段、没删、非异常、**已确认**的项目；
 * 只写 invoicedAmount（> 0 或 null 清空），不动结算状态、确认人、确认时刻、结算金额、提成（含上线前已固定 / 历史迁移的）；留痕 settle-invoiced（旧值新值）。
 * 没确认的走「填结算」（一起填，不要原因）。页面必传 看到的；不传 = 不查（只给脚本、老用例）
 * 原因必填（1215A-01，暂停表 297）：改和清空都一样，trim 后不能空、最多 200 字；没确认的项目先回「没确认」，不查原因；原因写进留痕 detail.原因
 */
export async function 改已开票金额(me: 结算操作人, projectId: string, 新值: number | null, 看到的?: 开票看到的, 原因?: string, 现在: Date = new Date()): Promise<结算结果<结算成功>> {
  const 头 = await 开头(me, "填");
  if (!头.ok) return 头;
  if (新值 !== null) {
    const 错 = 金额问题(新值, "已开票金额");
    if (错) return 拒(错);
  }
  const 值 = 新值 === null ? null : 两位(新值);
  const 说 = typeof 原因 === "string" ? 原因.trim() : "";
  let 看: 开票看到的 | undefined;
  if (看到的 !== undefined) {
    const o = 看到的 as unknown as Record<string, unknown> | null;
    const 数 = (v: unknown) => (v === null ? null : typeof v === "number" && Number.isFinite(v) ? v : "坏");
    const a = o && typeof o === "object" ? 数(o.已开票金额) : "坏", b = o && typeof o === "object" ? 数(o.结算金额) : "坏";
    if (a === "坏" || b === "坏") return 拒(填数对不上话);
    看 = { 已开票金额: a, 结算金额: b };
  }
  return 结算写(() => 查完再写((tx) => 看全部(async () => {
    const 找 = await 找订单(tx, projectId);
    if (!找.ok) return 找;
    const p = 找.p;
    if (p.settleStatus !== 结算状态值.已确认) return 拒(没确认不能改开票话);
    if (!说) return 拒(改开票要原因话);
    if ([...说].length > 原因上限) return 拒(改开票原因太长话);
    const 发 = await 发票已开票合计(tx, p);
    if (看 && !(钱同(发 ? 发.数 : p.invoicedAmount, 看.已开票金额) && 钱同(p.settleAmount, 看.结算金额))) return 拒(填数对不上话);
    if (发) return 拒(已开票跟发票走话);
    const 信息 = { name: p.name, customerId: p.customerId };
    if (钱同(p.invoicedAmount, 值)) return { ok: true as const, ...信息, 变了: false, 状态: "已确认" as const };
    // 写入条件带上刚读到的几样：读和写之间别处改过 = 改到 0 行，不会盖回去
    const 写 = await tx.project.updateMany({
      where: { id: p.id, settleStatus: 结算状态值.已确认, invoicedAmount: p.invoicedAmount, settleAmount: p.settleAmount },
      data: { invoicedAmount: 值 },
    });
    if (!写.count) return 拒(填数对不上话);
    await tx.auditLog.create({
      data: {
        userId: me.id, userName: me.name, action: 改已开票动作, entity: "Project", entityId: p.id, at: 现在,
        summary: `项目「${p.name}」改已开票金额：${值字(p.invoicedAmount)} → ${值字(值)}，原因：${说}`,
        detail: JSON.stringify({ 改前: { 已开票金额: p.invoicedAmount }, 改后: { 已开票金额: 值 }, 原因: 说, 负责人: p.ownerId }),
      },
    });
    return { ok: true as const, ...信息, 变了: true, 状态: "已确认" as const };
  })));
}

/** 确认结算时页面上看到的结算金额、币种、底价（和库里对不上就拒，提示刷新）。底价必传：没填传 null（库里也空才算对得上）；底价币种可不传，传了就和库里底价币种比 */
export type 确认看到的 = { 结算金额: number; 币种: string; 底价: number | null; 底价币种?: string | null };

/** 结算确认 / 撤销落库后应收跟着变，付款阶段合计调过去（T-1056） */
async function 调完<T>(me: 结算操作人, projectId: string, 做: Promise<结算结果<T>>, 不用调: () => boolean = () => false): Promise<结算结果<T>> {
  const r = await 做;
  if (r.ok && !不用调()) await 调平付款阶段(me, String(projectId ?? ""));
  return r;
}

/**
 * 确认结算（待确认 → 已确认）。财务可确认自己填的（填和确认可以是同一个人，两步都留痕）；
 * 选项.自动取汇率（核对表导入传，T-0807）：外币没有赢单日汇率时，先在事务外按进订单那天取，同一事务里先落汇率、再确认、再固定；取不到 / 不知道哪天照拒，别人刚填的不盖。不传 = 没有就拒（页面）。
 * 选项.核对码（页面必传，没有就传空串，T-0882）：打开页面时服务端给的（settle-confirm-preview.ts）。费用、公式、比例、口径、外币单结算币种的汇率在那之后变过 = 对不上，拒，不照新数固定。
 *   不传 = 不比（核对表导入、脚本：没有弹框可看）；「每人选结算口径」关着只比外币单的汇率（T-0890），人民币单和原来一样。
 * 底价已有 → 同一事务当场固定提成；没有底价 → 先不固定，补了底价当场固定。并发两次确认只成一笔：条件更新 + 写事务串行，后到的看到已确认回「没变」。
 */
export async function 确认结算(me: 结算操作人, projectId: string, 看到的: 确认看到的, 现在: Date = new Date(), 选项: { 自动取汇率?: Partial<FxDeps>; 核对码?: string } = {}): Promise<结算结果<确认结算成功>> {
  const 头 = await 开头(me, "填");
  if (!头.ok) return 头;
  // 页面上看到的金额和币种：缺 / 格式不对按对不上算（防两个人同时在改、或页面是旧的：确认的一定是眼前这个数）
  const 看 = 看到的 && typeof 看到的 === "object" && typeof 看到的.结算金额 === "number" && Number.isFinite(看到的.结算金额) && typeof 看到的.币种 === "string"
    && (看到的.底价 === null || (typeof 看到的.底价 === "number" && Number.isFinite(看到的.底价)))
    ? { 结算金额: 两位(看到的.结算金额), 币种: 看到的.币种.trim().toUpperCase(), 底价: 看到的.底价 === null ? null : 两位(看到的.底价), 底价币种: typeof 看到的.底价币种 === "string" ? 看到的.底价币种.trim().toUpperCase() : null } : null;
  if (!看) return 拒(确认数对不上话);
  const 预取 = 选项.自动取汇率 ? await 结算汇率预取(String(projectId ?? ""), 看.币种, 选项.自动取汇率) : null;
  // 没固定时的提示按点确认的人遮（T-0836）；读组织、费用项走全局库连接，进事务之前先算好
  const 只看得到 = await 预告只看得到(me);
  // 财务板块开着：结算前登记的待确认退款单同一事务里重核；老单与否要在事务外读（单连接）
  const 板块 = 财务板块开着(), 老 = 板块 ? await 老单吗(String(projectId ?? "")) : false;
  let 盖不住: string[] = [];
  const 果 = await 调完<确认结算成功>(me, projectId, 结算写(() => 查完再写((tx) => 看全部(async () => {
    const 找 = await 找订单(tx, projectId);
    if (!找.ok) return 找;
    const p = 找.p;
    const 信息 = { name: p.name, customerId: p.customerId };
    const 底 = await tx.entCommission.findUnique({ where: { projectId: p.id }, select: { basePrice: true, basePriceCurrency: true } });
    // 隐藏结算底价不藏财务 / 系统管理员（T-0696）：确认的是财务 / 系统管理员，结算卡给他们底价，底价照核
    // 旧的 0 和没填一样：库里和页面两边都过 有效底价
    const 底价对得上 = (钱同(有效底价(底?.basePrice), 有效底价(看.底价))
      && (有效底价(看.底价) == null || !看.底价币种 || ((底?.basePriceCurrency || p.currency || "").toUpperCase() === 看.底价币种)));
    const 对得上 = p.settleAmount != null && 两位(p.settleAmount) === 看.结算金额 && (p.settleCurrency ?? "").toUpperCase() === 看.币种 && 底价对得上;
    if (p.settleStatus === 结算状态值.已确认) return 对得上 ? { ok: true as const, ...信息, 变了: false, 状态: "已确认" as const, 固定了提成: false } : 拒(确认数对不上话);
    if (p.settleStatus !== 结算状态值.待确认 || p.settleAmount == null) return 拒(没填不能确认话);
    if (!对得上) return 拒(确认数对不上话);
    const 汇率错 = (预取 && p.settleCurrency ? await 结算汇率门(tx, me, p, p.settleCurrency, 预取, undefined, 现在) : null) ?? (await 确认汇率门(tx, p.id, p.settleCurrency));
    if (汇率错) return 拒(汇率错);
    // 人看到的弹框和现在算出来的不是一回事（别人刚改过费用、公式、比例、口径，或页面是旧的没带）：拒，页面刷新后看了新的再点
    const 变话 = 选项.核对码 === undefined ? null : await 预告变了话(tx, me, p.id, 只看得到, 选项.核对码);
    if (变话) return 拒(变话);
    const 照 = 板块 ? await 结算前照一份(tx, p.id) : null;
    // 条件更新：写事务独占，到这里没人能插进来；改到 0 行（别处刚确认）按「没变」回、不重复固定、不重复记日志
    const 改 = await tx.project.updateMany({
      where: { id: p.id, settleStatus: 结算状态值.待确认 },
      data: { settleStatus: 结算状态值.已确认, settleConfirmedById: me.id, settleConfirmedAt: 现在 },
    });
    if (!改.count) return { ok: true as const, ...信息, 变了: false, 状态: "已确认" as const, 固定了提成: false };
    await 锁结算汇率(tx, p.id, p.settleCurrency, me.id, 现在); // 同事务锁住结算币种那行汇率（两个开关都开才锁）
    // 固定时刻 = 确认时刻（同一个 现在）：撤销时靠「固定时刻 >= 确认时刻」认出是这次确认固定的
    const 固定了 = await 固定实际提成(tx, p.id, 现在, true);
    const 原因 = 固定了 ? undefined : await 没固定的原因(tx, p, false, false, 只看得到);
    if (照) {
      盖不住 = await 结算后理退款(tx, me, p, 老, 现在);
      await 存结算快照(tx, p.id, 照, 现在, 盖不住);
    }
    await tx.auditLog.create({
      data: {
        userId: me.id, userName: me.name, action: 确认结算动作, entity: "Project", entityId: p.id, at: 现在,
        summary: `项目「${p.name}」确认结算：${值字(p.settleAmount, p.settleCurrency)}${固定了 ? "，提成已按它固定" : ""}`,
        detail: JSON.stringify({ 改前: { 状态: 状态of(p.settleStatus) }, 改后: { 状态: "已确认", 结算金额: p.settleAmount, 币种: p.settleCurrency, 确认人: me.id, 确认时刻: 现在.toISOString() }, 固定了提成: 固定了, 负责人: p.ownerId }),
      },
    });
    return { ok: true as const, ...信息, 变了: true, 状态: "已确认" as const, 固定了提成: 固定了, ...(原因 ? { 没固定原因: 原因 } : {}) };
  }))));
  if (果.ok) await 结算对一下(String(projectId));
  if (果.ok) await 底价低了告财务(String(projectId), 现在);
  if (果.ok && 盖不住.length) await 通知作废(String(projectId), 盖不住, "结算确认");
  return 果;
}

/**
 * 撤销确认（已确认 → 待确认）：只有系统管理员；原因必填（最多 200 字）；清掉确认人和确认时刻。
 * 提成：只退回「因这次确认才固定」的（固定时刻 >= 确认时刻），同一事务、留痕；固定时刻早于确认时刻的（上线前已固定）照撤、提成不动。
 */
export async function 撤销确认结算(me: 结算操作人, projectId: string, 原因: string, 看到的确认时刻: number, 现在: Date = new Date()): Promise<结算结果<撤销结算成功>> {
  const 头 = await 开头(me, "撤");
  if (!头.ok) return 头;
  const 说 = typeof 原因 === "string" ? 原因.trim() : "";
  if (!说) return 拒(撤销要原因话);
  if ([...说].length > 原因上限) return 拒(原因太长话);
  const 板块 = 财务板块开着(), 老 = 板块 ? await 老单吗(String(projectId ?? "")) : false;
  const 回来了: string[] = [];
  let 写回 = false, 盖不住: string[] = [];
  const 果 = await 调完<撤销结算成功>(me, projectId, 结算写(() => 查完再写((tx) => 看全部(async () => {
    const 找 = await 找订单(tx, projectId);
    if (!找.ok) return 找;
    const p = 找.p;
    if (p.settleStatus !== 结算状态值.已确认) return 拒(没确认不能撤销话);
    // 页面上看到的是不是库里现在这一次确认（别人撤了又重新确认过 = 时刻不同；缺 / 不是数按对不上）
    // 确认时刻为空的已确认行（早期手工造的）：页面按 0 传，库里也空才算对得上；历史迁移脚本现在写了确认时刻（settle-history.ts），和普通确认一样按时刻比
    const 库里确认时刻 = p.settleConfirmedAt ? p.settleConfirmedAt.getTime() : 0;
    if (typeof 看到的确认时刻 !== "number" || 看到的确认时刻 !== 库里确认时刻) return 拒(撤销确认对不上话);
    const c = await tx.entCommission.findUnique({ where: { projectId: p.id }, select: { fixedAt: true, fixedDeal: true, fixedBase: true, fixedRateBase: true, fixedRatePremium: true, fixedTotal: true, basePriceCurrency: true, fixedMode: true, fixedRateAmount: true, fixedCurrency: true, fixedPremiumTiers: true, fixedTierFxRate: true, fixedFormula: true } });
    const 本次固定 = !!c?.fixedAt && !!p.settleConfirmedAt && c.fixedAt.getTime() >= p.settleConfirmedAt.getTime();
    // 结算确认之前就固定了的（老单）：照撤，提成一分不动（下面只在 本次固定 时清固定列）
    const 改 = await tx.project.updateMany({
      where: { id: p.id, settleStatus: 结算状态值.已确认 },
      data: { settleStatus: 结算状态值.待确认, settleConfirmedById: null, settleConfirmedAt: null },
    });
    if (!改.count) return 拒(没确认不能撤销话);
    await 解锁赢单汇率(tx, p.id); // 赢单日汇率跟着解锁（1217A-191）
    if (本次固定) {
      // 被「更正实际提成」改过的：清掉之前留一条只有系统管理员看得到的记录（操作日志页，不进客户历史变更），写明退回的原金额和按算式本来的金额
      const 算式 = c ? 固定行算式合计(c) : null;
      // 固定的提成是按固定时的底价币种记的（没记 = 项目币种）；确认时成交币种可能已换成结算币种，原金额的币种不能取项目币种
      const 固定币种 = (c?.fixedMode ? c.fixedCurrency : c?.basePriceCurrency) || p.currency;
      if (c?.fixedTotal != null && 算式 != null && 两位(算式) !== 两位(c.fixedTotal)) {
        await tx.auditLog.create({
          data: {
            userId: me.id, userName: me.name, action: 退回已更正提成动作, entity: "Project", entityId: p.id, at: 现在,
            summary: `撤销结算确认退回了被更正过的提成：原金额 ${值字(c.fixedTotal, 固定币种)}（按算式本来是 ${值字(算式, 固定币种)}），项目「${p.name}」`,
            detail: JSON.stringify({ 原金额: c.fixedTotal, 按算式: 算式, 币种: 固定币种, 撤销人: me.id, 原因: 说 }),
          },
        });
      }
      await tx.entCommission.updateMany({
        where: { projectId: p.id, fixedAt: { not: null } },
        data: 清固定列,
      });
    }
    await tx.auditLog.create({
      data: {
        userId: me.id, userName: me.name, action: 撤销结算动作, entity: "Project", entityId: p.id, at: 现在,
        summary: `项目「${p.name}」撤销结算确认（原因：${说}）${本次固定 ? "，因这次确认固定的提成已退回" : ""}`,
        detail: JSON.stringify({ 原因: 说, 改前: { 状态: "已确认", 确认人: p.settleConfirmedById, 确认时刻: p.settleConfirmedAt?.toISOString() ?? null }, 改后: { 状态: "待确认" }, 退回提成: 本次固定 ? 1 : 0, 负责人: p.ownerId }),
      },
    });
    // 付款阶段照结算前的快照写回、这次结算作废的退款单恢复，都在这一个事务里
    let 说明: string | undefined;
    if (板块) {
      const 还 = await 还原结算前(tx, me, p.id, 老, 库里确认时刻, 现在);
      写回 = 还.写回;
      if (还.改过) 说明 = 阶段话.撤结重算;
      盖不住 = await 撤结后恢复退款(tx, me, p, 还.作废单, 老, 现在, 回来了);
    }
    return { ok: true as const, name: p.name, customerId: p.customerId, 变了: true, 状态: "待确认" as const, 退回提成: 本次固定 ? 1 : 0, ...(说明 ? { 付款阶段说明: 说明 } : {}) };
  }))), () => 写回);
  if (果.ok) await 退款恢复(回来了);
  if (果.ok && 盖不住.length) await 通知作废(String(projectId), 盖不住, "撤销结算");
  if (果.ok) await 结算对一下(String(projectId));
  return 果;
}

/**
 * 结算卡上的「底价」一格（D 单读）：这一格不依赖提成卡（T-0723 前财务看不到提成卡，现在看得到；仍单独给，隐底价等分支不受影响）：
 * 只返回底价、币种、「提成已固定」（只有一个真假，不带提成金额、比例、分配；已固定时底价灰着不让改）。调用方已核过能看这个项目
 */
export async function 读结算底价(db: Pick<包库型<"财务">, "entCommission">, projectId: string): Promise<{ 底价: number | null; 币种: string | null; 已固定: boolean; 记录人: string | null }> {
  const c = await 看全部(() => db.entCommission.findUnique({ where: { projectId }, select: { basePrice: true, basePriceCurrency: true, fixedAt: true, updatedById: true } }));
  const 底价 = 显示底价(c);
  return { 底价, 币种: 底价 == null ? null : c?.basePriceCurrency ?? null, 已固定: !!c?.fixedAt, 记录人: c?.updatedById ?? null };
}
