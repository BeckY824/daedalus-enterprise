/**
 * 推进必填里的财务项（T-0573，Even E-1424 / E-1435，我方 E-1436 已承诺）。纯规则，界面和服务端共用，不碰 prisma。
 *
 * 两步：
 *   ① 首款到账：这一步往下走（点完成节点、看板拖、首页 AI 推、自动推）要首款回款被财务名单里的人确认过
 *   ② 交付结清：结算已确认、已开票、回款收齐，才能点结清
 * 只在「财务确认」开关（finance-proof，凭证开着）开着时才生效；关着 = 一行都不查、不拦、不显示（c2 现状）。
 * 已过这两步的项目不回头拦（只在离开首款到账 / 点结清那一刻判）；停在这两步上还没过的照样要补齐；
 * 例外：财务板块开着时的老单（打开前就到了首款到账或更后面），两道拦只提醒不拦（finance-board/order-age-db 两道拦老单）。
 */
import { 同名们 } from "@/lib/project-core/stage-dict";
import { 回款分母of, 减退款, type 已退款 } from "@/packs/finance/lib/payment-pct";
import { 原到账编号 } from "@/packs/finance/lib/board/money";
import { 折人民币 } from "@/packs/finance/lib/payment-fx";
import { 默认币种 } from "@/lib/currency";
import { 财务等待话, 没人接话 } from "@/lib/project-core/wait-words";
export { 财务等待话 };
import { 首款节点, 是首款节点 } from "@/lib/project-core/first-pay-node";
import { 首款不要回款, 不查开票, 平台结清点了, type 免查数据 } from "@/lib/project/finance-board/gate-rules";

// 单拎在 first-pay-node.ts：节点必填的纯规则只要这一句，不把这份连同凭证换算带进首屏
export { 首款节点, 是首款节点 };
import type { 财务步 } from "@/lib/project-core/wait-words";
export type { 财务步 };

/** 缺项的叫法（拦截记录、提示、通知共用） */
export const 缺项叫法 = {
  首款确认: "首款回款财务确认",
  结算确认: "结算财务确认",
  已开票: "已开票",
  回款收齐: "回款收齐",
  /** 历史项目（非标品）交付结清才要（T-1683） */
  参考底价: "参考底价",
  /** 同上，但还没选产品需求：选成标品就不用填 */
  参考底价没选: "参考底价（没选需求类型的，先选；是标品就不用填）",
  /** 平台单（财务板块开着）：代替已开票和回款收齐 */
  平台结清: "财务点「按实际到账结清」",
  /** 回款汇率开着：已确认的外币回款没汇率（开关打开前确认的历史回款；确认后汇率锁住，要先撤销确认） */
  回款缺汇率: "有一笔外币回款缺汇率，请系统管理员撤销确认，补汇率、财务再确认后即可推",
  分母缺汇率: "合同 / 结算金额的汇率没录，财务补汇率后可推",
  /** 回款汇率关着：已存的汇率一律忽略，币种不同就折不了 */
  汇率关着: "回款与结算币种不同，需系统管理员打开「回款汇率」、财务录汇率后可推",
} as const;

export type 财务数据 = {
  回款们: ReadonlyArray<{ /** 有已退时要带：退款按它找原到账 */ id?: string; amount: number; currency: string; confirmed: boolean; /** 银行手续费（外币，T-1638）：只在判收齐时补上 */ fee?: number; /** 款到日汇率（1 单位外币折人民币）；人民币不用 */ fxRate?: number | null }>;
  结算: { 状态: string | null; 金额: number | null; 币种: string | null };
  合同: { 数: number | null; 币: string | null };
  /** 分母币种（合同 / 结算金额的币种）折人民币的率：赢单日汇率那套；人民币不用传，没录 = null / 不传 */
  分母率?: number | null;
  /** 「回款汇率」开关（payment-fx-switch）：关着 = 已存汇率一律忽略（回款 fxRate 当没有、分母率不用）；不传 = 关 */
  汇率开着?: boolean;
  /** 生效合同的币种数（多合同开着才传，同总览卡）；> 1 且用合同金额当分母 = 币种不同 */
  合同币种数?: number;
  /** 已开票：有效发票合计或已开票金额大于 0 */
  已开票: boolean;
  /** 已确认的退款（财务板块开着才传）：回款收齐按减掉它之后的数判 */
  已退?: readonly 已退款[];
};

/** 首款到账还差：至少一笔回款已被财务名单里的人确认（总控定 1，E-1435「首款支付」；不要求全部确认） */
export function 首款还差(d: Pick<财务数据, "回款们">): string[] {
  return d.回款们.some((r) => r.confirmed) ? [] : [缺项叫法.首款确认];
}

/** 回款收齐用的那几笔：已确认的回款，减掉各自名下已确认的退款、去掉退光的行，再补上银行手续费。退光了 = 没收齐，取消单也一样 */
function 收齐回款(d: Pick<财务数据, "回款们" | "已退">): 财务数据["回款们"] {
  const 确 = d.回款们.filter((x) => x.confirmed);
  const 加费 = (们: 财务数据["回款们"]) => 们.map((x) => (x.fee ? { ...x, amount: Math.round((x.amount + x.fee) * 100) / 100 } : x));
  if (!d.已退?.length) return 加费(确);
  const 退 = d.已退.filter((r) => 确.some((x) => x.id === 原到账编号(r.paymentId)));
  return 加费((减退款(确.map((x) => ({ ...x, id: x.id ?? "" })), 退) as 财务数据["回款们"]).filter((x) => x.amount > 0));
}

