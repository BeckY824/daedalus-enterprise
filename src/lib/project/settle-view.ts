/**
 * 结算卡（项目详情「合同与财务」订单阶段那一块）和财务页要用的纯函数 + 类型。不碰库，浏览器和服务端共用（金额第一刀·界面，1212A-67D）。
 * 读库的在 settle-card.ts。
 */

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
  /** 开票%（0–100+，不封顶）：分母空 / 0 / 币种不同 = null（界面「—」） */
  开票比: number | null;
  /** 底价：null = 这个人不看（看不到提成卡又不是财务名单里的人）；有值时 已固定 = 提成已固定，底价灰着 */
  底价: { 值: number | null; 币种: string | null; 已固定: boolean } | null;
  /** 填 / 确认（财务名单 + 系统管理员）；撤销确认（只有系统管理员） */
  能填: boolean;
  能撤销: boolean;
};

/**
 * 开票%：已开票金额 ÷ 结算金额 × 100，保留一位小数；超过 100% 照实写，不封顶。
 * 分母空或 0、已开票金额空、两边币种不同（比数没有意义）→ null，界面写「—」
 */
export function 开票百分比(已开票: number | null | undefined, 结算: number | null | undefined, 已开票币种?: string | null, 结算币种?: string | null): number | null {
  if (已开票 == null || 结算 == null || !Number.isFinite(已开票) || !Number.isFinite(结算) || 结算 === 0) return null;
  if (已开票币种 && 结算币种 && 已开票币种 !== 结算币种) return null;
  return Math.round((已开票 / 结算) * 1000) / 10;
}

/** 开票%的显示字：「45.5%」；空 = 「—」 */
export const 开票比字 = (n: number | null | undefined): string => (n == null ? "—" : `${n.toLocaleString("en-US", { maximumFractionDigits: 1 })}%`);

/** 填结算框里的前端校验：按 C 单的话术先挡一道（服务端 填结算 再判），返回一句话，没问题 = null */
export function 填结算前端问题(填: { 金额: number | null; 币种: string | null }): string | null {
  if (填.金额 == null || !Number.isFinite(填.金额)) return "请填结算金额";
  if (填.金额 <= 0) return "结算金额要大于 0";
  if (!填.币种) return "请选结算币种";
  return null;
}

/**
 * 确认结算入参「页面上看到的结算金额和币种」的服务端入口校验（server action 的入参来自客户端，类型不可信）：
 * 必须是对象、金额是有限数、币种是字符串，否则返回 null（action 照没传算，由 确认结算 回「数对不上」）。
 */
export function 清看到的(x: unknown): { 结算金额: number; 币种: string } | null {
  if (!x || typeof x !== "object") return null;
  const o = x as Record<string, unknown>;
  return typeof o.结算金额 === "number" && Number.isFinite(o.结算金额) && typeof o.币种 === "string" ? { 结算金额: o.结算金额, 币种: o.币种 } : null;
}
