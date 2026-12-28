/**
 * ⌘K 空态「最近访问的客户」（UI-1208 K2-6）：打开客户详情时把 customerId 记进 localStorage，
 * 按当前用户 id 分键（同一台电脑换人登录互不看见），最多 20 条，去重、最近的在前。
 * 只记 id；名字、看不看得到一律由服务端按当前用户的权限现查（global-search.ts 最近客户），看不到的、已删的自动不显示。
 */
export const 最近客户上限 = 20;
const 键 = (userId: string) => `recent-customers:${userId}`;

type 存 = Pick<Storage, "getItem" | "setItem">;

export function 读最近客户(store: 存, userId: string, 取几个 = 最近客户上限): string[] {
  try {
    const v: unknown = JSON.parse(store.getItem(键(userId)) ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.length > 0).slice(0, 取几个) : [];
  } catch {
    return [];
  }
}

export function 记最近客户(store: 存, userId: string, customerId: string): void {
  if (!userId || !customerId) return;
  try {
    const 旧 = 读最近客户(store, userId).filter((x) => x !== customerId);
    store.setItem(键(userId), JSON.stringify([customerId, ...旧].slice(0, 最近客户上限)));
  } catch {
    /* 存储满了 / 被禁用：记不上就算了 */
  }
}

/** 地址是不是某位客户的详情页（只认 /customers/<id>，不认 /customers/dupes 这类固定子路径） */
export function 详情页客户id(pathname: string | null): string | null {
  const m = /^\/customers\/([^/]+)\/?$/.exec(pathname ?? "");
  if (!m) return null;
  return ["dupes", "new", "import", "merge-requests", "important-days"].includes(m[1]) ? null : m[1];
}
