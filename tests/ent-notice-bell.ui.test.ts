/**
 * 企业版站内通知的铃铛（components/NoticeBell.tsx，11-01）。
 *
 *   左栏里「消息」一行（12-25）：右边写未读条数（红底）；aria-label「消息，N 条未读」
 *   点了去消息页 /messages（12-26，原来是右侧抽屉），铃铛自己不读列表
 *   清单上的规则（豁免、驳回、挂靠旧文案、展开全文、全部已读、晚到的未读数等）在 ent-messages.ui.test.ts
 */
import { 数据失效事件 } from "@/lib/page-fresh";
import { 读全局样式 } from "./css-read";
import { beforeAll, afterAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import { 补全动作桩 } from "./helpers/action-stubs";
import path from "node:path";
import { readFileSync } from "node:fs";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser; let bundle: string;
const plugin: Plugin = { name: "ent-notice-bell", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/navigation$/, "import {useSyncExternalStore} from 'react';const 记=(u)=>{(window.__去||(window.__去=[])).push(u)};export const useRouter=()=>({push:记,refresh(){window.__刷=(window.__刷||0)+1},replace:记});export const usePathname=()=>useSyncExternalStore((f)=>{addEventListener('popstate',f);return ()=>removeEventListener('popstate',f)},()=>location.pathname);export const useSearchParams=()=>new URLSearchParams(location.search);");
  stub(/notice-actions$/, 补全动作桩("src/app/(app)/notice-actions.ts",
    "export const 读通知动静=async()=>{if(window.__闸)await window.__闸;return {未读:window.__未,最新:window.__新||0}};"));
  b.onLoad({ filter: /.*/, namespace: "stub" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import NoticeBell from '@/components/NoticeBell';
    window.__画=(o)=>{
      window.__未=o.未读;
      createRoot(document.getElementById('root')).render(<App><div style={{display:'flex'}}>
        <nav className="rail" aria-label="主导航"><div className="rail-top">
          <button type="button" className="rail-search"><span>搜索</span><kbd>⌘K</kbd></button>
        </div><div className="rail-nav"><NoticeBell 初始未读={o.未读}/></div></nav>
        <main style={{flex:1,minWidth:0,padding:24}}>页面</main>
      </div></App>);
    };
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" });
  bundle = r.outputFiles[0].text; browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 打开(width = 1280): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width, height: 800 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://ent.test/**", r => r.fulfill({ contentType: "text/html", body: "<!doctype html><html><meta charset='utf-8'><body><div id='root'></div></body></html>" }));
  await page.goto("http://ent.test/customers");
  await page.addStyleTag({ content: 读全局样式() });
  await page.addScriptTag({ content: bundle });
  await page.evaluate(() => (window as unknown as { __画: (o: unknown) => void }).__画({ 未读: 2 }));
  await page.locator(".notice-bell").waitFor();
  return { page, errors };
}
const 铃 = (page: Page) => page.locator(".notice-bell");

it("数 = 未读；点铃铛去消息页，不开抽屉", async () => {
  const { page, errors } = await 打开();
  expect(await 铃(page).getAttribute("aria-label")).toBe("消息，2 条未读");
  // 12-25：「消息」一行，右边写未读条数
  expect(await 铃(page).locator("b").innerText()).toBe("消息");
  expect(await 铃(page).locator(".notice-count").innerText()).toBe("2");
  await 铃(page).click();
  expect(await page.evaluate(() => (window as unknown as { __去?: string[] }).__去)).toEqual(["/messages"]);
  expect(await page.locator(".ant-drawer").count()).toBe(0);
  expect(errors).toEqual([]); await page.close();
});

it.each([1024, 1280])("Windows %ipx：「消息」一行在搜索框下面、不出左栏，页面不横向溢出", async (w) => {
  const { page } = await 打开(w);
  const 栏 = await page.locator("nav.rail").boundingBox();
  const 搜 = await page.locator(".rail-search").boundingBox();
  const 钟 = await 铃(page).boundingBox();
  expect(钟!.y).toBeGreaterThanOrEqual(搜!.y + 搜!.height);
  expect(钟!.x + 钟!.width).toBeLessThanOrEqual(栏!.x + 栏!.width + 1);
  expect(await page.locator(".rail-search span").evaluate((e) => e.getBoundingClientRect().height)).toBeLessThan(24);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.close();
});

it("叫法统一成「消息」、未读数是红底（12-25 对线上修）：左栏数字和手机顶栏读屏名", async () => {
  const { page, errors } = await 打开();
  try {
    const 红 = await page.evaluate(() => { const s = document.createElement("span"); s.style.background = "var(--danger)"; document.body.append(s); const c = getComputedStyle(s).backgroundColor; s.remove(); return c; });
    expect(await page.locator(".notice-count").evaluate((e) => getComputedStyle(e).backgroundColor)).toBe(红);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
  // 手机顶栏那颗只有图标，名字在读屏名里（NoticeBell 的 手机 分支）
  expect(readFileSync("src/components/NoticeBell.tsx", "utf8")).toContain('const 说法 = 未读 > 0 ? `消息，${未读} 条未读` : "消息";');
});

it("本页办了事（数据失效事件）：红数当场重问，不等下一分钟", async () => {
  const { page, errors } = await 打开();
  try {
    await expect.poll(() => 铃(page).getAttribute("aria-label")).toBe("消息，2 条未读");
    await page.evaluate(async (事) => {
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      (window as unknown as { __未: number }).__未 = 0;
      window.dispatchEvent(new Event(事));
    }, 数据失效事件);
    await expect.poll(() => 铃(page).getAttribute("aria-label")).toBe("消息");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("刚把线索转走（留住本页）：自己收到的那条新通知只改红数，不发整页刷新，下次再问也不补发", async () => {
  const { page, errors } = await 打开();
  try {
    await page.evaluate((事) => {
      const w = window as unknown as { __未: number; __新: number; __收: unknown[] };
      w.__收 = [];
      window.addEventListener(事, (e) => w.__收.push((e as CustomEvent).detail ?? null));
      w.__未 = 3; w.__新 = 5;
      window.dispatchEvent(new CustomEvent(事, { detail: { 页已新: true, 留住本页: true } }));
    }, 数据失效事件);
    await expect.poll(() => 铃(page).getAttribute("aria-label")).toBe("消息，3 条未读");
    // 平常那种问法：基线已经跟上，不再当成新通知；再来一条更新的才发
    await page.evaluate(() => { (window as unknown as { __未: number }).__未 = 4; document.dispatchEvent(new Event("visibilitychange")); });
    await expect.poll(() => 铃(page).getAttribute("aria-label")).toBe("消息，4 条未读");
    const 收 = () => page.evaluate(() => (window as unknown as { __收: unknown[] }).__收);
    expect(await 收()).toEqual([{ 页已新: true, 留住本页: true }]);
    await page.evaluate(() => { (window as unknown as { __新: number }).__新 = 9; document.dispatchEvent(new Event("visibilitychange")); });
    await expect.poll(收).toEqual([{ 页已新: true, 留住本页: true }, null]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

/** 换页：和真 Next 一样，路径变了订着 usePathname 的组件重画 */
const 换路 = (page: Page, 到: string) => page.evaluate((u) => { history.pushState(null, "", u); dispatchEvent(new PopStateEvent("popstate")); }, 到);
const 收们 = (page: Page) => page.evaluate(() => (window as unknown as { __收: unknown[] }).__收);
const 转走 = (page: Page) => page.evaluate((事) => {
  const w = window as unknown as { __未: number; __新: number; __收: unknown[] };
  w.__收 = [];
  window.addEventListener(事, (e) => w.__收.push((e as CustomEvent).detail ?? null));
  w.__未 = 3; w.__新 = 5;
  window.dispatchEvent(new CustomEvent(事, { detail: { 页已新: true, 留住本页: true } }));
}, 数据失效事件);
const 留 = { 页已新: true, 留住本页: true };

it("留住本页之后路径变了：补发一次，而且只一次", async () => {
  const { page, errors } = await 打开();
  try {
    await 转走(page);
    await expect.poll(() => 铃(page).getAttribute("aria-label")).toBe("消息，3 条未读");
    expect(await 收们(page)).toEqual([留]);
    await 换路(page, "/projects");
    await expect.poll(() => 收们(page)).toEqual([留, null]);
    await 换路(page, "/customers");
    await page.waitForTimeout(200);
    expect(await 收们(page)).toEqual([留, null]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("问回来之前人就离开了：照常发", async () => {
  const { page, errors } = await 打开();
  try {
    await page.evaluate(() => { const w = window as unknown as { __闸?: Promise<void>; __放: () => void }; w.__闸 = new Promise((r) => { w.__放 = r; }); });
    await 转走(page);
    await 换路(page, "/projects");
    expect(await 收们(page)).toEqual([留]);
    await page.evaluate(() => (window as unknown as { __放: () => void }).__放());
    await expect.poll(() => 收们(page)).toEqual([留, null]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
