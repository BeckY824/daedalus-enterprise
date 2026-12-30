import type { 页面范围 } from "./intents";

/**
 * 页面带着筛选、问的是「这一页」时，拿掉模型自己加的收窄（我的 / 范围 / 问句里没点名的负责人），
 * 不然工具按收窄后的范围数，和页面上的数对不上（T-0728）。其余情况原样返回同一个对象。
 */
export function 本页参数(问: string, 页: 页面范围 | undefined, 名: string, args: Record<string, unknown>): Record<string, unknown> {
  // 问句里提到了人（帮我、给我这类不算）：收窄是用户自己说的，留着
  const 提到人 = /[我咱俺你他她谁]|\bta\b|自己|本人|团队|下属|同事|组员|名下|负责|跟的/i.test(问.replace(/帮我|给我|替我|告诉我|跟我说|让我|我(?:想|要)?(?:看|知道|问)|我想|你(?:帮|给|看|数|查|说|告诉)|其他|其它/g, ""));
  if (!/这一页|这页|当前页/.test(问) || 提到人) return args;
  if (!页 || !Object.keys(页.筛选 ?? 页.公海筛选 ?? {}).length || (页.表 === "客户" && 问.includes("公海"))) return args;
  // 简称、只叫名不带姓也算点了名：名字里有一个字在问句里就留着
  const 点了名 = (值: unknown) => [值].flat().some((v) => typeof v === "string" && [...v.trim()].some((字) => !"这一页有几个条的在".includes(字) && 问.includes(字)));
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
