import type { 提到的客户 } from "./run";

/** 从工具结果里捞出「id + 姓名」的行（搜索名单、盯盘、计划的形状各不同，只认字段名） */
export function listCustomers(data: unknown): 提到的客户[] {
  const rows: unknown[] = Array.isArray(data) ? data : data && typeof data === "object" && Array.isArray((data as { customers?: unknown }).customers) ? (data as { customers: unknown[] }).customers : [];
  const out: 提到的客户[] = [];
  for (const r of rows) {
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
