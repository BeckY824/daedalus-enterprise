/**
 * 编辑项目「打开时看到的」（和填结算的 看到的 同一个做法）：页面只交自己改过的格子和改之前看到的值，
 * 库里那一格已经不是看到的那个（别人刚改过）就整次不写。纯函数，页面和服务端共用。
 */
import { fmtDate } from "@/lib/utils";

export type 看到值 = Record<string, unknown>;

/** 页面上连成一格的几样：改了其中一样，一起交、一起比、一起选 */
export const 编辑格组: readonly (readonly string[])[] = [
  ["amount", "currency"],
  ["contractAmount", "contractCurrency"],
  ["depositAmount", "depositCurrency"],
  ["addrCountry", "addrProvince", "addrCity", "addrDistrict"],
];
export const 同组 = (k: string): readonly string[] => 编辑格组.find((g) => g.includes(k)) ?? [k];

const 齐 = (v: unknown) => (v == null || v === "" ? null : typeof v === "string" ? v.trim() || null : typeof v === "number" ? Math.round(v * 100) / 100 : v);
export const 同值 = (a: unknown, b: unknown) => Object.is(齐(a), 齐(b));

/** 这次改过的格（连组带齐）：现在框里的和打开时框里的不一样 */
export function 改过的键(原: 看到值, 现: 看到值): string[] {
  const 改 = Object.keys(现).filter((k) => 现[k] !== undefined && !同值(原[k], 现[k]));
  return [...new Set(改.flatMap((k) => 同组(k).filter((x) => 现[x] !== undefined)))];
}

/** 草稿带回、没记打开时值的格：拿它当「看到的」，和库里任何值都对不上 */
export const 没带底 = "\u0000没带底";

type 页面项目 = {
  name: string; ownerId: string; amount: number; currency: string; remark: string | null; contactId: string | null; expectedDealAt?: string | null; channelId?: string | null; level?: string | null; bizLine?: string | null;
  项目标签?: { 值: string | null }; 所在地?: object | null; 成交钱?: object; 项目新字段?: object; 备货物流?: { 备货状态: string | null; 物流状态: { 值: string | null }; 物流单号: string | null };
};
/** 页面上这个项目各格的值，按交给 编辑项目 的键摆（编辑框、完成节点补填框的「看到的」都从这里挑） */
export function 页面现值(p: 页面项目): 看到值 {
  return {
    name: p.name, ownerId: p.ownerId, amount: p.amount, currency: p.currency, remark: p.remark, contactId: p.contactId,
    expectedDealAt: p.expectedDealAt ?? null, channelId: p.channelId ?? null, level: p.level ?? null,
    projTag: p.项目标签?.值 ?? null, 业务线: p.bizLine ?? null, ...p.所在地, ...p.成交钱, ...p.项目新字段,
    stockStatus: p.备货物流?.备货状态 ?? null, logisticsStatus: p.备货物流?.物流状态.值 ?? null, trackingNo: p.备货物流?.物流单号 ?? null,
  };
}

/** 就地改存过、页面还没刷新回来的那几格 */
export type 刚存的 = { 页上: object; 值: object };
/** 就地改备注、需求、痛点这几格文字：带上页面看到的，别人刚改过就不写（打码的旧页面也不会把星号存进库）。刚存过还没刷新的认刚存的 */
export function 文字格看到的(patch: object, p: Pick<页面项目, "remark" | "成交钱" | "项目新字段">, 刚存: 刚存的 | null): { 看到的?: 看到值 } {
  const 现 = { remark: p.remark, ...p.成交钱, ...p.项目新字段, ...(刚存?.页上 === p ? 刚存.值 : {}) } as 看到值;
  const 键 = ["remark", "painPoints", "dealDemand"].filter((k) => k in patch && 现[k] !== undefined);
  return 键.length ? { 看到的: Object.fromEntries(键.map((k) => [k, 现[k]])) } : {};
}

export const 旧页面话 = "这个页面是旧版本，这次没保存（怕盖掉别人刚改的）。刷新页面后再改一次";

/** 旧版编辑框的整份提交：六样齐着来、又没带「看到的」，分不出哪格是本人改的 */
export const 旧整份提交 = (patch: object) => ["name", "ownerId", "amount", "currency", "remark", "contactId"].every((k) => k in patch);

/** 库里这一行按页面的键和写法摆出来（业务线的列是 bizLine；预计成交日期页面给的是日期字） */
export function 库里这行(p: object): 看到值 {
  const 行 = p as Record<string, unknown>;
  return { ...行, 业务线: 行.bizLine, expectedDealAt: 行.expectedDealAt ? fmtDate(行.expectedDealAt as Date) : null };
}

/** 撞上的格：这次要写（在 变了 里，同组有一格要写就整组算）、本人打开后别人已经改过。返回撞上的和同组的键 */
export function 撞上的键(看到: 看到值, 库: 看到值, 变了: readonly string[]): string[] {
  const 撞 = Object.keys(看到).filter((k) => 同组(k).some((x) => 变了.includes(x === "业务线" ? "bizLine" : x)) && !同值(库[k], 看到[k]));
  return [...new Set(撞.flatMap((k) => 同组(k).filter((x) => x in 看到)))];
}
