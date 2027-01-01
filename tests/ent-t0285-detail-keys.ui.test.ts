/**
 * [T-0285] 客户详情的键：C = 记沟通、T = 建待办、Alt+↑↓ = 上 / 下一位、Esc 一次只收一层。
 * 真的 useDetailKeys + FoldSplit + CustomerStep + TaskForm；整页（真 CustomerDetail）接上没有，见 ent-cust-detail-merge.ui.test.ts 的 T-0285 两条
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, 包: string;
const 桩: Plugin = { name: "detail-keys", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/link$/, "export default function L({href,prefetch,replace,scroll,onClick,...p}){return <a href={href} onClick={e=>{e.preventDefault();onClick?.(e)}} {...p}/>}");
  stub(/^next\/navigation$/, "export const useRouter=()=>({push(){},refresh(){},replace(href){window.__到?.(href)}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);");
  stub(/^\.\/todo-project-actions$/, "export const 待办项目选项=async()=>({当前:null,可选:[]});");
  stub(/customer-detail-actions$|^\.\/actions$/, "export const saveTask=async()=>({ok:true});");
  b.onLoad({ filter: /.*/, namespace: "stub" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  包 = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,Select} from 'antd';
    import {useDetailKeys} from '@/app/(app)/customers/[id]/useDetailKeys';
    import CustomerStep from '@/app/(app)/customers/[id]/CustomerStep';import TaskForm from '@/app/(app)/customers/[id]/TaskForm';
    import {ProjectFold,FoldSplit} from '@/components/project/ProjectFold';
    import {我Provider} from '@/lib/me-client';import {记地址,记进入} from '@/lib/list-return';
    const w=window; w.__C=[];
    function 详情({id,o}){
      useDetailKeys();
      const [开,set开]=React.useState(false);
      return <>
        <CustomerStep customerId={id}/>
        <ProjectFold 名='沟通记录' 连体><FoldSplit 主={o.没权限?null:{字:'新建沟通',键:'C',disabled:o.忙,onClick:()=>w.__C.push(id)}}/></ProjectFold>
        <ProjectFold 名='待办' 连体><FoldSplit 主={o.没权限?null:{字:'新建待办',键:'T',原因:o.原因,onClick:()=>set开(true)}}/></ProjectFold>
        <input id='i'/><textarea id='a'/><div id='e' contentEditable suppressContentEditableWarning>字</div>
        <select id='s'><option>甲</option></select><Select id='as' style={{width:120}} options={[{value:'1',label:'甲'}]}/>
        <TaskForm open={开} onClose={()=>set开(false)} onSaved={()=>set开(false)} customerId={id}/>
      </>;
    }
    function 页(){
      const [id,set]=React.useState('c2');const [在,set在]=React.useState(true);
      w.__到=(href)=>{ if(w.__不到站) return; history.replaceState(null,'',href); 记进入(href); set(href.split('/').pop()); };
      w.__离开=()=>set在(false);
      return 在?<详情 key={id} id={id} o={w.__o}/>:null;
    }
    if(w.__o.名单){ 记地址('客户','/customers?q=x'); 记进入('/customers'); }
    记进入(location.pathname);
    createRoot(document.getElementById('root')).render(<App><我Provider value={{id:'qa',name:'甲'}}><页/></我Provider></App>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [桩], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

type W = { __C: string[]; __听: number; __离开: () => void; __不到站?: boolean };
type 设 = { 没权限?: boolean; 忙?: boolean; 原因?: string; 名单?: boolean };
async function 开(o: 设 = {}): Promise<Page> {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } }); page.setDefaultTimeout(5000);
  await page.route("http://keys.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://keys.test/customers/c2");
  await page.evaluate((o) => {
    const w = window as unknown as Record<string, unknown> & { __听: number };
    w.__o = o; w.__听 = 0;
    const 加 = window.addEventListener.bind(window), 减 = window.removeEventListener.bind(window);
    window.addEventListener = ((t: string, ...r: [EventListener]) => { if (t === "keydown") w.__听++; 加(t, ...r); }) as typeof window.addEventListener;
    window.removeEventListener = ((t: string, ...r: [EventListener]) => { if (t === "keydown") w.__听--; 减(t, ...r); }) as typeof window.removeEventListener;
    // c1…c5 一条直链
    w.fetch = async (url: string) => {
      const i = Number(new URL(url, location.href).searchParams.get("id")!.slice(1));
      return new Response(JSON.stringify({ 上: i > 1 ? { id: `c${i - 1}`, page: 1 } : null, 下: i < 5 ? { id: `c${i + 1}`, page: 1 } : null }));
    };
  }, o);
  await page.addStyleTag({ content: 读全局样式() });
  await page.addScriptTag({ content: 包 });
  await page.locator("#i").waitFor();
  if (o.名单) await page.locator('[data-testid=rec-step-next][title^="下一条"]').waitFor();
  return page;
}
const 记了 = (p: Page) => p.evaluate(() => (window as unknown as W).__C);
const 听着 = (p: Page) => p.evaluate(() => (window as unknown as W).__听);
const 在哪 = (p: Page) => new URL(p.url()).pathname;
const 待办框 = (p: Page) => p.getByRole("dialog").filter({ hasText: "待办内容" });
const 问框 = (p: Page) => p.locator(".ant-modal-confirm").filter({ hasText: "放弃填的内容？" });

