/**
 * 结算卡（项目详情「合同与财务」订单阶段那一块）和财务页要用的纯函数 + 类型。不碰库，浏览器和服务端共用（金额第一刀·界面，1212A-67D）。
 * 读库的在 settle-card.ts。
 */

import { 金额 } from "@/lib/currency";
import { 有效底价 } from "@/packs/finance/lib/commission";
import type { 赢单汇率块 } from "@/packs/finance/lib/order-fx";
import type { 费用卡 } from "@/packs/finance/lib/fee-card";

export type 结算格状态 = "待确认" | "已确认" | null;

/** 结算卡的数据（服务端按我的身份算好；关着「财务管理」整块不传，界面不摆） */
export type 结算格 = {
  /** 项目在订单阶段（卡片整块只在订单阶段摆；非订单阶段只带开关，给底价改叫法用） */
  订单: boolean;
  金额: number | null;
  币种: string | null;
  状态: 结算格状态;
  /** 确认人名、确认时刻（ISO）；历史迁移直接确认的没有人 */
  确认人: string | null;
  确认于: string | null;
  已开票金额: number | null;
  /** 已开票金额的币种 = 合同币种（没有合同币种落项目币种），和结算币种不同时不算开票% */
  已开票币种: string;
  /** 可开票金额（合同金额 − 居间费 − 其他费用，财务手改以手改值为准，和合同金额同币种 = 已开票币种）：开票% 的分母；合同金额没填 = null */
  可开票金额: number | null;
  /** 可开票金额的币种 = 合同币种（没有落项目币种）；已开票币种和它不同（人民币合同只录了美元发票）时不算开票%、不提醒超开。老数据 / 老用例没有这一项 = 同已开票币种 */
  可开票币种?: string;
  /** 开票%（0–100+，不封顶）：分母（可开票金额）空 / 0 / 币种不同 = null（界面「—」） */
  开票比: number | null;
  /** 底价：null = 这个人不看（看不到提成卡又不是财务名单里的人）；有值时 已固定 = 提成已固定，底价灰着 */
  底价: { 值: number | null; 币种: string | null; 已固定: boolean; /** false = 负责人本人填过，财务只能看（E-1540 第 5 条）；没有这一项（老用例）= 能写 */ 财务能写?: boolean } | null;
  /** 填 / 确认（财务名单 + 系统管理员）；撤销确认（只有系统管理员） */
  能填: boolean;
  能撤销: boolean;
  /** 提成早于这次确认就固定了：撤销不动它（只给能撤销的人） */
  提成早固定?: true;
  /** 现在点「确认」提成会怎样（T-0882，settle-confirm-preview.ts）：服务端按真正固定的同一个判断算好；只有摆「确认」按钮的人、待确认时才有 */
  确认后提成?: { 会固定: boolean; 话: string; /** 不透明，点确认时原样带回（「每人选结算口径」开着才有） */ 核对码?: string };
  /** 上面那句读库出错：「确认」灰着，旁边写这句原因 */
  确认不了?: string;
  /** 赢单日汇率（1217A-191）：回款汇率开着且有外币行才有；看不到金额的人整个结算格都不给，所以这里也没有 */
  赢单汇率?: 赢单汇率块;
  /** 自定义费用字段 + 可开票算式 + 币种不同没减的项数（1217A-196，fee-card.ts）：调用方没传 费用卡取 = 没有这个键 */
  费用卡?: 费用卡;
  /** 平台单还没填过结算、这个人能填时的默认值（T-1162）：没保存不落库；别的情形没有这个键 */
  预填?: 结算预填;
};

export type 结算预填 = { 金额: number; 币种: string; 订单金额: number; /** 已减的退货（财务确认过的） */ 退货: number; /** 填了、财务没确认、没减的 */ 待确认退货: number };

/** 结算金额框下那句「怎么来的」 */
export function 结算预填话(x: 结算预填): string {
  const 钱 = (n: number) => 金额(n, x.币种);
  return `订单金额 ${钱(x.订单金额)}${x.退货 ? ` 减退货 ${钱(x.退货)}` : ""}，保存前不记${x.待确认退货 ? `；退货 ${钱(x.待确认退货)} 财务还没确认，没减` : ""}`;
}

/**
 * 开票%：已开票金额 ÷ 可开票金额 × 100，保留一位小数；超过 100% 照实写，不封顶（Even E-1135 第 2 条 / E-1147：分母是可开票金额，不是结算金额）。
 * 分母空或不大于 0、已开票金额空、两边币种不同（比数没有意义）→ null，界面写「—」
 */
export function 开票百分比(已开票: number | null | undefined, 可开票: number | null | undefined, 已开票币种?: string | null, 可开票币种?: string | null): number | null {
  if (已开票 == null || 可开票 == null || !Number.isFinite(已开票) || !Number.isFinite(可开票) || 可开票 <= 0) return null;
  if (已开票币种 && 可开票币种 && 已开票币种 !== 可开票币种) return null;
  return Math.round((已开票 / 可开票) * 1000) / 10;
}

