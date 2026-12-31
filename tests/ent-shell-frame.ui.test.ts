/**
 * 外壳两种宽度共用一个骨架（T-1131，components/ShellFrame.tsx）。
 * 真浏览器 + 真 antd + 真 globals.css + 真 AppShell，页面换成带输入框、弹窗的假页面：
 *   跨 767    输入的字、开着的弹窗、滚到哪都还在，正文只挂载一次
 *   只有一份  AI 面板、名单、底栏、搜索、更新条每种宽度各一份
 *   类名      手机那套和 antd 自己的 Layout / Content 逐字一样
 *   水合      服务端按电脑宽流式出首屏，手机上水合（含正文还没流到）不报错
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import { createRequire } from "node:module";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

type 参 = { 底栏?: boolean; 视图?: boolean; 桌面?: boolean; ai?: boolean; 晚?: boolean; 记录页?: boolean };
type W = { __渲: (p: 参) => void; __水合: (p: 参) => void; __去: (p: string) => void; __挂: number; __错: string[]; __正文到: () => void; __余: string };

/** 空子件只留一个带记号的空块，数得出摆了几份；next 的路由换成可以当场改地址的 */
const 插件: Plugin = { name: "ent-shell-frame", setup(b) {
  b.onResolve({ filter: /^next\/(navigation|link)$/ }, (a) => ({ path: a.path, namespace: "fixture" }));
  b.onResolve({ filter: /(^|\/)(WhatsNew|UpdateRow|FeedbackButton|AiCost|RailResizer|AwaitAssignTodo|RecordView|ProjectDetail|NoticeBell|AiDock|MobileNoteSheet)$/ }, (a) => ({ path: path.basename(a.path), namespace: "empty-child" }));
  b.onLoad({ filter: /.*/, namespace: "empty-child" }, (a) => ({ loader: "jsx", resolveDir: process.cwd(), contents: a.path === "AiDock"
    ? "export default function Dock(){return <aside data-testid='dock'/>}"
    : "export default function Empty(){return null} export function AiMeterBar(){return null}" }));
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ resolveDir: process.cwd(), loader: "jsx", contents: a.path === "next/link"
    ? "export default function Link({href,prefetch,unstable_dynamicOnHover,...p}){return <a {...p} href={href}/>} export const useLinkStatus=()=>({pending:false});"
    : `import {useSyncExternalStore} from 'react';let 路='/projects/p1';const 听=new Set();globalThis.__去=(p)=>{路=p;听.forEach(f=>f())};
       export const useRouter=()=>({push(){},replace(){},refresh(){},prefetch(){}});
       export const usePathname=()=>useSyncExternalStore((f)=>{听.add(f);return()=>听.delete(f)},()=>路,()=>'/projects/p1');
       export const useSearchParams=()=>new URLSearchParams();` }));
} };

const 树 = `
  import React,{use,useEffect,useState} from 'react';import {App,ConfigProvider,Input,Layout,Modal} from 'antd';import {themeConfig} from '@/lib/theme';import {usePathname} from 'next/navigation';
  import MotionTheme from '@/components/MotionTheme';
  import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';import Shell from '@/components/AppShell';
  let 放;const 到=new Promise(r=>{放=r});globalThis.__正文到=()=>放('到了');globalThis.__挂=0;
  function 正文({晚,记录页}){
    if(晚) use(到);
    const [弹,set弹]=useState(false);
    useEffect(()=>{globalThis.__挂++},[]);
    // 记录页：宽时整页不滚、滚的是正文里的 .rec，手机整页滚
    if(记录页) return <div className="rec-page" data-testid="page"><div className="rec"><div>{Array.from({length:80},(_,i)=><div key={i} data-row={i} style={{height:30}}>第{i}行</div>)}</div></div></div>;
    return <div data-testid="page"><Input aria-label="手填"/><button onClick={()=>set弹(true)}>开弹窗</button>
      <Modal open={弹} title="假弹窗" onCancel={()=>set弹(false)}><Input aria-label="弹窗里填"/></Modal>
      {Array.from({length:80},(_,i)=><div key={i} style={{height:30}}>第{i}行</div>)}</div>;
  }
  function 页({晚,记录页}){const p=usePathname();return <正文 key={p} 晚={晚} 记录页={记录页}/>}
  export const 整棵=(参)=><ConfigProvider theme={themeConfig}><MotionTheme><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}>
    <Shell user={{id:'qa',name:'测试同事',email:'qa@example.test',role:'ADMIN',title:''}} desktop={Boolean(参.桌面)} 反馈去向="none"
      企业版项目={true} 企业版={true} 手机底栏={Boolean(参.底栏)} pane={<aside data-testid="pane"/>} ai={参.ai?{models:[]}:null} 要跟={{逾期:0,今天:0}} 项目收藏={[]}
      正在视图={参.视图?{名:'测试乙'}:null} 全局搜索={async()=>({客户:[],项目:[],联系人:[]})}><页 晚={参.晚} 记录页={参.记录页}/></Shell>
    <div hidden><Layout data-testid="真根" className={参.底栏?'has-bottom-nav':undefined}><Layout.Content data-testid="真正文" className="app-content"/></Layout></div>
  </BusinessProvider></App></MotionTheme></ConfigProvider>;`;

