/**
 * 二阶段 10.3 小单 A：手机底部导航（开关 mobile-bottom-nav）。真浏览器 + 真 antd + 真 globals.css + 真 AppShell。
 *   开着   390 宽有四格：待办 / 客户 / 速记 / 首页（12-25 对线上修：改回线上次序）；页面不横向撑出；375 同
 *   关着   没有底栏（也没有 has-bottom-nav 的留白）
 *   跳转   点每一格跳到对的页；当前页那格亮
 *   留白   滚到底，最后一行不被底栏挡
 *   桌面   1280 宽开着开关也不出底栏
 * 认元素用 role / 文字。
 */
import { 读全局样式 } from "./css-read";
import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser;
let 包: string;

const 插件: Plugin = { name: "ent-ai-float", setup(b) {
  b.onResolve({ filter: /^next\/(navigation|link)$/ }, (a) => ({ path: a.path, namespace: "fixture" }));
  b.onResolve({ filter: /(^|\/)(WhatsNew|UpdateRow|FeedbackButton|AiCost|RailResizer|AwaitAssignTodo|RecordView|ProjectDetail|NoticeBell|DockThreads)$/ }, (a) => ({ path: a.path, namespace: "empty-child" }));
  b.onLoad({ filter: /.*/, namespace: "empty-child" }, () => ({ contents: "export default function Empty(){return null} export function AiMeterBar(){return null}" }));
  b.onResolve({ filter: /(^|\/)customer-pick$/ }, (a) => ({ path: a.path, namespace: "pick" }));
  b.onLoad({ filter: /.*/, namespace: "pick" }, () => ({ contents: "export async function 搜客户(){return [{id:'c1',name:'最近的王总',附注:'某某公司'}]}" }));
  b.onResolve({ filter: /dashboard\/HomeChat$/ }, (a) => ({ path: a.path, namespace: "homechat" }));
  b.onLoad({ filter: /.*/, namespace: "homechat" }, () => ({ resolveDir: process.cwd(), loader: "jsx", contents: `
    import React from 'react';import {useThread,addTurn} from '@/lib/agent/home-thread';import {runJob} from '@/lib/ai-jobs';
    import AiQuickAsks from '@/components/AiQuickAsks';
    export default function HomeChat({scope,空屏快捷}){
      const t=useThread(scope);
      window.__问=(q)=>addTurn(scope,{question:q,kind:'ask'});
      window.__跑=(q)=>{const x=addTurn(scope,{question:q,kind:'ask'});runJob('home:'+x.id,()=>new Promise(r=>{window.__完=()=>r({ok:true,value:1})}));};
      return <div className={'cli cli-narrow'+(t.length?'':' cli-empty')}><div className="cli-col">
        {t.map(x=><p key={x.id}>{x.question} 的回答</p>)}
        {!t.length && 空屏快捷 && <AiQuickAsks 项={空屏快捷} 问={(q)=>addTurn(scope,{question:q,kind:'ask'})}/>}
        <div className={'cli-composer'+(t.length?' cli-composer-sticky':'')}>
          <div className="cli-input cli-input-rich"><textarea aria-label="问一句" rows={1} placeholder="问一位客户，或问一个数"/>
            <div className="cli-bar2"><div className="cli-bar2-l"><button type="button" className="cli-tool" aria-label="更多入口">+</button></div>
              <div className="cli-bar2-r"><button type="button" className="mp-btn" aria-label="模型：auto">auto</button><button type="button" className="cli-send" aria-label="问">↑</button></div></div></div>
          <div className="cli-hints"><span><kbd>Enter</kbd> 发送 · <kbd>Shift+Enter</kbd> 换行 · <kbd>/</kbd> 命令</span><span>免费次数还剩 20 次 · 每问用 1 次</span></div>
        </div>
      </div></div>;
    }` }));
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ resolveDir: process.cwd(), contents: a.path === "next/link"
    ? `import React from 'react';export default function Link({href,onClick,prefetch,unstable_dynamicOnHover,children,...p}){return React.createElement('a',{...p,href,onClick:e=>{onClick?.(e);if(!e.defaultPrevented){e.preventDefault();window.__route=href}}},children)}`
    : `export const useRouter=()=>({push:p=>window.__route=p,refresh:()=>{}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);` }));
} };

