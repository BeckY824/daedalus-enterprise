/**
 * 「项目」「新线索」两个老页面并进客户页的「项目」视图（T-1214）。纯函数，浏览器、proxy 都能引。
 * 项目详情 /projects/<id>、handover、attach、cold、pre-shipped 不在这里，照旧。
 */
export const 项目视图参数 = { 键: "view", 值: "projects" } as const;
export const 项目视图地址 = "/customers?view=projects";

/** 老地址 → 新地址（带着原参数）；不用转返回 null。?new=1 落到客户页直接开「新建」 */
export function 老项目页去处(pathname: string, 原: URLSearchParams): string | null {
  if (pathname !== "/projects" && pathname !== "/leads") return null;
  // ?pool=1 的老链接本来就转公海页，交给原页面
  if (原.get("pool") === "1") return null;
  // 没开项目模式的企业版，老线索页还在用（客户页认出来后带这个标记送回去，见下面 老线索页去处）
  if (pathname === "/leads" && 原.get(老线索页标记) === "1") return null;
  const q = new URLSearchParams(原);
  q.delete("view");
  q.delete("vw");
  if (q.get("new") !== "1") {
    q.set(项目视图参数.键, 项目视图参数.值);
    if (pathname === "/leads" && !q.has("phase")) q.set("phase", "线索");
  }
  return `/customers?${q}`;
}

const 老线索页标记 = "old";

/**
 * 老线索链接转到了客户页、可这套没开项目模式（proxy 读不了库，分不出来）：客户页送回 /leads。
 * 只认线索阶段的项目视图地址；别的返回 null（照常画客户页）
 */
export function 老线索页去处(sp: Readonly<Record<string, string | undefined>>): string | null {
  if (sp.view !== 项目视图参数.值 || sp.phase !== "线索") return null;
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) if (v !== undefined && k !== 项目视图参数.键 && k !== "phase") q.set(k, v);
  q.set(老线索页标记, "1");
  return `/leads?${q}`;
}

/** 全站那一个「新建」的项目开关（P-界面-36）：市场角色默认开并锁住，其他人默认关、可开 */
export const 新建项目开关 = (数据: { 企业?: { 是市场?: boolean } | null } | null | undefined): "关" | "锁开" => (数据?.企业?.是市场 ? "锁开" : "关");