const 打 = async (入口: string, 端: "browser" | "node") => (await build({
  bundle: true, write: false, jsx: "automatic", platform: 端, format: 端 === "node" ? "cjs" : "iife", alias: { "@": path.resolve("src") },
  define: { "process.env.NODE_ENV": '"development"' }, logLevel: "silent", plugins: [插件],
  // 开发版 React：水合不一致在开发版里报得最全
  stdin: { loader: "tsx", resolveDir: process.cwd(), contents: 树 + 入口 },
})).outputFiles[0].text;

let browser: Browser, 包: string, 服务端: string;
beforeAll(async () => {
  包 = await 打(`
    import {createRoot,hydrateRoot} from 'react-dom/client';
    const 根=()=>document.getElementById('root');window.__错=[];
    window.__渲=(参)=>createRoot(根()).render(整棵(参));
    window.__水合=(参)=>hydrateRoot(根(),整棵(参),{onRecoverableError:(e)=>window.__错.push(String(e.message||e))});`, "browser");
  服务端 = await 打(`
    import {renderToPipeableStream} from 'react-dom/server';import {PassThrough} from 'node:stream';
    module.exports=(参)=>new Promise((好,坏)=>{let 出='';const 错=[];const 口=new PassThrough();口.on('data',(c)=>{出+=c});
      const 流=renderToPipeableStream(整棵(参),{onShellReady(){流.pipe(口);setImmediate(()=>{const 首=出;出='';
        好({首,余:()=>口.readableEnded?出:new Promise((r)=>{口.on('end',()=>r(出));globalThis.__正文到()}),错})})},onShellError:坏,onError(e){错.push(String(e?.stack||e))}})});`, "node");
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 空页(宽: number, 高: number, 体 = ""): Promise<{ page: Page; 错: string[] }> {
  const page = await (await browser.newContext({ viewport: { width: 宽, height: 高 } })).newPage();
  page.setDefaultTimeout(5000);
  const 错: string[] = [];
  page.on("pageerror", (e) => 错.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && /hydrat|did not match/i.test(m.text())) 错.push(m.text()); });
  await page.route("http://ent.test/**", (r) => r.fulfill({ contentType: "text/html", body: `<!doctype html><meta charset='utf-8'><link rel='icon' href='data:,'><div id='root'>${体}</div>` }));
  await page.goto("http://ent.test/projects/p1");
  await page.addStyleTag({ content: 读全局样式() });
  await page.addScriptTag({ content: 包 });
  return { page, 错 };
}
async function 开(宽: number, 高: number, p: 参 = {}) {
  const r = await 空页(宽, 高);
  await r.page.evaluate((x) => (window as unknown as W).__渲(x), p);
  await r.page.getByTestId("page").waitFor();
  return r;
}
const 挂了 = (page: Page) => page.evaluate(() => (window as unknown as W).__挂);
const 宽壳 = (page: Page) => page.locator("nav.rail");
const 窄壳 = (page: Page) => page.locator("header.m-top");
const 收 = (page: Page) => page.context().close();