beforeAll(async () => {
  const r = await build({ bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, logLevel: "silent", plugins: [插件], stdin: { loader: "tsx", resolveDir: process.cwd(), contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import MotionTheme from '@/components/MotionTheme';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';import '@/app/(app)/PageParts';import Shell from '@/components/AppShell';
    window.__route='';
    const 长='华东超长名字展览展示器材制造与进出口贸易集团股份有限公司上海分公司第二事业部';
    function 页(){return <div>{Array.from({length:40},(_,i)=><div key={i} style={{padding:'8px 0',borderBottom:'1px solid #eee'}}>第{i}家{长}</div>)}<div id="末行">最后一行</div></div>;}
    createRoot(document.getElementById('root')).render(<MotionTheme><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}>
      <Shell user={{id:'qa',name:'测试同事',email:'qa@example.test',role:'ADMIN',title:''}} workspace={{name:'工作区'}} desktop={false} 反馈去向="none"
        企业版项目={true} 企业版={true} 手机底栏={window.__底栏!==false} pane={null} ai={null} 要跟={window.__要跟||{逾期:0,今天:0}} 收藏={[]} 项目收藏={[]}
        全局搜索={async()=>({客户:[],项目:[],联系人:[]})}><页/></Shell>
    </BusinessProvider></App></MotionTheme>);` } });
  包 = r.outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(宽: number, 开关 = true, 址 = "/overview"): Promise<{ page: Page; errors: string[] }> {
  const ctx = await browser.newContext({ viewport: { width: 宽, height: 800 } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(5000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://ent.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto(`http://ent.test${址}`);
  await page.evaluate((v) => { (window as unknown as { __底栏: boolean }).__底栏 = v; }, 开关);
  await page.addStyleTag({ content: 读全局样式() });
  await page.addScriptTag({ content: 包 });
  await page.getByRole("button", { name: "打开导航菜单" }).or(page.locator(".shell")).first().waitFor();
  return { page, errors };
}

describe("手机底部导航", () => {
  for (const 宽 of [390, 375]) {
    it(`${宽} 宽开关开着：四格、不横向撑出、点格跳对页、当前页亮`, async () => {
      const { page, errors } = await 开(宽);
      try {
        const nav = page.getByRole("navigation", { name: "底部导航" });
        await nav.waitFor();
        expect(await nav.locator(".m-bottom-tab").allInnerTexts()).toEqual(["待办", "客户", "速记", "首页"]);
        expect(await nav.getByRole("button", { name: "速记" }).count()).toBe(1);
        expect(await nav.getByRole("link").allInnerTexts()).toEqual(["待办", "客户", "首页"]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        const 格 = await nav.locator(".m-bottom-tab").evaluateAll((a) => a.map((x) => { const r = x.getBoundingClientRect(); return [r.left, r.right, r.bottom]; }));
        for (const [l, r, b] of 格) { expect(l).toBeGreaterThanOrEqual(0); expect(r).toBeLessThanOrEqual(宽 + 0.5); expect(b).toBeLessThanOrEqual(800); }
        const 去 = async (名: string) => { await page.evaluate(() => { (window as unknown as { __route: string }).__route = ""; }); await nav.getByRole(名 === "速记" ? "button" : "link", { name: 名 }).click(); return page.evaluate(() => (window as unknown as { __route: string }).__route); };
        expect(await 去("待办")).toBe("/follow-ups/plans");
        expect(await 去("客户")).toBe("/customers");
        expect(await 去("速记")).toBe("");
        await page.getByRole("dialog", { name: "速记" }).waitFor();
        expect(await page.locator(".m-note-hint").innerText()).toContain("点「新建沟通」记");
        await page.keyboard.press("Escape");
        await page.getByRole("dialog", { name: "速记" }).waitFor({ state: "hidden" });
        expect(await 去("首页")).toBe("/dashboard");
        expect(errors).toEqual([]);
      } finally { await page.context().close(); }
    }, 30_000);
  }

  it("不挡最后一行：滚到底，最后一行在底栏上沿之上", async () => {
    const { page } = await 开(390);
    try {
      await page.getByRole("navigation", { name: "底部导航" }).waitFor();
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      const 量 = await page.evaluate(() => ({ 行底: document.getElementById("末行")!.getBoundingClientRect().bottom, 栏顶: document.querySelector(".m-bottom-nav")!.getBoundingClientRect().top }));
      expect(量.行底).toBeLessThanOrEqual(量.栏顶);
    } finally { await page.context().close(); }
  }, 30_000);

  it("当前页那格亮：/follow-ups/plans 亮待办，/dashboard 亮首页", async () => {
    for (const [址, 名] of [["/follow-ups/plans", "待办"], ["/dashboard", "首页"], ["/customers", "客户"]] as const) {
      const { page } = await 开(390, true, 址);
      try {
        const nav = page.getByRole("navigation", { name: "底部导航" });
        await nav.waitFor();
        expect(await nav.locator("[aria-current=page]").allInnerTexts()).toEqual([名]);
      } finally { await page.context().close(); }
    }
  }, 40_000);

  it("待办角标：要跟 3 条（逾期 1）显 3，读屏带「要跟 3 条（逾期 1）」；0 条不显", async () => {
    const 带 = async (要跟: { 逾期: number; 今天: number }) => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 800 } });
      const page = await ctx.newPage();
      page.setDefaultTimeout(5000);
      await page.route("http://ent.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
      await page.goto("http://ent.test/overview");
      await page.evaluate((v) => { (window as unknown as { __底栏: boolean; __要跟: unknown }).__底栏 = true; (window as unknown as { __要跟: unknown }).__要跟 = v; }, 要跟);
      await page.addStyleTag({ content: 读全局样式() });
      await page.addScriptTag({ content: 包 });
      await page.getByRole("navigation", { name: "底部导航" }).waitFor();
      return page;
    };
    let 危色 = "";
    const a = await 带({ 逾期: 1, 今天: 2 });
    try {
      const 待办 = a.getByRole("navigation", { name: "底部导航" }).getByRole("link", { name: /待办/ });
      expect(await 待办.locator(".m-bottom-badge").innerText()).toBe("3");
      expect(await a.getByRole("navigation", { name: "底部导航" }).getByRole("link", { name: "待办，要跟 3 条（逾期 1）" }).count()).toBe(1);
      expect(await 待办.locator(".m-bottom-badge").getAttribute("aria-hidden")).toBe("true");
      危色 = await 待办.locator(".m-bottom-badge").evaluate((e) => getComputedStyle(e).backgroundColor);
      expect(await a.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    } finally { await a.context().close(); }
    const 淡 = await 带({ 逾期: 0, 今天: 2 });
    try { expect(await 淡.locator(".m-bottom-badge").evaluate((e) => getComputedStyle(e).backgroundColor)).not.toBe(危色); } finally { await 淡.context().close(); }
    const z = await 带({ 逾期: 0, 今天: 0 });
    try { expect(await z.locator(".m-bottom-badge").count()).toBe(0); } finally { await z.context().close(); }
  }, 40_000);

  it("读屏：底栏图标藏起来（不念 calendar / team / edit / home），每格有中文名；待办页上点速记照样弹卡、不跳页", async () => {
    const { page } = await 开(390, true, "/follow-ups/plans");
    try {
      const nav = page.getByRole("navigation", { name: "底部导航" });
      await nav.waitFor();
      // 图标不再是 role=img 的英文名字
      expect(await nav.locator("[role=img]:not([aria-hidden=true])").count()).toBe(0);
      expect(await nav.locator(".anticon").evaluateAll((a) => a.map((x) => x.getAttribute("aria-hidden")))).toEqual(["true", "true", "true", "true"]);
      // 每一格的读屏名字是中文
      expect(await nav.locator(".m-bottom-tab").evaluateAll((a) => a.map((x) => x.getAttribute("aria-label")))).toEqual(["待办", "客户", "速记", "首页"]);
      await page.evaluate(() => { (window as unknown as { __route: string }).__route = ""; });
      await nav.getByRole("button", { name: "速记" }).click();
      await page.getByRole("dialog", { name: "速记" }).waitFor();
      expect(await page.evaluate(() => (window as unknown as { __route: string }).__route)).toBe("");
    } finally { await page.context().close(); }
  }, 30_000);

  it("速记：点开弹出挑客户卡，卡里有搜索框，Esc 关掉；不跳页", async () => {
    const { page } = await 开(390);
    try {
      const nav = page.getByRole("navigation", { name: "底部导航" });
      await nav.getByRole("button", { name: "速记" }).click();
      const 卡 = page.getByRole("dialog", { name: "速记" });
      await 卡.waitFor();
      expect(await 卡.getByRole("combobox", { name: "挑客户" }).count()).toBe(1);
      expect(await page.evaluate(() => (window as unknown as { __route: string }).__route)).toBe("");
      await page.keyboard.press("Escape");
      await 卡.waitFor({ state: "hidden" });
      expect(await page.evaluate(() => (window as unknown as { __route: string }).__route)).toBe("");
      await nav.getByRole("button", { name: "速记" }).click();
      await 卡.waitFor();
      await expect.poll(() => 卡.evaluate((e) => e.closest(".ant-modal")!.getBoundingClientRect().bottom)).toBeGreaterThanOrEqual(799);
      await 卡.getByRole("combobox", { name: "挑客户" }).click();
      const 项 = page.getByText("最近的王总 · 某某公司");
      await 项.waitFor();
      await 项.click();
      expect(await page.evaluate(() => (window as unknown as { __route: string }).__route)).toBe("/customers/c1");
      await 卡.waitFor({ state: "hidden" });
    } finally { await page.context().close(); }
  }, 30_000);

  it("开关关着：没有底栏", async () => {
    const { page } = await 开(390, false);
    try {
      expect(await page.getByRole("navigation", { name: "底部导航" }).count()).toBe(0);
      expect(await page.locator(".has-bottom-nav").count()).toBe(0);
    } finally { await page.context().close(); }
  }, 30_000);

  it("桌面宽度：开着开关也不出底栏", async () => {
    const { page } = await 开(1280);
    try {
      expect(await page.getByRole("navigation", { name: "底部导航" }).count()).toBe(0);
    } finally { await page.context().close(); }
  }, 30_000);
});

/* T-0912：设置页的页签条、「有没保存的」提示条在手机上吸在顶栏底下，不被它盖住；电脑没有顶栏，提示条照旧吸在顶上 */
it("设置页吸顶让开手机顶栏：390 页签条贴着顶栏、提示条贴着页签条；1440 位置不变", async () => {
  for (const 宽 of [390, 1440]) {
    const { page } = await 开(宽, false, "/settings");
    try {
      await page.addStyleTag({ path: path.resolve("src/app/(app)/settings/settings.css") });
      const r = await page.evaluate(async () => {
        const 装 = document.getElementById("末行")!.parentElement!;
        装.innerHTML = `<div class="set"><nav class="set-nav"><button class="set-nav-i"><b>我的</b></button></nav><div class="set-body"><div class="set-leave">还没保存</div><div style="height:3000px"></div></div></div>`;
        window.scrollTo(0, 900);
        await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
        const 盒 = (q: string) => { const b = document.querySelector(q)?.getBoundingClientRect(); return b ? { 上: b.top, 下: b.bottom } : null; };
        return { 滚: scrollY, 顶栏: 盒(".m-top"), 条: 盒(".set-nav")!, 提示: 盒(".set-leave")! };
      });
      expect(r.滚).toBe(900);
      if (宽 === 390) {
        expect(r.顶栏).toEqual({ 上: 0, 下: 48 });
        expect(r.条.上).toBe(48);
        expect(r.提示.上).toBe(r.条.下);
      } else {
        expect(r.顶栏).toBeNull();
        expect(r.条.上).toBe(16);
        expect(r.提示.上).toBe(0);
      }
    } finally { await page.context().close(); }
  }
}, 30_000);
