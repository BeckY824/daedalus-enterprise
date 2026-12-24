/**
 * 1214A-ui24：首页 KPI 说明浮层、左栏搜索 ⌘K 徽标、⌘K 弹窗细滚动条 / Esc 只关最顶层 / 回车排队的真按键行为、通知抽屉标题。
 * 真组件 + 全局样式，数据全是编的；时间只用相对（不写日历日期）。1440 / 1280 / 1024 / 390 各量一次。
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import { readFileSync } from "node:fs";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, 包: string;
const 服务端动作 = (src: string) => /^\s*(\/\*[\s\S]*?\*\/\s*|\/\/.*\n\s*)*["']use server["']/.test(src);
const 插件: Plugin = { name: "ui24", setup(b) {
  b.onResolve({ filter: /^next\/(navigation|link)$/ }, (a) => ({ path: a.path, namespace: "fixture" }));
  b.onResolve({ filter: /(^|\/)(WhatsNew|UpdateRow|FeedbackButton|AiCost|RailResizer|AwaitAssignTodo|RecordView|ProjectDetail|AiDock|MobileNoteSheet)$/ }, (a) => ({ path: a.path, namespace: "empty-child" }));
  b.onLoad({ filter: /.*/, namespace: "empty-child" }, () => ({ contents: "export default function Empty(){return null} export function AiMeterBar(){return null}" }));
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ resolveDir: process.cwd(), contents: a.path === "next/link"
    ? "import React from 'react';export default function Link({href,onClick,prefetch,unstable_dynamicOnHover,children,...p}){return React.createElement('a',{...p,href,onClick:e=>{onClick?.(e);e.preventDefault();window.__route=href}},children)}"
    : "export const useRouter=()=>({push:p=>{window.__route=p},refresh:()=>{},replace(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);" }));
  b.onLoad({ filter: /\/src\/.*\.tsx?$/ }, (a) => {
    const src = readFileSync(a.path, "utf8");
    if (!服务端动作(src)) return undefined;
    const 名们 = new Set([...src.matchAll(/^export\s+(?:async\s+)?(?:function|const)\s+([\p{L}\p{N}_$]+)/gmu)].map((m) => m[1]));
    return { loader: "js", contents: [...名们].map((n) => `export const ${n}=async(...a)=>window.__act?window.__act(${JSON.stringify(n)},...a):{ok:true};`).join("\n") };
  });
} };