it("C 点新建沟通、T 开新建待办；大写锁定也认；键不会打进框里；悬停提示带键名", async () => {
  const page = await 开();
  try {
    await page.keyboard.press("c");
    await page.evaluate(() => document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "C", bubbles: true })));
    expect(await 记了(page)).toEqual(["c2", "c2"]);
    expect(await page.getByRole("button", { name: "新建沟通" }).getAttribute("title")).toBe("新建沟通（C）");
    expect(await page.getByRole("button", { name: "新建待办" }).getAttribute("title")).toBe("新建待办（T）");
    await page.keyboard.press("t");
    await 待办框(page).waitFor();
    expect(await page.getByPlaceholder("如：跟进预算审批进度").inputValue()).toBe("");
  } finally { await page.close(); }
});

it("打字处、选字中、按着 Cmd / Ctrl / Alt / Shift、长按、有弹窗开着：C / T 都不动", async () => {
  const page = await 开();
  try {
    for (const 处 of ["#i", "#a", "#e", "#s", "#as"]) {
      await page.locator(处).focus();
      await page.keyboard.press("c"); await page.keyboard.press("t");
    }
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    await page.keyboard.press("Escape");
    await page.evaluate(() => {
      for (const 多 of [{ isComposing: true }, { keyCode: 229 }, { metaKey: true }, { ctrlKey: true }, { altKey: true }, { shiftKey: true }, { repeat: true }])
        for (const key of ["c", "t"]) document.body.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, ...多 }));
    });
    expect(await 记了(page)).toEqual([]);
    expect(await 待办框(page).count()).toBe(0);
    // 选择框刚按 Esc、收起动画没完时算「有浮层」，等它真收了再按
    await page.waitForFunction(() => [...document.querySelectorAll(".ant-select-dropdown")].every((e) => e.classList.contains("ant-select-dropdown-hidden")));
    await page.keyboard.press("t");
    await 待办框(page).waitFor();
    // 焦点不在输入框里、弹窗还开着
    await page.evaluate(() => { (document.activeElement as HTMLElement)?.blur(); document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "c", bubbles: true })); });
    expect(await 记了(page)).toEqual([]);
  } finally { await page.close(); }
});

it("没权限（按钮不摆）、按钮灰着：按键也不动", async () => {
  for (const o of [{ 没权限: true }, { 忙: true, 原因: "公海客户先领取" }] as 设[]) {
    const page = await 开(o);
    try {
      await page.keyboard.press("c"); await page.keyboard.press("t");
      await page.waitForTimeout(150);
      expect(await 记了(page), JSON.stringify(o)).toEqual([]);
      expect(await 待办框(page).count(), JSON.stringify(o)).toBe(0);
    } finally { await page.close(); }
  }
});

