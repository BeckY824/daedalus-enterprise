/**
 * 看板列「再看 N 个」点进详情再返回：记住每列展开了多少、页面竖向和看板横向滚到哪（F-075）。
 * 记在 sessionStorage（一个标签页一份），键 = 路径 + 查询串（换筛选就是另一份；写的时候把同路径别的筛选那份清掉）；
 * 刷新页面（navigation type = reload）整批清；存储被禁时退回这一页的内存，坏数据当没记。
 * 只有纯函数和读写，不碰界面；挂载在 ProjectsView。
 */
export type 看板位置 = { 多: Record<string, number>; y: number; x: number };

const 前缀 = "crm:board-more:v1:";
/** 当前登录用户 id：键里带上，同一标签页换了账号不会还原上一位的展开数（挂载时由 ProjectsView 先设） */
let 当前用户 = "";
export function 设看板用户(id: string | undefined): void { 当前用户 = id ?? ""; }
const 本人前缀 = () => `${前缀}${当前用户}|`;
/** 一列最多还原多少张（和一次最多取的 100 个对齐，再多不还原，宁可回到默认 20） */
export const 还原上限 = 400;

const 内存 = new Map<string, string>();
type 存 = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;
function 库(): 存 | null {
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage;
  } catch {
    return null;
  }
}
const 键of = (路径: string, 查询: string) => `${本人前缀()}${路径}?${查询.replace(/^\?/, "")}`;

export function 读看板位置(路径: string, 查询: string): 看板位置 | null {
  const k = 键of(路径, 查询);
  let raw: string | null = null;
  try { raw = 库()?.getItem(k) ?? 内存.get(k) ?? null; } catch { raw = 内存.get(k) ?? null; }
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<看板位置>;
    if (!v || typeof v !== "object" || !v.多 || typeof v.多 !== "object") return null;
    const 多: Record<string, number> = {};
    for (const [列, n] of Object.entries(v.多)) if (Number.isInteger(n) && n > 0) 多[列] = Math.min(n, 还原上限);
    const 数 = (n: unknown) => (typeof n === "number" && Number.isFinite(n) && n > 0 ? n : 0);
    return { 多, y: 数(v.y), x: 数(v.x) };
  } catch {
    return null;
  }
}

/** 记下这一屏的位置；同路径别的筛选那份清掉（换筛选就清）。没有展开过任何一列、也没滚过的不留 */
export function 写看板位置(路径: string, 查询: string, 位: 看板位置): void {
  const k = 键of(路径, 查询);
  const 空 = !Object.values(位.多).some((n) => n > 0) && !位.y && !位.x;
  const s = 库();
  try {
    if (s) {
      for (let i = s.length - 1; i >= 0; i--) {
        const 名 = s.key(i);
        if (名 && 名.startsWith(`${本人前缀()}${路径}?`) && 名 !== k) s.removeItem(名);
      }
      if (空) s.removeItem(k);
      else s.setItem(k, JSON.stringify(位));
      return;
    }
  } catch { /* 存储满了 / 被禁：退回内存 */ }
  for (const 名 of [...内存.keys()]) if (名.startsWith(`${本人前缀()}${路径}?`) && 名 !== k) 内存.delete(名);
  if (空) 内存.delete(k);
  else 内存.set(k, JSON.stringify(位));
}

/** 刷新（reload）就清：整批删 */
export function 清看板位置(): void {
  内存.clear();
  const s = 库();
  try {
    if (!s) return;
    for (let i = s.length - 1; i >= 0; i--) {
      const 名 = s.key(i);
      if (名?.startsWith(前缀)) s.removeItem(名);
    }
  } catch { /* 忽略 */ }
}

let 清过 = false;
/** 这个页面这一轮加载是刷新就清一次（模块级只做一回：之后站内跳转回来不再清） */
export function 刷新则清(): void {
  if (清过) return;
  清过 = true;
  try {
    const nav = performance.getEntriesByType?.("navigation")?.[0] as PerformanceNavigationTiming | undefined;
    if (nav?.type === "reload") 清看板位置();
  } catch { /* 忽略 */ }
}

/**
 * 「再看」交给服务端的查询串（T-0805）。这一页画出来时就不能按号码筛（电话字段藏着）：地址上留着的手机号、「联系电话 有 / 无」本来就没生效，去掉再交，
 * 不然服务端会当成旧页面一直拒绝。能按号码筛的原样交：中途被藏掉时由服务端拒绝并提示刷新
 */
export function 看板查询串(查询: string, 能按号码筛: boolean): string {
  if (能按号码筛) return 查询;
  const q = new URLSearchParams(查询);
  const xf = q.get("xf") ?? "";
  const 留 = xf.split(";").filter((x) => !x.startsWith("hasphone:")).join(";");
  if (!q.has("phone") && 留 === xf) return 查询;
  q.delete("phone");
  if (留) q.set("xf", 留);
  else q.delete("xf");
  return q.size ? `?${q}` : "";
}