describe("跨 767 正文不重挂", () => {
  for (const [名, 起, 去] of [["1440 缩到 390 再拉回", [1440, 900], [390, 844]], ["390 横成 844 再转回", [390, 844], [844, 390]]] as const) {
    it(`${名}：手填的字、开着的弹窗、滚动位置都在，只挂载一次`, async () => {
      const { page, 错 } = await 开(起[0], 起[1]);
      try {
        const 壳 = (宽: number) => (宽 <= 767 ? 窄壳(page) : 宽壳(page)).waitFor({ state: "attached" });
        await page.getByLabel("手填").fill("填了一半");
        await page.evaluate(() => scrollTo(0, 600));
        await page.setViewportSize({ width: 去[0], height: 去[1] });
        await 壳(去[0]);
        expect(await page.getByLabel("手填").inputValue()).toBe("填了一半");
        expect(Math.abs((await page.evaluate(() => scrollY)) - 600), "每跨一次浏览器会差出约 1px，来回不到 4px 不算丢").toBeLessThan(4);
        await page.getByRole("button", { name: "开弹窗" }).evaluate((x: HTMLElement) => x.click());
        await page.getByLabel("弹窗里填").fill("弹窗也填了");
        await page.setViewportSize({ width: 起[0], height: 起[1] });
        await 壳(起[0]);
        expect(await page.getByLabel("弹窗里填").isVisible()).toBe(true);
        expect(await page.getByLabel("弹窗里填").inputValue()).toBe("弹窗也填了");
        expect(await page.getByLabel("手填").inputValue()).toBe("填了一半");
        expect(Math.abs((await page.evaluate(() => scrollY)) - 600), "每跨一次浏览器会差出约 1px，来回不到 4px 不算丢").toBeLessThan(4);
        expect(await 挂了(page)).toBe(1);
        expect(错).toEqual([]);
      } finally { await 收(page); }
    }, 60_000);
  }

  for (const [名, p] of [["看别人视角", { 视图: true }], ["桌面端", { 桌面: true }]] as [string, 参][]) {
    it(`${名}：缩窄再拉回，手填的字还在`, async () => {
      const { page } = await 开(1440, 900, p);
      try {
        await page.getByLabel("手填").fill("填了一半");
        await page.setViewportSize({ width: 390, height: 844 });
        await 窄壳(page).waitFor();
        await page.setViewportSize({ width: 1440, height: 900 });
        await 宽壳(page).waitFor();
        expect(await page.getByLabel("手填").inputValue()).toBe("填了一半");
        expect(await 挂了(page)).toBe(1);
      } finally { await 收(page); }
    }, 60_000);
  }

  it("记录页手机滚到中段，转横屏再转回还在那一段；停在开头的仍在开头", async () => {
    const { page, 错 } = await 开(390, 844, { 记录页: true });
    try {
      // 屏幕中线上是第几行
      const 看到 = () => page.evaluate(() => [...document.querySelectorAll<HTMLElement>("[data-row]")].findIndex((x) => x.getBoundingClientRect().bottom > innerHeight / 2));
      const 转 = async (宽: number, 高: number) => {
        await page.setViewportSize({ width: 宽, height: 高 });
        await (宽 <= 767 ? 窄壳(page) : 宽壳(page)).waitFor({ state: "attached" });
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r)))));
      };
      await page.evaluate(() => scrollTo(0, 900));
      // 等滚动事件发出去（真人滚完总隔着几帧才转屏）
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      const 原 = await 看到();
      await 转(844, 390);
      expect(Math.abs((await 看到()) - 原), "横过来差一屏以内").toBeLessThan(13);
      await 转(390, 844);
      expect(Math.abs((await 看到()) - 原), "转回来差一屏以内").toBeLessThan(28);
      await page.evaluate(() => scrollTo(0, 0));
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      await 转(844, 390);
      expect(await page.locator(".rec").evaluate((x) => x.scrollTop)).toBe(0);
      await 转(390, 844);
      expect(await page.evaluate(() => scrollY)).toBe(0);
      expect(错).toEqual([]);
    } finally { await 收(page); }
  }, 60_000);

  it("记录页电脑滚到中段，缩到手机宽再拉回还看得到原来靠顶那一行", async () => {
    const { page, 错 } = await 开(1280, 800, { 记录页: true });
    try {
      const 两帧 = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      const 转 = async (宽: number, 高: number) => {
        await page.setViewportSize({ width: 宽, height: 高 });
        await (宽 <= 767 ? 窄壳(page) : 宽壳(page)).waitFor({ state: "attached" });
        await 两帧(); await 两帧();
      };
      await page.locator(".rec").evaluate((x) => { x.scrollTop = 900; });
      await 两帧();
      const 原 = await page.evaluate(() => {
        const 顶 = document.querySelector(".rec")!.getBoundingClientRect().top;
        return [...document.querySelectorAll("[data-row]")].findIndex((x) => x.getBoundingClientRect().top >= 顶);
      });
      for (const [宽, 高] of [[390, 844], [1280, 800]]) {
        await 转(宽, 高);
        const 位 = (await page.locator(`[data-row="${原}"]`).boundingBox())!;
        expect(位.y, `${宽} 宽：那一行在屏幕里`).toBeGreaterThanOrEqual(0);
        expect(位.y + 位.height, `${宽} 宽：那一行在屏幕里`).toBeLessThanOrEqual(高);
      }
      expect(错).toEqual([]);
    } finally { await 收(page); }
  }, 60_000);

  it("换页不带上一页的内容", async () => {
    const { page } = await 开(1440, 900);
    try {
      await page.getByLabel("手填").fill("上一页填的");
      await page.setViewportSize({ width: 390, height: 844 });
      await 窄壳(page).waitFor();
      await page.evaluate(() => (window as unknown as W).__去("/projects/p2"));
      await expect.poll(() => page.getByLabel("手填").inputValue()).toBe("");
      expect(await page.locator(".page-fade").getAttribute("data-page")).toBe("/projects/p2");
    } finally { await 收(page); }
  }, 60_000);
});