/**
 * 回款收齐：已确认的回款合计 ÷ 分母（已确认的结算金额，否则合同金额）≥ 100%（超收算收齐，总控定 2）。已确认的退款从回款里减掉。
 * 回款与分母同币种直接比；不同币种按全站「折人民币」口径两边都折（回款按各笔款到日的率，分母按赢单日的率）；
 * 某笔外币折不出（缺汇率）= 没收齐，并按「回款汇率」开关给缺项文案（关着：已存汇率忽略，写「打开回款汇率」），不静默永远缺。没确认的回款、没分母 = 没收齐。
 */
export function 回款收齐判(d: Pick<财务数据, "回款们" | "结算" | "合同" | "分母率" | "汇率开着" | "合同币种数" | "已退">): { 齐: boolean; 缺汇率?: "回款" | "分母" | "关着" } {
  const 确 = 收齐回款(d);
  if (!确.length) return { 齐: false };
  const 母 = 回款分母of({ 结算: { 订单: true, 状态: d.结算.状态, 金额: d.结算.金额, 币种: d.结算.币种 }, 合同: d.合同, 合同合计币种数: d.合同币种数 });
  if (母.因 || 母.数 == null || !Number.isFinite(母.数) || 母.数 <= 0 || !母.币) return { 齐: false };
  const 比齐 = (合: number, 母数: number) => Number.isFinite(合) && Math.round((合 / 母数) * 1000) / 10 >= 100;
  if (确.every((x) => x.currency === 母.币)) return { 齐: 比齐(确.reduce((s, x) => s + x.amount, 0), 母.数) };
  // 币种不同要折算：回款汇率关着不折（已存的汇率忽略）
  if (!d.汇率开着) return { 齐: false, 缺汇率: "关着" };
  const 折 = 折人民币(确.map((x) => ({ currency: x.currency, amount: x.amount, fxRate: x.fxRate ?? null })));
  if (折.没率几笔 > 0) return { 齐: false, 缺汇率: "回款" };
  const 分母 = 母.币 === 默认币种 ? 母.数 : typeof d.分母率 === "number" && d.分母率 > 0 ? 母.数 * d.分母率 : null;
  if (分母 == null) return { 齐: false, 缺汇率: "分母" };
  return { 齐: 比齐(折.合计, 分母) };
}

export const 回款收齐了 = (d: Pick<财务数据, "回款们" | "结算" | "合同" | "分母率" | "汇率开着" | "合同币种数" | "已退">): boolean => 回款收齐判(d).齐;

/** 交付结清还差（按固定顺序） */
export function 结清还差(d: 财务数据): string[] {
  const 缺: string[] = [];
  if (!(d.结算.状态 === "已确认" && d.结算.金额 != null)) 缺.push(缺项叫法.结算确认);
  if (!d.已开票) 缺.push(缺项叫法.已开票);
  const 收 = 回款收齐判(d);
  if (!收.齐) 缺.push(收.缺汇率 === "回款" ? 缺项叫法.回款缺汇率 : 收.缺汇率 === "分母" ? 缺项叫法.分母缺汇率 : 收.缺汇率 === "关着" ? 缺项叫法.汇率关着 : 缺项叫法.回款收齐);
  return 缺;
}

/** 免：财务板块开着才传（免哪一项见 gate-rules.ts 开头），不传 = 照查 */
export function 财务还差(步: 财务步, d: 财务数据, 免?: 免查数据): string[] {
  if (步 === "首款到账") return 免 && 首款不要回款(免) ? [] : 首款还差(d);
  const 平台 = 免 ? 平台结清点了(免) : null;
  if (平台 != null) return [...结清还差(d).filter((x) => x === 缺项叫法.结算确认), ...(平台 ? [] : [缺项叫法.平台结清])];
  return 结清还差(免 && 不查开票(免) ? { ...d, 已开票: true } : d);
}

/** 只提醒时页面上那句：能往下走，写清还差什么、在等谁；老单只写还差什么，不写等谁 */
export const 财务提醒话 = (w: { 步: 财务步; 缺: readonly string[]; 等谁: readonly string[]; 老单?: true; 没人能打开?: true }): string =>
  `${w.步 === "首款到账" ? "可以往下走" : "可以点交付结清"}，财务还差：${w.缺.join("、")}${w.老单 ? "" : `；${w.等谁.length ? `等财务名单里的${w.等谁.join("、")}处理` : 没人接话(w)}`}`;

/** 拦下时给销售的话：缺什么、在等谁 */
export function 财务拦话(步: 财务步, 缺: readonly string[], 等谁: readonly string[], 没人能打开 = false, 没发成 = ""): string {
  const 头 = 步 === "首款到账" ? "「首款到账」" : "交付结清";
  const 尾 = 没发成 ? 没发成 : 等谁.length ? `已提醒财务名单里的${等谁.join("、")}，等财务处理` : 没人能打开 ? "没有能打开这单的财务，请系统管理员看一下财务名单" : "财务名单里还没有人，请系统管理员在设置里加";
  return `${头}还差财务项：${缺.join("、")}；${尾}，处理好再${步 === "首款到账" ? "推" : "点"}`;
}