beforeAll(async () => {
  包 = (await build({ bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, loader: { ".css": "empty" }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [插件], logLevel: "silent", stdin: { loader: "tsx", resolveDir: process.cwd(), contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {themeConfig} from '@/lib/theme';import MotionTheme from '@/components/MotionTheme';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import Shell from '@/components/AppShell';import HomeCards from '@/app/(app)/dashboard/HomeCards';import {登记换一位} from '@/lib/roster';
    import {首页摆的卡} from '@/lib/project/home-cards';import LoginForm from '@/app/login/LoginForm';
    window.__route='';window.desktopNav={onGo:()=>()=>{},setCustomerLabel:async()=>true};
    window.__render=(m)=>{
      if(m==='login'){ createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN} theme={themeConfig}><App><LoginForm 可找回密码={false} 用邮箱={false} 居中={true} 产品名='测试产品'/></App></ConfigProvider>); return; }
      if(m==='shell'){ if(window.__占) 登记换一位(()=>{});
        createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN} theme={themeConfig}><MotionTheme><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}>
          <Shell user={{id:'qa',name:'测试同事',email:'qa@example.test',role:'ADMIN',title:''}} workspace={{name:'工作区'}} desktop={false} 反馈去向="none" 企业版项目={true} 企业版={true} pane={null} ai={null} 通知未读={120} 要跟={{逾期:120,今天:30}}
            全局搜索={(q)=>window.__搜(q)}><div>正文</div></Shell></BusinessProvider></App></MotionTheme></ConfigProvider>);
      } else {
        const 数=Object.fromEntries(首页摆的卡.map((k,i)=>[k,i*7]));
        createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN} theme={themeConfig}><MotionTheme><App>
          <main className='app-content'><div className='cli-ck'><div className='cli-ck-g'><div className='cli-col'/><HomeCards 数={数}/></div></div></main></App></MotionTheme></ConfigProvider>);
      }};` } })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 通知们 = (n: number) => Array.from({ length: n }, (_, i) => ({ id: "n" + i, kind: "分配", title: "一条标题比较长的通知用来看会不会被右边的时间挤掉" + i, body: "正文", read: i > 0, createdAt: new Date(i * 3600e3).toISOString() }));
async function 开(w: number, 模式: "shell" | "cards" | "login", init: string = ""): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width: w, height: 860 } });
  page.setDefaultTimeout(6000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://ui24.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><body style='margin:0'><div id='root'></div>" }));
  await page.goto("http://ui24.test/dashboard");
  await page.addStyleTag({ content: 读全局样式() });
  if (模式 === "login") await page.addStyleTag({ content: readFileSync(path.resolve("src/app/login/login.css"), "utf8") }); // page.tsx 引的样式，夹具里补上
  if (模式 === "cards") await page.addStyleTag({ content: w >= 768 ? ".app-content{display:block;margin-left:220px;padding:22px 26px}" : ".app-content{display:block;padding:12px}" });
  await page.evaluate(`window.__搜=async()=>({客户:[],项目:[],联系人:[]});window.__act=(n)=>n==='读我的通知'?{行们:${JSON.stringify(通知们(3))},未读:120}:n==='读通知动静'?{未读:120,最新:''}:{ok:true};${init}`);
  await page.addScriptTag({ content: 包 });
  await page.evaluate((m) => (window as unknown as { __render: (x: string) => void }).__render(m), 模式);
  await page.waitForTimeout(600); if (errors.length) console.log('PAGEERR', errors.join(' | ').slice(0, 600));
  return { page, errors };
}

for (const w of [1440, 1280, 1024, 390]) {
  it(`T-0272 首页 KPI 说明浮层：折行、在视口内（${w} 宽）`, async () => {
    const { page, errors } = await 开(w, "cards");
    try {
      const 钮们 = page.locator(".home-kpi-info .sc-info");
      const n = await 钮们.count();
      expect(n).toBeGreaterThan(0);
      for (let i = 0; i < n; i++) {
        await 钮们.nth(i).click();
        const 盒 = page.locator(".ant-tooltip:not(.ant-tooltip-hidden) .ant-tooltip-container").last();
        await 盒.waitFor();
        const 钮右 = await 钮们.nth(i).evaluate((el) => el.getBoundingClientRect().right);
        const m = await 盒.evaluate((el, 钮右) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return { l: r.left, r: r.right, 钮右, vw: innerWidth, ws: cs.whiteSpace, h: r.height, 溢: el.scrollWidth > el.clientWidth + 1 }; }, 钮右);
        expect(m.l).toBeGreaterThanOrEqual(0);
        expect(m.r).toBeLessThanOrEqual(w >= 1024 ? m.vw - 8 : m.vw); // 电脑宽不贴视口边，手机宽不出视口
        expect(m.溢).toBe(false);
        if (w >= 1024) expect(Math.abs(m.r - m.钮右)).toBeLessThanOrEqual(24); // 右缘跟着 ⓘ（箭头偏移内）
        console.log("PROBE", i, JSON.stringify(m), await page.evaluate(() => [...document.querySelectorAll(".ant-tooltip")].map((x: any) => x.className.replace(/css-\S+/g, "") + "|" + Math.round(x.getBoundingClientRect().height) + "|" + x.textContent.slice(0, 12)).join(" ;; ")));
        if (i === 2) expect(m.h).toBeGreaterThan(40); // 长口径折成多行
        await page.keyboard.press("Escape");
      }
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
}

const 壳宽们 = [1440, 1200, 1100, 800];
for (const w of 壳宽们) {
  it(`T-0274 / T-0292 左栏：记录页（⌘K 是「换一位」）搜索不写 ⌘K；搜索与铃铛有间距、红点不压搜索框；99+ 角标不溢出（${w} 宽）`, async () => {
    const { page, errors } = await 开(w, "shell", "window.__占=1;");
    try {
      await page.locator(".rail-search").waitFor();
      const m = await page.evaluate(() => {
        const 搜 = document.querySelector(".rail-search")!.getBoundingClientRect();
        const 铃 = document.querySelector(".rail-top .notice-bell")!.getBoundingClientRect();
        const 点 = document.querySelector(".rail-top .ant-badge-dot")?.getBoundingClientRect();
        const kbd = document.querySelector(".rail-search kbd");
        const 轨 = document.querySelector(".rail-top")!.getBoundingClientRect();
        return { kbd: !!kbd && getComputedStyle(kbd).display !== "none" && kbd.getBoundingClientRect().width > 0, 隔: Math.max(铃.left - 搜.right, 铃.top - 搜.bottom), // 宽栏左右排、窄栏（≤1120 图标栏）上下排
          点压搜索: 点 ? 点.left < 搜.right && 点.right > 搜.left && 点.top < 搜.bottom && 点.bottom > 搜.top : null, 铃右: 铃.right, 轨右: 轨.right };
      });
      expect(m.kbd).toBe(false);
      expect(m.隔).toBeGreaterThanOrEqual(6);
      expect(m.点压搜索).not.toBe(true);
      expect(m.铃右).toBeLessThanOrEqual(m.轨右 + 1);
      const 数 = await page.evaluate(() => [...document.querySelectorAll(".rail-count")].map((el) => { const r = el.getBoundingClientRect(), p = el.closest("a,button,li")!.getBoundingClientRect(); return { t: (el.textContent || "").trim(), 出: r.right > p.right + 0.5 || r.left < p.left, 高: r.height }; }));
      expect(数.some((x) => x.t === "99+")).toBe(true);
      for (const x of 数) { expect(x.出).toBe(false); expect(x.高).toBeLessThanOrEqual(20); }
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
}

for (const w of [1440, 1280, 1024, 390]) {
  it(`T-0274 ⌘K 弹窗细滚动条；Esc 只关最顶层（通知抽屉上开 ⌘K，Esc 先关 ⌘K 再关抽屉）；抽屉标题和时间都完整（${w} 宽）`, async () => {
    const { page, errors } = await 开(w, "shell");
    try {
      await page.locator(".rail-search, .mobile-bar, [aria-label='搜索']").first().waitFor();
      // 通知抽屉：标题「通知 · 未读 N」不被右上「全部已读」截断，每条的时间整段露出
      await page.getByRole("button", { name: /^通知/ }).first().click();
      const 抽屉 = page.locator(".notice-drawer .ant-drawer-title");
      await 抽屉.waitFor();
      await page.locator(".notice-item").first().waitFor();
      await page.waitForFunction(() => { const d = document.querySelector(".notice-drawer .ant-drawer-section, .notice-drawer .ant-drawer-content")!.getBoundingClientRect(); return d.right <= innerWidth + 1 && d.left >= -1; }); // 等滑入落位
      const 抽 = await 抽屉.evaluate((el) => ({ 截: el.scrollWidth > el.clientWidth + 1, 字: el.textContent }));
      expect(抽.截).toBe(false);
      const 时 = await page.locator(".notice-meta").first().evaluate((el) => ({ 截: el.scrollWidth > el.clientWidth + 1, 折: el.getBoundingClientRect().height > 24, 右: el.getBoundingClientRect().right <= innerWidth }));
      expect(时).toEqual({ 截: false, 折: false, 右: true });
      // 抽屉上再开 ⌘K
      await page.evaluate(() => window.dispatchEvent(new Event("cmdbar:open")));
      const 弹 = page.getByRole("dialog").filter({ has: page.locator(".cmdk") });
      await 弹.waitFor();
      expect(await page.locator(".cmdk-list").evaluate((el) => getComputedStyle(el).scrollbarWidth)).toBe("thin");
      await page.keyboard.press("Escape");
      await 弹.waitFor({ state: "hidden" });
      expect(await page.locator(".notice-drawer .ant-drawer-title").isVisible()).toBe(true); // 抽屉还在
      await page.keyboard.press("Escape");
      await page.locator(".notice-drawer .ant-drawer-content").waitFor({ state: "hidden" });
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
}

// T-1092 ⑤：首页的问答框不再藏掉搜索入口上的 ⌘K——框外按 = 回问答框，框里再按 = 打开搜索
for (const w of [1366, 1200]) {
  it(`T-1092 首页搜索入口写 ⌘K；框外按一次回问答框，框里再按一次打开搜索（${w} 宽）`, async () => {
    const { page, errors } = await 开(w, "shell");
    try {
      await page.locator(".rail-search").waitFor();
      expect(await page.locator(".rail-search kbd").isVisible()).toBe(true);
      await page.evaluate(() => { document.body.insertAdjacentHTML("beforeend", "<div class='cli-input'><textarea aria-label='问答框'></textarea></div>"); });
      await page.keyboard.press("Meta+k");
      expect(await page.evaluate(() => document.activeElement?.getAttribute("aria-label"))).toBe("问答框");
      expect(await page.locator(".cmdk").count()).toBe(0);
      await page.keyboard.press("Meta+k");
      await page.locator(".cmdk").waitFor();
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
}

// T-1092 ③：指标卡不描边、冰雾底、等宽数字；悬停才抬起来
for (const w of [1366, 390]) {
  it(`T-1092 指标卡：无描边无影、冰雾底、等宽数字（${w} 宽）`, async () => {
    const { page, errors } = await 开(w, "cards");
    try {
      const 样 = () => page.locator(".home-kpi-card").first().evaluate((el) => {
        const c = getComputedStyle(el), 探 = document.body.appendChild(document.createElement("i"));
        探.style.background = "var(--sc-mist)";
        const 雾 = getComputedStyle(探).backgroundColor; 探.remove();
        return { 边: ["top", "right", "bottom", "left"].map((x) => parseFloat(c.getPropertyValue(`border-${x}-width`))), 影: c.boxShadow, 雾底: c.backgroundColor === 雾, 字: getComputedStyle(el.querySelector(".home-card-v")!).fontVariantNumeric };
      });
      expect(await 样()).toEqual({ 边: [0, 0, 0, 0], 影: "none", 雾底: true, 字: "tabular-nums" });
      if (w > 767) {
        await page.locator(".home-kpi-card").first().hover();
        await page.waitForTimeout(400);
        const 悬 = await 样();
        expect(悬.影).not.toBe("none");
        expect(悬.雾底).toBe(false);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
}

it("T-0279 ⌘K 回车排队（真按键）：搜着时回车不跳，结果到了跳第一条；改字 / 关掉就不跳", async () => {
  const 条 = (i: number) => ({ id: "c" + i, name: "编造客户" + i, 附注: "负责人甲", 去: "/customers/c" + i });
  for (const 场景 of ["到了就跳", "改字不跳", "关掉不跳"] as const) {
    const { page, errors } = await 开(1280, "shell", `window.__等=[];window.__搜=(q)=>new Promise(r=>window.__等.push(()=>r({客户:[${JSON.stringify(条(1))},${JSON.stringify(条(2))}],项目:[],联系人:[]})));`);
    try {
      await page.locator(".rail-search").waitFor();
      await page.evaluate(() => window.dispatchEvent(new Event("cmdbar:open")));
      const 框 = page.getByRole("dialog").locator(".cmdk input");
      await 框.fill("编造");
      await page.getByText("正在搜", { exact: false }).first().waitFor();
      await page.waitForFunction(() => (window as unknown as { __等: unknown[] }).__等.length > 0);
      await 框.press("Enter");
      expect(await page.evaluate(() => (window as unknown as { __route: string }).__route)).toBe(""); // 搜着时不抢着跳
      if (场景 === "改字不跳") await 框.press("X");
      if (场景 === "关掉不跳") await 框.press("Escape");
      await page.evaluate(() => (window as unknown as { __等: (() => void)[] }).__等.forEach((f) => f()));
      if (场景 === "到了就跳") await page.waitForFunction(() => (window as unknown as { __route: string }).__route === "/customers/c1");
      else { await page.waitForTimeout(400); expect(await page.evaluate(() => (window as unknown as { __route: string }).__route)).toBe(""); }
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

for (const w of [1440, 1280, 1024, 390]) {
  it(`T-0276 登录页：账号框、密码框都是 10px 圆角（${w} 宽）；404 的「已登录不显示去登录」由 ent-ui12-subpages 钉着`, async () => {
    const { page, errors } = await 开(w, "login");
    try {
      await page.locator("#auth-account").waitFor();
      const 角 = await page.evaluate(() => [document.querySelector("#auth-account"), document.querySelector("#auth-pw")!.closest(".ant-input-affix-wrapper") ?? document.querySelector("#auth-pw")].map((el) => parseFloat(getComputedStyle(el!).borderTopLeftRadius)));
      expect(角).toEqual([10, 10]);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
}