describe("每种宽度只有一份，类名和原来一样", () => {
  it("AI 面板、名单、底栏、搜索、更新条、正文，来回跨一遍都只有一份", async () => {
    const { page } = await 开(1440, 900, { ai: true, 底栏: true });
    try {
      const 数 = async () => {
        const n = (s: string) => page.locator(s).count();
        // 搜索单没开过时不在页面上：叫它开一次，数开出来几张（关上只是藏起来）
        await page.evaluate(() => window.dispatchEvent(new Event("cmdbar:open")));
        await page.locator(".cmdk").first().waitFor();
        const 单 = await n(".cmdk");
        await page.keyboard.press("Escape");
        await page.locator(".cmdk").first().waitFor({ state: "hidden" });
        return { 搜索: 单, 面板: await n("[data-testid=dock]"), 名单: await n("[data-testid=pane]"), 更新: await n(".upd-slot"), 正文: await n("main.app-content:not([data-testid])"), 左栏: await n("nav.rail"), 顶栏: await n("header.m-top"), 底栏: await n("nav[aria-label=底部导航]") };
      };
      const 宽时 = { 搜索: 1, 面板: 1, 名单: 1, 更新: 1, 正文: 1, 左栏: 1, 顶栏: 0, 底栏: 0 };
      expect(await 数()).toEqual(宽时);
      await page.setViewportSize({ width: 390, height: 844 });
      await page.locator("nav[aria-label=底部导航]").waitFor();
      expect(await 数()).toEqual({ ...宽时, 左栏: 0, 顶栏: 1, 底栏: 1 });
      await page.setViewportSize({ width: 1440, height: 900 });
      await 宽壳(page).waitFor();
      expect(await 数()).toEqual(宽时);
    } finally { await 收(page); }
  }, 60_000);

  for (const 底栏 of [false, true]) it(`390 首次打开${底栏 ? "（有底栏）" : ""}：根和正文的类名逐字等于 antd 自己画的`, async () => {
    const { page } = await 开(390, 844, { 底栏 });
    try {
      const 量 = await page.evaluate(() => {
        const 正 = document.querySelector("main.app-content:not([data-testid])")!, 根 = 正.parentElement!;
        const 真 = (n: string) => document.querySelector(`[data-testid=${n}]`)!.className;
        return { 根: 根.className, 真根: 真("真根"), 正: 正.className, 真正: 真("真正文"), 根样: 根.getAttribute("style"), 正样: 正.getAttribute("style"), 根排: getComputedStyle(根).flexDirection, 正长: getComputedStyle(正).flexGrow };
      });
      expect([量.根]).toEqual([量.真根]);
      expect([量.正]).toEqual([量.真正]);
      expect(量.根样).toBe("min-height: 100vh; background: var(--shell-gap-bg); --m-top-h: 48px;");
      expect(量.正样).toBe("padding: var(--main-pad, 22px 26px);");
      expect(量.根排).toBe("column");
      expect(量.正长).toBe("1");
    } finally { await 收(page); }
  }, 60_000);

  it("1440 首次打开：根是 shell，正文是 main app-content，不带 antd 的类", async () => {
    const { page } = await 开(1440, 900);
    try {
      const 正 = page.locator("main.app-content:not([data-testid])");
      expect(await 正.getAttribute("class")).toBe("main app-content");
      expect(await 正.getAttribute("style")).toBe("padding: var(--main-pad, 22px 26px);");
      expect(await 正.evaluate((x) => x.parentElement!.className)).toMatch(/^shell( |$)(?!.*(ant-|css-))/);
      expect(await page.locator(".page-fade").getAttribute("style")).toBe("max-width: 1720px; margin: 0px auto;");
    } finally { await 收(page); }
  }, 60_000);
});

