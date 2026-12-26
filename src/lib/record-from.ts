/**
 * 一条记录（客户 / 项目详情）是从哪一页点进来的（T-1107）：详情页左上「← 返回…」写的、回的都是那一页。
 * 存法同 lib/list-return.ts：sessionStorage、带人()、crm:list-return 前缀（退出时 清列表记忆 一并清）；外壳的 ListMemory 换页时记
 */
import { 带人, 是记录页 } from "@/lib/list-return";

const 键 = () => 带人("crm:list-return-from:v1");
const 内存: Record<string, string> = {};
const 听的 = new Set<() => void>();
export function 订阅来处(cb: () => void): () => void {
  听的.add(cb);
  return () => void 听的.delete(cb);
}

function 读表(): Record<string, unknown> {
  let raw: string | null = null;
  try {
    raw = window.sessionStorage.getItem(键());
  } catch {
    /* 存储被禁：用这一页的内存 */
  }
  try {
    const v: unknown = JSON.parse(raw ?? 内存[键()] ?? "{}");
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** pathname 这条记录的来处（站内地址）；没有 = 空串（新开的链接、收藏打开的） */
export function 读来处(pathname: string): string {
  const v = 读表()[pathname];
  return typeof v === "string" && /^\/(?![/\\])/.test(v) ? v : "";
}

/** 左栏里没有、页头摆「← 返回」的几张整页（UI-1226-庚）：和记录页一样记来处 */
const 要返回的页 = new Set(["/contacts", "/projects", "/leads", "/objections", "/feishu-inbox", "/delete-requests", "/coach-preview"]);
const 路径of = (href: string) => href.split(/[?#]/)[0];

/**
 * 进到 pathname 这条记录时记来处。前 = 刚才那一页（整页第一次打开 = null）；
 * 沿用 = 后退、刷新、点左栏回到上次停的地方：原来记的算数。
 * 从另一条记录过来（箭头换人、关联客户、项目）跟着那一条的来处走
 */
export function 记来处(pathname: string, 前: { path: string; href: string } | null, 沿用: boolean) {
  const 整页 = 要返回的页.has(pathname);
  if (!整页 && !是记录页(pathname)) return;
  // 整页：后退 / 刷新不改；从它自己的下级页、或从「是由它点进去的那一页」回来（就是在返回），原来的来处不动，不然两页互指
  if (整页 && (沿用 || (前 && (前.path.startsWith(`${pathname}/`) || 路径of(读来处(前.path)) === pathname)))) return;
  const { [pathname]: 旧, ...其余 } = 读表();
  if (沿用 && typeof 旧 === "string") return;
  if (!前 && 沿用) return;
  // 整页回到刚才那一页本身（从客户页点进项目列表，回那位客户）；记录页之间换人跟着上一条的来处走
  const 新 = !前 ? "" : !整页 && 是记录页(前.path) ? 读来处(前.path) : 前.href;
  if (!新 && 旧 === undefined) return;
  const v = JSON.stringify(Object.fromEntries([...Object.entries(其余).slice(-99), ...(新 ? [[pathname, 新]] : [])]));
  内存[键()] = v;
  try {
    window.sessionStorage.setItem(键(), v);
  } catch {
    /* 存不了就只留内存 */
  }
  for (const cb of 听的) cb();
}
