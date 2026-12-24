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
import { 本机草稿们, 挂着附件数 } from "@/lib/form-draft";

export const 动作找不到头 = "x-nextjs-action-not-found";
export function 是动作找不到(r: { headers: { get(k: string): string | null } }): boolean {
  return r.headers.get(动作找不到头) === "1";
}

/**
 * 撞上的这个请求是什么（发出那一刻判，见 记请求）：
 *   提交 = 人按了钮、请求里带着他刚写的字：服务端没执行，刷新后要再交一次
 *   不准 = 人刚按过，但请求里没有他写的字（批准、删除，或没标过的读）：不许叫人再提交，先看一眼存上没有
 *   后台 = 轮询、读列表、边打边查：只亮平时那条横幅
 */
export type 哪种 = "提交" | "不准" | "后台";
export type 旧版本详情 = { 哪种: 哪种 };

export const 刷新后再提交话 = "系统刚更新过，刷新后再提交，填的内容会留着";
export type 带不回 = { 字: string[]; 要重填: boolean; 附件: number };
export function 撞上话(哪: "提交" | "不准", { 字, 要重填, 附件 }: 带不回): string {
  const 格 = 字.length ? `；有 ${字.length} 格刷新后带不回，先复制` : 要重填 ? "，这里填的要重新填" : "";
  if (哪 === "不准") return `系统刚更新过，刚才那一下可能已经存上了，刷新后先看一眼${格}${附件 ? "；附件没存上的要重新选" : ""}`;
  if (!格 && !附件) return 刷新后再提交话;
  return `系统刚更新过，刷新后再提交${格 || "，文字会留着"}${附件 ? "，附件要重新选" : ""}`;
}

// ── 这次请求是不是人点的提交 ──
/** 请求里没有人写的字时，点按之后这么久以内发出的算「可能是人点的」 */
export const 人点毫秒 = 2_000;
let 上次点 = -Infinity;
/** 最近一下按的是钮（或回车），而且之后没再打字 */
let 按了钮 = false;
/** 人亲手改过的文字框（程序填的不算） */
const 改过的框 = new Set<HTMLElement>();
/** 这一页打开的时刻：之后写过的草稿才算「现在这张表单的」 */
let 打开时刻 = 0;
let 装了 = false;

/** 会办事的：按钮、菜单项、下拉选项、勾选。展开 / 下拉触发 / 签条不算 */
const 办事的 = "button, [role='button'], [role='menuitem'], [role='switch'], .ant-select-item-option, input[type='checkbox'], input[type='radio'], input[type='submit']";
const 只展开的 = "[aria-expanded], [aria-haspopup], [role='tab']";

export function 装提交监听(): void {
  if (装了 || typeof document === "undefined" || typeof document.addEventListener !== "function") return;
  装了 = true;
  打开时刻 = Date.now();
  const 点了 = (钮: boolean) => { 上次点 = Date.now(); 按了钮 = 钮; };
  // 就地改的格子失焦就存：请求早于 click，所以 pointerdown 也记。程序自己 .click()（开文件选择）不算
  const 按 = (e: Event) => {
    if (!e.isTrusted) return;
    const 钮 = e.target instanceof Element ? e.target.closest(办事的) : null;
    点了(!!钮 && !钮.matches(只展开的));
  };
  for (const n of ["pointerdown", "click"]) document.addEventListener(n, 按, true);
  document.addEventListener("drop", () => 点了(true), true);
  document.addEventListener("keydown", (e) => {
    if (e.isComposing) return;
    if (e.key === "Enter") 点了(true);
    else if (e.key === "Tab") 点了(false);
  }, true);
  document.addEventListener("input", (e) => {
    const t = e.target as HTMLElement | null;
    if (!t || !是文字框(t)) return;
    按了钮 = false;
    for (const x of 改过的框) if (!x.isConnected) 改过的框.delete(x);
    改过的框.add(t);
  }, true);
}