describe("水合", () => {
  for (const 宽 of [390, 1440]) for (const 晚 of [false, true]) {
    it(`${宽} 宽${晚 ? "，正文还没流到就水合" : ""}：不报错，正文出来能填，只挂载一次`, async () => {
      const m = { exports: {} as unknown };
      new Function("require", "module", "exports", 服务端)(createRequire(path.resolve("package.json")), m, m.exports);
      const { 首, 余, 错: 服务端错 } = await (m.exports as (p: 参) => Promise<{ 首: string; 余: () => Promise<string>; 错: string[] }>)({ 晚, 底栏: true });
      const 尾 = await 余();
      expect(服务端错).toEqual([]);
      expect(首.includes("手填")).toBe(!晚);
      const { page, 错 } = await 空页(宽, 844, 首);
      try {
        // 正文没流完时浏览器还在「读取中」；React 认这个状态，读完了还缺的那块它当成服务端没画完
        if (晚) await page.evaluate(() => Object.defineProperty(document, "readyState", { configurable: true, get: () => "loading" }));
        await page.evaluate((x) => (window as unknown as W).__水合(x), { 晚, 底栏: true });
        await (宽 <= 767 ? 窄壳(page) : 宽壳(page)).waitFor();
        if (晚) {
          expect(await page.getByTestId("page").count()).toBe(0);
          // 浏览器收到后半段：内联脚本照跑（innerHTML 塞进去的不跑）
          await page.evaluate((h) => { document.body.append(document.createRange().createContextualFragment(h)); (window as unknown as W).__正文到(); delete (document as { readyState?: string }).readyState; }, 尾);
        }
        await page.getByLabel("手填").fill("能填");
        await expect.poll(() => 挂了(page)).toBe(1);
        expect(await page.getByTestId("page").count()).toBe(1);
        expect(await page.getByTestId("page-skeleton").count()).toBe(0);
        expect(await page.getByLabel("手填").inputValue()).toBe("能填");
        expect([...错, ...(await page.evaluate(() => (window as unknown as W).__错))]).toEqual([]);
      } finally { await 收(page); }
    }, 60_000);
  }
});
