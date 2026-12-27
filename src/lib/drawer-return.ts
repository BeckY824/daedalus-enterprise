/**
 * 客户页「跟进计划」抽屉的回程（T-1071）：从抽屉点进一位客户 / 项目，记下回哪、滚到哪、展开了多少；
 * 保存沟通或返回到原列表时抽屉自动开回。只认这一趟：走到别处就忘，开回一次就用掉。
 * 存法同 lib/list-return.ts：sessionStorage、带人()、crm:list-return 前缀（退出时 清列表记忆 一并清）
 */
import { createContext } from "react";
import { 带人, 是记录页, 进来可还原 } from "@/lib/list-return";

export type 抽屉回程 = { 从: string; 去: string; y: number; n?: string; 项目显: Record<string, number>; 页签?: "逾期" | "今天" | "之后" };
/** 抽屉里才有值：项目下一步各组「再看」摆到第几条（键 = 范围:组名）。整页、复盘页没有 */
export const 抽屉里 = createContext<Record<string, number> | null>(null);

const 键 = () => 带人("crm:list-return-drawer:v1");
const 路径 = (href: string) => href.split(/[?#]/)[0];

/** 抽屉里点客户名：直接带开「记沟通」框，focus 让那一页摆、收口的是点的这一条 */
export const 记沟通链接 = (customerId: string, 事项键: string) => `/customers/${customerId}?do=followup&focus=${事项键}`;

export function 读抽屉回程(): 抽屉回程 | null {
  try {
    const v = JSON.parse(window.sessionStorage.getItem(键()) ?? "null") as 抽屉回程 | null;
    return v && typeof v.从 === "string" && typeof v.去 === "string" && /^\/(?![/\\])/.test(v.从) ? v : null;
  } catch {
    return null;
  }
}
export function 忘抽屉回程() {
  try {
    window.sessionStorage.removeItem(键());
  } catch {
    /* 存储被禁：本来就没记 */
  }
}

/** 抽屉里的一次点击：只记本标签页打开的站内链接 */
export function 记抽屉去(e: { target: EventTarget | null; button: number; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean }, 现场: Pick<抽屉回程, "y" | "n" | "项目显" | "页签">) {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const a = (e.target as Element | null)?.closest?.("a[href]");
  const href = a?.getAttribute("href");
  if (!href || a!.getAttribute("target") === "_blank" || !是记录页(路径(href))) return;
  try {
    window.sessionStorage.setItem(键(), JSON.stringify({ 从: window.location.pathname + window.location.search, 去: 路径(href), ...现场 }));
  } catch {
    /* 存储被禁：回来不自动开，别的照旧 */
  }
}

/** 外壳每换一页报一声：走到记录页和原列表以外的地方，这一趟就作废；转到了别的记录页，之后记完不再送回（返回列表照旧开回） */
export function 抽屉走到(pathname: string) {
  const 回 = 读抽屉回程();
  if (!回) return;
  if (!是记录页(pathname)) {
    if (路径(回.从) !== pathname) 忘抽屉回程();
  } else if (回.去 && 回.去 !== pathname) {
    try {
      window.sessionStorage.setItem(键(), JSON.stringify({ ...回, 去: "" }));
    } catch {
      忘抽屉回程();
    }
  }
}

/** 原列表挂上时问：这一下是不是该把抽屉开回来。回到了原列表，开不开这一趟都用掉（地址栏直接进来的，之后刷新也不许开） */
export function 要开回抽屉(pathname: string): 抽屉回程 | null {
  const 回 = 读抽屉回程();
  if (!回 || 路径(回.从) !== pathname) return null;
  忘抽屉回程();
  return 进来可还原(pathname) ? 回 : null;
}

/** 记完一笔沟通：这一页是抽屉点进来的那一位，就回原列表 */
export function 存完回抽屉(去哪: (href: string) => void) {
  const 回 = 读抽屉回程();
  if (回 && 回.去 === window.location.pathname) 去哪(回.从);
}
