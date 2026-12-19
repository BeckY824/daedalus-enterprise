/**
 * 推进必填里的财务项（T-0573，Even E-1424 / E-1435，我方 E-1436 已承诺）。纯规则，界面和服务端共用，不碰 prisma。
 *
 * 两步：
 *   ① 首款到账：这一步往下走（点完成节点、看板拖、首页 AI 推、自动推）要首款回款被财务名单里的人确认过
 *   ② 交付结清：结算已确认、已开票、回款收齐，才能点结清
 * 只在「财务确认」开关（finance-proof，凭证开着）开着时才生效；关着 = 一行都不查、不拦、不显示（c2 现状）。
 * 已过这两步的项目不回头拦（只在离开首款到账 / 点结清那一刻判）；停在这两步上还没过的照样要补齐。
 */
import { 同名们 } from "./stage-dict";
import { 回款比 } from "./payment-pct";

export const 首款节点 = "首款到账";
export type 财务步 = "首款到账" | "交付结清";

/** 这个节点是不是「首款到账」（旧名「首款支付」也认） */
export const 是首款节点 = (node: string | null | undefined): boolean => !!node && 同名们(node).includes(首款节点);

/** 缺项的叫法（拦截记录、提示、通知共用） */
export const 缺项叫法 = {
  首款确认: "首款回款财务确认",
  结算确认: "结算财务确认",
  已开票: "已开票",
  回款收齐: "回款收齐",
} as const;

export type 财务数据 = {
  回款们: ReadonlyArray<{ amount: number; currency: string; confirmed: boolean }>;
  结算: { 状态: string | null; 金额: number | null; 币种: string | null };
  合同: { 数: number | null; 币: string | null };
  /** 已开票：有效发票合计或已开票金额大于 0 */
  已开票: boolean;
};

/** 首款到账还差：至少一笔回款已被财务名单里的人确认（总控定 1，E-1435「首款支付」；不要求全部确认） */
export function 首款还差(d: Pick<财务数据, "回款们">): string[] {
  return d.回款们.some((r) => r.confirmed) ? [] : [缺项叫法.首款确认];
}

/** 回款收齐：已确认的回款合计 ÷ 分母（已确认的结算金额，否则合同金额）≥ 100%（超收算收齐，总控定 2）；算不出（没确认的回款、没分母、币种不同）= 没收齐 */
export function 回款收齐了(d: Pick<财务数据, "回款们" | "结算" | "合同">): boolean {
  const r = 回款比(d.回款们.filter((x) => x.confirmed), { 结算: { 订单: true, 状态: d.结算.状态, 金额: d.结算.金额, 币种: d.结算.币种 }, 合同: d.合同 });
  return r.比 != null && r.比 >= 100;
}

/** 交付结清还差（按固定顺序） */
export function 结清还差(d: 财务数据): string[] {
  const 缺: string[] = [];
  if (!(d.结算.状态 === "已确认" && d.结算.金额 != null)) 缺.push(缺项叫法.结算确认);
  if (!d.已开票) 缺.push(缺项叫法.已开票);
  if (!回款收齐了(d)) 缺.push(缺项叫法.回款收齐);
  return 缺;
}

export function 财务还差(步: 财务步, d: 财务数据): string[] {
  return 步 === "首款到账" ? 首款还差(d) : 结清还差(d);
}

/** 拦下时给销售的话：缺什么、在等谁 */
export function 财务拦话(步: 财务步, 缺: readonly string[], 等谁: readonly string[]): string {
  const 头 = 步 === "首款到账" ? "「首款到账」" : "交付结清";
  const 尾 = 等谁.length ? `已提醒财务名单里的${等谁.join("、")}，等她们处理` : "财务名单里还没有人，请系统管理员在设置里加";
  return `${头}还差财务项：${缺.join("、")}；${尾}，处理好再${步 === "首款到账" ? "推" : "点"}`;
}
