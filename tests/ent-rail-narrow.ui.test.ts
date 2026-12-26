/**
 * UI-16 窄窗口左栏自动收成 64px 图标栏（纯 CSS 断点 768–1120，样式在 styles/22-rail-narrow.css）：
 *   768–1120 宽左栏 64、只留图标；1121 起照旧 192；客户详情原有的 56 窄栏在 >1120 不变；
 *   图标居中、当前页高亮、角标在栏内；每项提示写全名（data-rail-tip + 伪元素，不用原生 title、不用 antd Tooltip）；
 *   键盘聚焦也出提示；账号菜单、搜索、AI 停靠在 1024 下可用；不写蓝色聚焦框；新文件不写死色值 / !important。
 * 宽度 / 位置类断言看 CI（mini 与 CI 字体度量不同，这里量的是盒子，不依赖字体）。
 */
import { 读全局样式 } from "./css-read";
import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import fs from "node:fs";

let browser: Browser; let bundle: string;
const plugin: Plugin = { name: "ent-rail-mini", setup(b) {
  b.onResolve({ filter: /^next\/(navigation|link)$/ }, a => ({ path: a.path, namespace: "fixture" }));
  b.onResolve({ filter: /(^|\/)(WhatsNew|UpdateRow|FeedbackButton|AiCost|RailResizer|AwaitAssignTodo|RecordView|ProjectDetail|NoticeBell|MobileNoteSheet)$/ }, a => ({ path: a.path, namespace: "empty-child" }));
  // AI 面板换成同样结构的假面板：<aside class="dock"> 里头一枚真的拖宽把手（和 AiDock 一样用 WidthHandle 面板把手）
  b.onResolve({ filter: /(^|\/)AiDock$/ }, a => ({ path: a.path, namespace: "dock" }));
  b.onLoad({ filter: /.*/, namespace: "dock" }, () => ({ resolveDir: process.cwd(), loader: "tsx", contents: "import WidthHandle, { 面板把手 } from '@/components/WidthHandle';export default function D(){return <aside className='dock' aria-label='AI 面板'><WidthHandle 规格={面板把手} /></aside>}" }));
  b.onLoad({ filter: /.*/, namespace: "empty-child" }, () => ({ contents: "export default function Empty(){return null} export function AiMeterBar(){return null}" }));
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ resolveDir: process.cwd(), contents: a.path === "next/link"
    ? `import React from 'react';export default function Link({href,onClick,prefetch,unstable_dynamicOnHover,children,...p}){return React.createElement('a',{...p,href,onClick:e=>{onClick?.(e);if(!e.defaultPrevented){e.preventDefault();window.__route=href}}},children)}`
    : `export const useRouter=()=>({push:p=>window.__route=p,refresh:()=>{}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);` }));
} };
beforeAll(async () => {
  const r = await build({ stdin: { contents: `import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';import Shell from '@/components/AppShell';import {runJob} from '@/lib/ai-jobs';window.__runJob=runJob;
    const root=createRoot(document.getElementById('root'));window.__route='';window.desktopNav={onGo:()=>()=>{},setCustomerLabel:async()=>true};
    window.__render=(带AI,入口={})=>root.render(<App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}><Shell user={{id:'qa',name:'一个名字特别特别长的同事',email:'qa@example.test',role:'ADMIN',title:''}} workspace={{name:'工作区'}} desktop={false} 反馈去向="none" 企业版项目={true} 企业版={true} pane={null} ai={带AI?{models:[]}:null} 要跟={{逾期:3,今天:120}} {...入口}><div>正文</div></Shell></BusinessProvider></App>);`, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" });
  bundle = r.outputFiles[0].text; browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });


async function 打开(址: string, width: number, 选项: { 带AI?: boolean; 深色?: boolean } = {}): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width, height: 800 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://ent.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto(`http://ent.test${址}`);
  await page.addStyleTag({ content: 读全局样式() });
  await page.emulateMedia({ reducedMotion: "reduce" });
  if (选项.深色) await page.evaluate(() => document.documentElement.setAttribute("data-mode", "dark"));
  await page.addScriptTag({ content: bundle });
  await page.evaluate((a) => (window as unknown as { __render: (a: boolean) => void }).__render(a), !!选项.带AI);
  await page.getByRole("navigation", { name: "主导航" }).waitFor();
  return { page, errors };
}
const 栏宽 = (page: Page) => page.locator("nav.rail").evaluate(el => Math.round(el.getBoundingClientRect().width));
const 提示字 = (page: Page, 选择: string) => page.locator(选择).first().evaluate(el => getComputedStyle(el, "::after").content);

it("768 / 1024 / 1120 左栏 64，1121 / 1280 / 1440 照旧 192（列表页）；正文左缘跟着栏走", async () => {
  for (const [w, 栏] of [[768, 64], [1024, 64], [1120, 64], [1121, 192], [1280, 192], [1440, 192]] as const) {
    const { page, errors } = await 打开("/customers", w);
    try {
      expect(await 栏宽(page), `${w}`).toBe(栏);
      // 1024 下正文可用宽 = 窗口 - 64，比 192 栏多 128
      expect(await page.locator("main.main").evaluate(el => Math.round(el.getBoundingClientRect().left)), `${w} 正文左缘`).toBe(栏);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${w} 不横滚`).toBe(true);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

it("客户详情：1121 起仍是原有的 56 窄栏，1120 及以下并进 64", async () => {
  for (const [w, 栏] of [[1024, 64], [1120, 64], [1121, 56], [1280, 56]] as const) {
    const { page } = await 打开("/customers/c1", w);
    try { expect(await 栏宽(page), `${w}`).toBe(栏); } finally { await page.close(); }
  }
});

it("用户拖过的左栏宽度（写在 :root）在 ≤1120 不顶替 64，>1120 仍生效", async () => {
  for (const [w, 栏] of [[1024, 64], [1280, 300]] as const) {
    const { page } = await 打开("/customers", w);
    try {
      await page.evaluate(() => document.documentElement.style.setProperty("--rail-w", "300px"));
      expect(await 栏宽(page), `${w}`).toBe(栏);
    } finally { await page.close(); }
  }
});

it("1024：只剩图标、居中、当前页高亮、红数在栏内、没有原生 title、没有 antd Tooltip", async () => {
  const { page, errors } = await 打开("/customers", 1024);
  try {
    const 项 = page.locator("nav.rail a.rail-item");
    expect(await 项.locator("b").evaluateAll(bs => bs.filter(b => (b as HTMLElement).offsetParent !== null).length)).toBe(0);
    expect(await page.locator(".rail-search > span:not(.anticon)").isVisible()).toBe(false);
    expect(await page.locator(".rail-user b").isVisible()).toBe(false);
    // 图标看着居中：左栏只留左边 10、右边 0，正文卡自己再离栏 10（四道缝，19-shell-1207），
    // 所以中线是「窗口左缘到卡左缘」的中点 (64 + 10) / 2 = 37，不是栏盒子的 32
    const 偏 = await 项.evaluateAll(as => as.map(a => { const i = a.querySelector(".anticon")!.getBoundingClientRect(); return Math.abs(i.left + i.width / 2 - 37); }));
    expect(Math.max(...偏)).toBeLessThanOrEqual(1);
    // 当前页（客户）高亮
    expect(await page.locator("nav.rail a.rail-item.on").getAttribute("aria-label")).toMatch(/^客户/);
    expect(await page.locator("nav.rail a.rail-item.on .rail-on-bg").count()).toBe(1);
    // 红数还看得到，且不伸出栏外
    const 数 = page.locator(".rail-count");
    expect(await 数.isVisible()).toBe(true);
    expect(await 数.evaluate(el => el.getBoundingClientRect().right <= 64)).toBe(true);
    expect(await page.locator("nav.rail [title]").count()).toBe(0);
    await page.locator("nav.rail a.rail-item[aria-label='复盘']").hover();
    await page.waitForTimeout(300);
    expect(await page.locator(".ant-tooltip:not(.ant-tooltip-hidden)").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("1024：悬停、键盘聚焦都出写全名的浅磨砂提示（伪元素，fixed，在栏右侧）；1280 不出", async () => {
  const { page } = await 打开("/customers", 1024);
  try {
    await page.locator("nav.rail a.rail-item[aria-label='复盘']").hover();
    const 样 = await page.locator("nav.rail a.rail-item[aria-label='复盘']").evaluate(el => {
      const s = getComputedStyle(el, "::after");
      return { 字: s.content, 位: s.position, 左: s.left, 糊: s.backdropFilter, 影: s.boxShadow, 点: s.pointerEvents };
    });
    expect(样.字).toBe('"复盘"');
    expect(样.位).toBe("fixed");
    expect(样.左).toBe("72px");
    expect(样.糊).toContain("blur");
    expect(样.影).not.toBe("none");
    expect(样.点).toBe("none");
    // 键盘：从头 Tab，第一站是搜索
    await page.mouse.move(900, 500);
    await page.keyboard.press("Tab");
    expect(await 提示字(page, "nav.rail .rail-search")).toBe('"搜索"');
    // 账号行、设置也有提示
    expect(await 提示字(page, "nav.rail .rail-user")).toBe("none");
    await page.locator("nav.rail .rail-user").hover();
    expect(await 提示字(page, "nav.rail .rail-user")).toContain("一个名字特别特别长的同事");
    await page.locator("nav.rail a.rail-settings").hover();
    expect(await 提示字(page, "nav.rail a.rail-settings")).toBe('"设置"');
  } finally { await page.close(); }
  const 宽 = await 打开("/customers", 1280);
  try {
    await 宽.page.locator("nav.rail a.rail-item[aria-label='复盘']").hover();
    expect(await 提示字(宽.page, "nav.rail a.rail-item[aria-label='复盘']")).toBe("none");
  } finally { await 宽.page.close(); }
});

it("1024：账号菜单点得开；开着右侧 AI 停靠也不横滚、栏仍是 64；深色下提示读令牌色", async () => {
  const { page, errors } = await 打开("/customers", 1024, { 带AI: true });
  try {
    await page.getByRole("button", { name: /账号菜单/ }).click();
    await page.getByRole("menuitem", { name: /退出登录/ }).waitFor();
    await page.keyboard.press("Escape");
    expect(await 栏宽(page)).toBe(64);
    expect(await page.locator("aside.dock").count()).toBe(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
  const 深 = await 打开("/customers", 1024, { 深色: true });
  try {
    await 深.page.locator("nav.rail a.rail-item[aria-label='复盘']").hover();
    const 底 = await 深.page.locator("nav.rail a.rail-item[aria-label='复盘']").evaluate(el => getComputedStyle(el, "::after").backgroundColor);
    const 令牌 = await 深.page.evaluate(() => { const d = document.createElement("i"); d.style.background = "var(--sc-glass)"; document.body.append(d); return getComputedStyle(d).backgroundColor; });
    expect(底).toBe(令牌);
  } finally { await 深.page.close(); }
});

it("390 手机：不渲染左栏，不受影响", async () => {
  const p = await browser.newPage({ viewport: { width: 390, height: 800 } }); p.setDefaultTimeout(5000);
  await p.route("http://ent.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await p.goto("http://ent.test/customers");
  await p.addStyleTag({ content: 读全局样式() });
  await p.addScriptTag({ content: bundle });
  await p.evaluate(() => (window as unknown as { __render: (a: boolean) => void }).__render(false));
  try {
    await p.getByRole("button", { name: "打开导航菜单" }).waitFor();
    expect(await p.locator("nav.rail").count()).toBe(0);
  } finally { await p.close(); }
});

it("样式文件自查：断点只在 768–1120、不写死色值 / !important / title / 聚焦框、没有脚本量宽", () => {
  const css = fs.readFileSync(path.resolve("src/app/styles/22-rail-narrow.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  expect([...css.matchAll(/@media[^{]*/g)].map(m => m[0].trim())).toEqual(["@media (min-width: 768px) and (max-width: 1120px)"]);
  expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|!important|title|outline/);
  const tsx = fs.readFileSync(path.resolve("src/components/AppShell.tsx"), "utf8");
  expect(tsx).not.toMatch(/useNarrow\(1120|max-width: 1120|innerWidth\s*[<>]=?\s*1120/);
});

// 审查丙必改 1：入口全开的账号在矮屏上，「设置」和账号菜单不能掉出屏幕；中间几组自己滚
const 全开 = { 有开票入口: true, 有发货待办: true, 有教练台入口: true, 有能力矩阵入口: true, 有话术库入口: true, 通知未读: 3 };
const 角色 = [{ 名: "全开", 入口: 全开 }, { 名: "销售", 入口: { 通知未读: 3 } }];
for (const { 名, 入口 } of 角色) for (const [w, h] of [[1366, 600], [1440, 900], [1024, 600]] as const) {
  it(`左栏 ${名} ${w}×${h}：设置和账号在屏内，不出横滚，Tab 到的项看得见`, async () => {
    const { page, errors } = await 打开("/customers", w);
    try {
      await page.setViewportSize({ width: w, height: h });
      await page.evaluate((o) => (window as unknown as { __render: (a: boolean, o: object) => void }).__render(false, o), 入口);
      // 发了新版时栏底多出的那张小卡，按 100px 占位
      if (名 === "全开") await page.locator(".upd-slot").evaluate((el) => { (el as HTMLElement).style.height = "100px"; });
      for (const 底 of [".rail-settings", ".rail-user"]) {
        const b = (await page.locator(底).boundingBox())!;
        expect(b.y + b.height, 底).toBeLessThanOrEqual(h);
      }
      const 中 = await page.locator(".rail-mid").evaluate((el) => ({ 滚: el.scrollHeight > el.clientHeight, 横: el.scrollWidth - el.clientWidth }));
      expect(中.横).toBeLessThanOrEqual(0);
      if (h === 900) expect(中.滚).toBe(false);
      // 滚不滚，中间的项和底部的项都一样宽、左右对齐（滚动条不占宽）
      const [上, 下] = await Promise.all([page.locator(".rail-mid .rail-item").first().boundingBox(), page.locator(".rail-settings").boundingBox()]);
      expect([上!.x, 上!.width]).toEqual([下!.x, 下!.width]);
      expect(await page.locator("nav.rail").evaluate((nav) => nav.scrollWidth - nav.clientWidth), "不伸出左栏").toBeLessThanOrEqual(0);
      // 图标栏：中间这段滚起来了，图标也还在同一条中线上
      if (w === 1024) expect(Math.max(...await page.locator("nav.rail a.rail-item").evaluateAll(as => as.map(a => { const i = a.querySelector(".anticon")!.getBoundingClientRect(); return Math.abs(i.left + i.width / 2 - 37); })))).toBeLessThanOrEqual(1);
      // Tab 走完中间几组，每一项聚焦时都整个露在可滚区里，上下还留得出聚焦框
      const 项 = page.locator(".rail-mid :is(a, button).rail-item");
      await 项.first().focus();
      for (let i = 0; i < await 项.count(); i++) {
        expect(await page.evaluate(() => { const a = document.activeElement!.getBoundingClientRect(), m = document.querySelector(".rail-mid")!.getBoundingClientRect(); return a.top - 2 >= m.top && a.bottom + 2 <= m.bottom && a.left >= m.left && a.right <= m.right; }), `第 ${i} 项`).toBe(true);
        await page.keyboard.press("Tab");
      }
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
}

it("左栏矮屏：进页时当前项在滚动区靠后，自己滚到看得见；只滚中间那一段，整页不动", async () => {
  const 末项 = async (址: string) => {
    const page = await browser.newPage({ viewport: { width: 1366, height: 600 } }); page.setDefaultTimeout(5000);
    const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
    await page.route("http://ent.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
    await page.goto(`http://ent.test${址}`);
    await page.addStyleTag({ content: 读全局样式() });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.addScriptTag({ content: bundle });
    await page.evaluate((o) => (window as unknown as { __render: (a: boolean, o: object) => void }).__render(false, o), 全开);
    await page.locator(".rail-mid a.rail-item").last().waitFor();
    return { page, errors };
  };
  const 先 = await 末项("/customers");
  const 去 = (await 先.page.locator(".rail-mid a.rail-item").last().getAttribute("href"))!;
  await 先.page.close();
  const { page, errors } = await 末项(去);
  try {
    expect(await page.locator(".rail-mid .rail-item.on").getAttribute("href")).toBe(去);
    await expect.poll(() => page.evaluate(() => { const a = document.querySelector(".rail-mid .rail-item.on")!.getBoundingClientRect(), m = document.querySelector(".rail-mid")!.getBoundingClientRect(); return a.top >= m.top && a.bottom <= m.bottom; })).toBe(true);
    expect(await page.evaluate(() => [document.querySelector(".rail-mid")!.scrollTop > 0, window.scrollY])).toEqual([true, 0]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