/** 正在跑的「不算提交」的动作：按参数认（Next 把参数原样编成请求正文，client/components/router-reducer/reducers/server-action-reducer.js 47–51 行） */
const 不算的: string[] = [];
const 编参 = (参: unknown[]) => JSON.stringify(参, (_, v) => (v === undefined ? "$undefined" : v));
/**
 * 读列表、轮询、失焦查重这类动作从这里调：撞上旧版本只亮平时那条横幅，不当成人点的提交。
 * 没包的读撞上时最多说「刚才那一下可能已经存上了」，不会叫人再提交
 */
export function 不算提交<A extends unknown[], R>(动作: (...参: A) => Promise<R>, ...参: A): Promise<R> {
  const 键 = 编参(参);
  不算的.push(键);
  const 撤 = () => { const i = 不算的.indexOf(键); if (i >= 0) 不算的.splice(i, 1); };
  const p = 动作(...参);
  p.then(撤, 撤);
  return p;
}

/** 请求正文里的每个值（字符串 = 动作参数的 JSON；带文件时是 FormData，一项一段） */
function 正文里的(body: unknown): Set<string> {
  const 进 = new Set<string>();
  const 收 = (s: string) => {
    try { 收叶子(JSON.parse(s), 进); } catch { 进.add(归一(s)); }
  };
  if (typeof body === "string") 收(body);
  else if (typeof FormData !== "undefined" && body instanceof FormData) body.forEach((v) => { if (typeof v === "string") 收(v); });
  return 进;
}

/** 装请求计数() 每个非 GET 请求发出时调：记下这一刻的现场；真撞上了才调返回的函数去判 */
export function 记请求(body: unknown, 现在 = Date.now()): () => 哪种 {
  if (typeof body === "string" && 不算的.includes(body)) return () => "后台";
  const 钮 = 按了钮;
  const 刚点 = 现在 - 上次点 <= 人点毫秒;
  const 写的 = [...改过的框].filter((e) => e.isConnected).map((e) => 归一(框里字(e))).filter(Boolean);
  return () => {
    const 有 = 写的.length ? 正文里的(body) : null;
    const 带字 = !!有 && 写的.some((s) => 有.has(s));
    if (钮 && 带字) return "提交";
    return 刚点 && (钮 || 带字) ? "不准" : "后台";
  };
}

/** 装请求计数() 每个回应都调：认出来就先让开着的表单落草稿，再点亮提示。先于 Next 抛错，表单随后被错误页换掉也已经存好 */
export function 看回应(r: Response, 判: () => 哪种): void {
  if (!是动作找不到(r)) return;
  window.dispatchEvent(new Event(刷新前事件));
  window.dispatchEvent(new CustomEvent<旧版本详情>(旧版本事件, { detail: { 哪种: 判() } }));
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
  // 动作参数里 $ 开头的字，Next 会多垫一个 $
  if (typeof v === "string" || typeof v === "number") 进.add(归一(String(v).replace(/^\$\$/, "$")));
  else if (v && typeof v === "object") for (const x of Object.values(v)) 收叶子(x, 进);
}

/** 现在页面上：人写过、草稿里没有的字（一格一条），「有没交的改动但这一页没存过任何草稿」，和还挂着几个附件（附件存不进草稿） */
export function 带不回的(未提交: number): 带不回 {
  if (typeof document === "undefined") return { 字: [], 要重填: false, 附件: 0 };
  const 稿们 = 本机草稿们().filter((x) => x.at >= 打开时刻);
  const 存着 = new Set<string>();
  for (const x of 稿们) 收叶子([x.v, x.额外], 存着);
  const 字: string[] = [];
  for (const e of 改过的框) {
    if (!e.isConnected) continue;
    const s = 框里字(e);
    if (s && !存着.has(归一(s))) 字.push(s);
  }
  return { 字, 要重填: !字.length && 未提交 > 0 && !稿们.length, 附件: 挂着附件数() };
}