it("Esc 一次收一层：日期面板 → 放弃那一问 → 弹窗；写过字的不直接丢", async () => {
  const page = await 开();
  try {
    await page.keyboard.press("t");
    await 待办框(page).waitFor();
    const 字 = page.getByPlaceholder("如：跟进预算审批进度");
    await 字.fill("回访");
    await page.locator(".ant-picker input").click();
    const 面板 = page.locator(".ant-picker-dropdown:not(.ant-picker-dropdown-hidden)");
    await 面板.waitFor();
    await page.keyboard.press("Escape");
    await 面板.waitFor({ state: "hidden" });
    expect(await 问框(page).count()).toBe(0);
    expect(await 待办框(page).isVisible()).toBe(true);
    await page.keyboard.press("Escape");
    await 问框(page).waitFor();
    await page.keyboard.press("Escape");
    await 问框(page).waitFor({ state: "hidden" });
    expect(await 待办框(page).isVisible()).toBe(true);
    expect(await 字.inputValue()).toBe("回访");
  } finally { await page.close(); }
});

it("Alt+↑↓ 换上 / 下一位；裸 ↑↓、打字处、有弹窗时不换；到头不动；没名单不动", async () => {
  const page = await 开({ 名单: true });
  try {
    expect(await page.getByTestId("rec-step-next").getAttribute("title")).toMatch(/^下一条（(Alt\+|⌥)↓）$/);
    await page.keyboard.press("ArrowDown");
    await page.locator("#a").focus(); await page.keyboard.press("Alt+ArrowDown");
    expect(在哪(page)).toBe("/customers/c2");
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    await page.keyboard.press("Alt+ArrowDown");
    await page.waitForURL("**/customers/c3");
    await page.keyboard.press("Alt+ArrowUp"); await page.waitForURL("**/customers/c2");
    await page.keyboard.press("Alt+ArrowUp"); await page.waitForURL("**/customers/c1");
    await page.locator("[data-testid=rec-step-prev]:disabled").waitFor();
    await page.keyboard.press("Alt+ArrowUp");
    expect(在哪(page)).toBe("/customers/c1");
    await page.keyboard.press("t"); await 待办框(page).waitFor();
    await page.evaluate(() => { (document.activeElement as HTMLElement)?.blur(); document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", altKey: true, bubbles: true })); });
    expect(在哪(page)).toBe("/customers/c1");
  } finally { await page.close(); }
  const 没 = await 开();
  try {
    await 没.keyboard.press("Alt+ArrowDown");
    expect(在哪(没)).toBe("/customers/c2");
  } finally { await 没.close(); }
});

it("换客户不重复挂、离开就卸；正在换人、内容没到时 C 不记到上一位头上", async () => {
  const page = await 开({ 名单: true });
  try {
    const 起 = await 听着(page);
    for (const n of [3, 4]) { await page.keyboard.press("Alt+ArrowDown"); await page.waitForURL(`**/customers/c${n}`); }
    expect(await 听着(page)).toBe(起);
    // 地址先变、内容后到：等换人的记号没了再按（没到时按了不动，下面另测）
    await page.locator('[data-testid="rec-step"][data-moving]').waitFor({ state: "detached" });
    await page.keyboard.press("c");
    expect(await 记了(page)).toEqual(["c4"]);
    await page.evaluate(() => { (window as unknown as W).__不到站 = true; });
    await page.keyboard.press("Alt+ArrowDown");
    await page.locator('[data-testid="rec-step"][data-moving]').waitFor({ state: "attached" }); // 记号挂上才算「正在换人」
    await page.keyboard.press("c");
    expect(await 记了(page)).toEqual(["c4"]);
    await page.evaluate(() => (window as unknown as W).__离开());
    await page.locator("#i").waitFor({ state: "detached" });
    expect(await 听着(page)).toBe(起 - 1);
  } finally { await page.close(); }
});