/** 已开票金额超过可开票金额（同币种才比；任一为空 / 币种不同 = 不提醒）：只提醒一句、不拦（超开、预开票是有的） */
export const 开票超可开票 = (开票: number | null | undefined, 可开票: number | null | undefined, 开票币种?: string | null, 可开票币种?: string | null): boolean =>
  开票 != null && 可开票 != null && Number.isFinite(开票) && Number.isFinite(可开票) && 开票 > 可开票 && (!开票币种 || !可开票币种 || 开票币种 === 可开票币种);
export const 开票超可开票话 = "已开票金额超过可开票金额，请核对；仍可保存。";

/** 开票%用的分母 = 可开票金额（取数在 invoice-amount.ts，不另算；不再要求结算已确认；合同金额没填 = null，开票%显示「—」） */
export { 开票比分母 } from "@/lib/project-core/invoice-amount";

/** 开票%的显示字：「45.5%」；空 = 「—」 */
export const 开票比字 = (n: number | null | undefined): string => (n == null ? "—" : `${n.toLocaleString("en-US", { maximumFractionDigits: 1 })}%`);

/** 填结算框里的前端校验：按 C 单的话术先挡一道（服务端 填结算 再判），返回一句话，没问题 = null */
export const 算式没看懂话 = "算式没看懂，请检查（例：100*0.9+50）";
export function 填结算前端问题(填: { 金额: number | null; 币种: string | null; 认不出?: boolean }): string | null {
  if (填.认不出) return 算式没看懂话;
  if (填.金额 == null || !Number.isFinite(填.金额)) return "请填结算金额";
  if (填.金额 <= 0) return "结算金额要大于 0";
  if (!填.币种) return "请选结算币种";
  return null;
}

/**
 * 确认结算入参「页面上看到的结算金额和币种」的服务端入口校验（server action 的入参来自客户端，类型不可信）：
 * 必须是对象、金额是有限数、币种是字符串，否则返回 null（action 照没传算，由 确认结算 回「数对不上」）。
 */
export function 清看到的(x: unknown): { 结算金额: number; 币种: string; 底价: number | null; 底价币种: string | null } | null {
  if (!x || typeof x !== "object") return null;
  const o = x as Record<string, unknown>;
  // 底价必传：没填 = null；缺或不是数 = 按没传（由 确认结算 回「数对不上」）
  const 底价ok = o.底价 === null || (typeof o.底价 === "number" && Number.isFinite(o.底价));
  if (!(typeof o.结算金额 === "number" && Number.isFinite(o.结算金额) && typeof o.币种 === "string" && 底价ok)) return null;
  return { 结算金额: o.结算金额, 币种: o.币种, 底价: o.底价 as number | null, 底价币种: typeof o.底价币种 === "string" ? o.底价币种 : null };
}

const 同币 = (a: string | null | undefined, b: string | null | undefined) => (a ?? "").trim().toUpperCase() === (b ?? "").trim().toUpperCase();

/** 底价币种和选的结算币种不同（底价有值时才有意义） */
export function 底价币种不同(底价: 结算格["底价"], 结算币种: string | null | undefined): boolean {
  return !!底价 && 有效底价(底价.值) != null && !!底价.币种 && !!结算币种 && !同币(底价.币种, 结算币种);
}

/** 底价预填：币种相同才预填库里的值；不同不预填（让人按新币种重填），返回 null */
export function 底价预填(底价: 结算格["底价"], 选的币种: string): number | null {
  if (!底价 || 底价.值 == null) return null;
  return 底价币种不同(底价, 选的币种) ? null : 底价.值;
}

/** 币种不同不预填时的说明：「原来按 USD 填的 1,000，请按 CNY 重填」；不用说明 = null */
export function 底价重填话(底价: 结算格["底价"], 选的币种: string): string | null {
  return 底价币种不同(底价, 选的币种) && 底价 && 底价.值 != null ? `原来按 ${底价.币种} 填的 ${底价.值.toLocaleString("en-US", { maximumFractionDigits: 2 })}，请按 ${选的币种} 重填` : null;
}

/** 财务能不能动底价这一格：提成没固定、不是负责人本人填的 */
export const 底价可写 = (底价: 结算格["底价"]): boolean => !!底价 && !底价.已固定 && 底价.财务能写 !== false;

/** 底价是负责人本人填的、币种和结算币种不同：财务不能重填，写明请 TA 填；不用说明 = null */
export const 请本人重填话 = (底价: 结算格["底价"], 结算币种: string | null | undefined): string | null =>
  底价 && !底价.已固定 && 底价.财务能写 === false && 底价币种不同(底价, 结算币种) ? `底价由负责人本人填，请 TA 按 ${结算币种} 重填` : null;

/** 摆不摆「补结算底价」：能填、已确认、财务能动这一格，且底价没填 或 底价币种和结算币种不同 */
export function 能补底价(结算: Pick<结算格, "能填" | "状态" | "底价" | "币种">): boolean {
  const 底 = 结算.底价;
  return 结算.能填 && 结算.状态 === "已确认" && 底价可写(底) && (有效底价(底?.值) == null || 底价币种不同(底, 结算.币种));
}
