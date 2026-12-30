import type { 页面范围 } from "./intents";

/**
 * 页面带着筛选、问的是「这一页」时，拿掉模型自己加的收窄（我的 / 范围 / 问句里没点名的负责人），
 * 不然工具按收窄后的范围数，和页面上的数对不上（T-0728）。其余情况原样返回同一个对象。
 */
export function 本页参数(问: string, 页: 页面范围 | undefined, 名: string, args: Record<string, unknown>): Record<string, unknown> {
  if (!/这一页|这页|当前页/.test(问) || /我(的|负责|名下|们)|团队|下属|同事|名下/.test(问)) return args;
  if (!页 || !Object.keys(页.筛选 ?? 页.公海筛选 ?? {}).length || (页.表 === "客户" && 问.includes("公海"))) return args;
  const 点了名 = (值: unknown) => [值].flat().some((v) => typeof v === "string" && v !== "" && 问.includes(v));
  if (名 === "search_customers") {
    const 新 = { ...args };
    delete 新.mine;
    delete 新.scope;
    if (!点了名(新.ownerName)) delete 新.ownerName;
    return 新;
  }
  if (名 === "query_records" && args.表 === 页.表 && Array.isArray(args.条件)) {
    return { ...args, 条件: args.条件.filter((c: { 字段?: unknown; 值?: unknown }) => c?.字段 !== "负责人" || 点了名(c.值)) };
  }
  return args;
}
