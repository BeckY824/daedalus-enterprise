/**
 * 企业版客户页「列表 / 看板」记哪个（11-12 客户详情合并第 3 批）：看板是按节点分列的项目看板，取数和列表完全不同，
 * 服务端要在画之前就知道画哪个（看板视图才取看板数据、列表视图不取），所以记在 cookie 里，不用只在浏览器里的 localStorage。
 * 只在这台电脑这个浏览器生效，和原来一样
 */
export const 客户页看法键 = "customers-view";
export type 客户页看法 = "board" | "list";
/** 市场成员、市场管理客户页那颗切换的两个字（X-107）：列表 = 客户列表，看板 = 原项目页给市场角色的那套（我分出去的） */
export const 市场视图名 = ["客户列表", "我分出去的"] as const;

/**
 * 浏览器里记下，再按同一组筛选重新取一屏（C18：两边是同一行筛选，切视图筛选留着）。
 * 页码、每页条数、排序两边各算各的（列表翻客户、看板翻项目），换视图时去掉。
 * 另去掉：市场角色从客户列表切到「我分出去的」传 ["scope"]——地址上带着「范围」时客户页按列表画（page.tsx，P-界面-51），留着就切不过去
 */
export function 换客户页看法(v: 客户页看法, 去: { push: (u: string) => void; refresh: () => void }, 另去掉: readonly string[] = []) {
  document.cookie = `${客户页看法键}=${v}; path=/; max-age=31536000; samesite=lax`;
  const q = new URLSearchParams(location.search);
  // q / hl 是被挡在详情外转来时带的（P-界面-11），只对那一次
  for (const k of ["page", "pageSize", "sort", "sortCurrency", "q", "hl", ...另去掉]) q.delete(k);
  const 址 = q.size ? `/customers?${q}` : "/customers";
  if (location.pathname + location.search === 址) 去.refresh();
  else 去.push(址);
}

/** 市场角色客户页的视图写在地址上（UI-1208e B2）：不带 = 客户列表（默认），view=out = 我分出去的；刷新、前进后退、深链都落在同一边 */
export const 市场视图参数 = { 键: "view", 我分出去的: "out" } as const;

/** 市场角色在「客户列表 / 我分出去的」之间切：同一路由 /customers 只换 view，筛选留着（页码、排序两边各算各的，同 换客户页看法）；cookie 不再管这一对 */
export function 换市场视图(去: "list" | "out", 路由: { push: (u: string) => void; refresh: () => void }, 另去掉: readonly string[] = []) {
  const q = new URLSearchParams(location.search);
  for (const k of ["page", "pageSize", "sort", "sortCurrency", "q", "hl", ...另去掉]) q.delete(k);
  if (去 === "out") q.set(市场视图参数.键, 市场视图参数.我分出去的);
  else q.delete(市场视图参数.键);
  const 址 = q.size ? `/customers?${q}` : "/customers";
  if (location.pathname + location.search === 址) 路由.refresh();
  else 路由.push(址);
}

/** 从客户页「项目」视图回「列表 / 看板」（T-1214）：项目自己的筛选不带过去，只留两边同一个意思的搜索词、阶段、进程 */
export function 离开项目视图(v: 客户页看法, 去: { push: (u: string) => void }) {
  document.cookie = `${客户页看法键}=${v}; path=/; max-age=31536000; samesite=lax`;
  const 原 = new URLSearchParams(location.search);
  const q = new URLSearchParams();
  for (const k of ["keyword", "phase", "node"]) { const x = 原.get(k); if (x) q.set(k, x); }
  去.push(q.size ? `/customers?${q}` : "/customers");
}
