/**
 * 旧页面提交（T-1024）：换了新版、没刷新的标签页一提交，服务端认不出这个动作。
 * 全站非 GET 的请求都过 swap-guard 的 装请求计数()，在那一处认出来，表单自己把原错吞掉也看得到顶上那条提示。
 * 只提示：不重发（会存两份）、不自动刷新。
 *
 * 认法（Next 16.4.6，node_modules/next/dist 里核过）：
 *   - 服务端认不出动作编号：回 409（编号格式不对是 400）+ 响应头 `x-nextjs-action-not-found: 1`
 *     （server/app-render/action-handler.js 的 handleUnrecognizedAction，381–396 行）
 *   - 浏览器端也只看这个头是不是 "1"（client/components/router-reducer/reducers/server-action-reducer.js 103–105 行）
 *   所以只认这个头，不认状态码：业务报错（200）、500、502、跳登录、别的 409 都没有它。
 *
 * 不带 "use client"：纯函数 + 小登记，碰 window / document 的在服务端是空操作。
 */
import { 刷新前事件, 旧版本事件 } from "@/lib/stale-deploy";
import { 本机草稿们 } from "@/lib/form-draft";

export const 动作找不到头 = "x-nextjs-action-not-found";
export function 是动作找不到(r: { headers: { get(k: string): string | null } }): boolean {
  return r.headers.get(动作找不到头) === "1";
}

/** 旧版本事件带的：人 = 人点出来的（要说清怎么办），不是轮询、预取那种后台请求 */
export type 旧版本详情 = { 人: boolean };

export const 刷新后再提交话 = "系统刚更新过，刷新后再提交，填的内容会留着";
export const 要重填话 = "系统刚更新过，刷新后再提交，这里填的要重新填";
export function 先复制话(格数: number): string {
  return `系统刚更新过，刷新后再提交；有 ${格数} 格刷新后带不回，先复制`;
}

// ── 这次请求是不是人点出来的 ──
/** 点按、回车之后这么久以内发出的算人点的 */
export const 人点毫秒 = 2_000;
let 上次点 = -Infinity;
/** 人亲手改过的文字框（程序填的不算） */
const 改过的框 = new Set<HTMLElement>();
/** 这一页打开的时刻：之后写过的草稿才算「现在这张表单的」 */
let 打开时刻 = 0;
let 装了 = false;

export function 装提交监听(): void {
  if (装了 || typeof document === "undefined" || typeof document.addEventListener !== "function") return;
  装了 = true;
  打开时刻 = Date.now();
  const 点了 = () => { 上次点 = Date.now(); };
  // 就地改的格子失焦就存：请求早于 click，所以 pointerdown 也记
  for (const n of ["pointerdown", "pointerup", "click", "drop"]) document.addEventListener(n, 点了, true);
  document.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === "Tab") 点了(); }, true);
  document.addEventListener("input", (e) => {
    const t = e.target as HTMLElement | null;
    if (!t || !是文字框(t)) return;
    for (const x of 改过的框) if (!x.isConnected) 改过的框.delete(x);
    改过的框.add(t);
  }, true);
}
export function 人刚点过(现在 = Date.now()): boolean {
  return 现在 - 上次点 <= 人点毫秒;
}

/** 装请求计数() 每个回应都调：认出来就先让开着的表单落草稿，再点亮提示。先于 Next 抛错，表单随后被错误页换掉也已经存好 */
export function 看回应(r: Response, 人: boolean): void {
  if (!是动作找不到(r)) return;
  window.dispatchEvent(new Event(刷新前事件));
  window.dispatchEvent(new CustomEvent<旧版本详情>(旧版本事件, { detail: { 人 } }));
}

// ── 刷新后带不回的 ──
/** 密码框、搜索框、下拉和日期里的输入框都不算：前两样不该复制，后两样的字不是人写的内容 */
function 是文字框(e: HTMLElement): boolean {
  if (e.closest(".ant-select, .ant-picker, [role='search']")) return false;
  if (e.tagName === "TEXTAREA" || e.isContentEditable) return true;
  if (e.tagName !== "INPUT") return false;
  return ["text", "tel", "email", "url", "number"].includes(((e as HTMLInputElement).type || "text").toLowerCase());
}
function 框里字(e: HTMLElement): string {
  return ("value" in e ? String((e as HTMLInputElement).value) : e.textContent ?? "").trim();
}
/** 千分位和首尾空格不算不同（金额框显示 1,000，草稿里是 1000） */
const 归一 = (s: string) => (/^-?[\d,]+(\.\d*)?$/.test(s.trim()) ? String(Number(s.replace(/,/g, ""))) : s.trim());
function 收叶子(v: unknown, 进: Set<string>): void {
  if (typeof v === "string" || typeof v === "number") 进.add(归一(String(v)));
  else if (v && typeof v === "object") for (const x of Object.values(v)) 收叶子(x, 进);
}

/** 现在页面上：人写过、草稿里没有的字（一格一条），和「有没交的改动但这一页没存过任何草稿」 */
export function 带不回的(未提交: number): { 字: string[]; 要重填: boolean } {
  if (typeof document === "undefined") return { 字: [], 要重填: false };
  const 稿们 = 本机草稿们().filter((x) => x.at >= 打开时刻);
  const 存着 = new Set<string>();
  for (const x of 稿们) 收叶子([x.v, x.额外], 存着);
  const 字: string[] = [];
  for (const e of 改过的框) {
    if (!e.isConnected) continue;
    const s = 框里字(e);
    if (s && !存着.has(归一(s))) 字.push(s);
  }
  return { 字, 要重填: !字.length && 未提交 > 0 && !稿们.length };
}

/** 只给单测用 */
export function 清提交监听(): void {
  上次点 = -Infinity;
  改过的框.clear();
}
