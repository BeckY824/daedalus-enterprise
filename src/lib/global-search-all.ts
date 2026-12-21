/**
 * 全局搜索每组结果后面的「看全部」（T-0491，E-1448 / E-1467「做」）：带着搜索词进对应列表，列表搜索框预填该词、结果即按词筛。
 *
 * 三个列表页读同一个参数名 keyword（客户页、联系人页、项目页各一处读，没有另起参数）；进列表后可见范围、遮罩照列表自己的规则，不因搜索词放宽。
 * 只有结果超过该组展示上限才出（服务端 超 标记，global-search.ts）。
 *
 * 视图：客户页的列表 / 看板由 cookie 定（服务端读），联系人只有列表；项目页的看板 / 列表记在浏览器里（projects-view），
 * 记过就按记的进，没记过（取不到）进列表视图——带 vw=list 让项目页这一次临时按列表看（不改存的看法）。
 */
export const 看全部组 = ["客户", "项目", "联系人"] as const;
export type 看全部组名 = (typeof 看全部组)[number];

/** 项目页记看法的键（ProjectsView 同一个） */
export const 项目页看法键 = "projects-view";

/** 浏览器里是不是记过项目页的看法（列表 / 看板）；读不到、坏值都当没记过 */
export function 记过项目页看法(存: Pick<Storage, "getItem"> | null | undefined): boolean {
  try {
    const raw = 存?.getItem(项目页看法键);
    if (!raw) return false;
    const v = JSON.parse(raw);
    return v === "列表" || v === "看板";
  } catch {
    return false;
  }
}

export function 看全部去处(组: 看全部组名, 词: string, 项目页记过看法: boolean): string {
  const k = encodeURIComponent(词.trim());
  if (组 === "客户") return `/customers?keyword=${k}`;
  if (组 === "联系人") return `/contacts?keyword=${k}`;
  return `/projects?keyword=${k}${项目页记过看法 ? "" : "&vw=list"}`;
}
