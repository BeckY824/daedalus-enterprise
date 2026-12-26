import type { 提到的客户 } from "./run";

/**
 * find_person 的结果（结果: [{ 表, 记录 }]）里能给链接的行：只认「客户」那一组里带负责人的。
 * 线索、联系人不是客户不收；别线公海只给名字的行没有负责人（find-name.ts），不收。
 * 链接是按名字在回答里找第一处：同一结果里别的行（线索、联系人、渠道、同事、别线公海）有名字等于或包含这位客户名的，
 * 这位不给链接，免得点错人；带「（同名第 N 位）」的照给。
 * 这位客户自己的联系人、转成这位客户的线索（行里的 客户id 就是这位）不算别人：点过去是同一位
 */
function 找人的客户行(data: unknown): unknown[] {
  const 组 = (data as { 结果?: unknown } | null | undefined)?.结果;
  if (!Array.isArray(组)) return [];
  const 客户: Record<string, unknown>[] = [];
  const 别的: { 名: string; 客户id: unknown }[] = [];
  for (const g of 组 as { 表?: unknown; 记录?: unknown }[]) {
    if (!Array.isArray(g?.记录)) continue;
    for (const r of g.记录 as Record<string, unknown>[]) {
      if (g.表 === "客户" && typeof r.负责人 === "string") 客户.push(r);
      // 联系人行的「属于」是所属客户名，不算另一个叫这名字的
      else for (const v of [r.姓名, r.名称, r.线索, r.联系人]) if (typeof v === "string") 别的.push({ 名: v, 客户id: r.客户id });
    }
  }
  return 客户.flatMap((r) => {
    const 名 = typeof r.姓名 === "string" ? r.姓名.trim() : "";
    if (!/（同名第\s*\d+\s*位）/.test(名) && 别的.some((x) => x.名.includes(名) && !(typeof r.id === "string" && x.客户id === r.id))) return [];
    return [{ id: r.id, name: r.姓名, followStatus: r.跟进状态, owner: r.负责人 === "公海" ? undefined : r.负责人 }];
  });
}

/**
 * 把回答提到的客户收进「涉及客户」，最多 5 位：只认回答里写了完整名字（同名的含「同名第 N 位」）的。
 * 只写名字、另起「第 1 位 / 第 2 位」的不去猜是哪一位：追问按钮取第一位，漏列可以，指错人不行
 */
export function 收提到的(收: Map<string, 提到的客户>, 候选: Iterable<提到的客户>, 回答: string): void {
  for (const r of 候选) if (收.size < 5 && !收.has(r.id) && 回答.includes(r.name)) 收.set(r.id, r);
}

/** 从工具结果里捞出「id + 姓名」的行（搜索名单、盯盘、计划的形状各不同，只认字段名） */
export function listCustomers(data: unknown): 提到的客户[] {
  const rows: unknown[] = Array.isArray(data) ? data : data && typeof data === "object" && Array.isArray((data as { customers?: unknown }).customers) ? (data as { customers: unknown[] }).customers : [];
  const out: 提到的客户[] = [];
  for (const r of [...rows, ...找人的客户行(data)]) {
    if (!r || typeof r !== "object") continue;
    const o = r as { id?: unknown; customerId?: unknown; name?: unknown; followStatus?: unknown; owner?: unknown; lastFollowAt?: unknown };
    const id = typeof o.id === "string" ? o.id : typeof o.customerId === "string" ? o.customerId : "";
    if (id && typeof o.name === "string")
      out.push({
        id,
        name: o.name,
        followStatus: typeof o.followStatus === "string" ? o.followStatus : "",
        ...(typeof o.owner === "string" && o.owner ? { owner: o.owner } : {}),
        ...(typeof o.lastFollowAt === "string" && o.lastFollowAt ? { lastFollowAt: o.lastFollowAt } : {}),
      });
  }
  return out;
}
