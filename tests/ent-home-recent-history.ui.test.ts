/**
 * T-0907 首页两条：
 *   1. 欢迎态一行「最近看过」：最多 5 位、点了进客户页；数据是 ⌘K 空态那一份（浏览器只记 id，名字服务端按权限现查），
 *      看不到了的不出现；没有就整行不摆；取回来前后输入框不挪；开始对话后收起
 *   2. 手机（390）欢迎态左上一颗「显示对话列表」，开已有的左抽屉，点一条接着聊、能关；电脑宽不出现
 * 真 HomeChat + 真 ConversationList，服务端动作换桩（假数据）
 */
import { 读全局样式, 读样式文件 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { readFileSync } from "node:fs";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "home-recent", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/projects\/new\/AttachEntry$/, "export default function A(){return null}");
  // 路由：push / replace 改地址并通知重画，?c= 变了页面就换对话（和真页面一样由外面把 会话 递进来）
  stub(/^next\/navigation$/, "import {useSyncExternalStore} from 'react';const 听=new Set();const 去=(u)=>{history.pushState(null,'',u);听.forEach(f=>f())};const r={refresh(){},push:去,replace:去,prefetch(){}};export const useRouter=()=>r;export const usePathname=()=>'/dashboard';const 订=(f)=>{听.add(f);return()=>听.delete(f)};export const useSearchParams=()=>new URLSearchParams(useSyncExternalStore(订,()=>location.search));");
  stub(/^next\/link$/, "export default function L({href,prefetch,...p}){return <a href={href} {...p}/>}");
  stub(/^next\/dynamic$/, "export default ()=>()=>null;");
  stub(/(^|\/)ProposalCard$/, "import {createContext} from 'react';export default function C(){return null};export const 新线索来源=createContext(null),新线索要下一步=createContext(false),新线索企业=createContext(null);");
  stub(/(^|\/)ProposalBatch$/, "export default function B(){return null}");
  stub(/(^|\/)(ResearchRun|ResearchPerson)$/, "export default function View(){return null};export function ResearchPick(){return null}");
  stub(/(^|\/)AiCost$/, "export default function Cost(){return null};export const useAiOutOfCredits=()=>false;export function AiRemaining(){return null};export function AiMeterBar(){return null}");
  stub(/(^|\/)(AwaitAssignTodo|CoachTopicTodo|ReplyDueTodo|AssignEtaLine)$/, "export default function E(){return null}");
  b.onLoad({ filter: /[\\/]src[\\/].*\.tsx?$/ }, (a) => {
    const src = readFileSync(a.path, "utf8");
    if (!/^\s*(\/\/[^\n]*\n|\/\*[\s\S]*?\*\/\s*)*["']use server["']/.test(src)) return undefined;
    const 名们 = [...src.matchAll(/export\s+(?:async\s+)?(?:function|const)\s+([\p{L}\p{N}_$]+)/gu)].map((m) => m[1]);
    return { contents: 名们.map((n) => `export async function ${n}(){return null}`).join("\n"), loader: "js" };
  });
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {createPortal} from 'react-dom';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import HomeChat from '@/app/(app)/dashboard/HomeChat';
    import ConversationList from '@/app/(app)/dashboard/ConversationList';
    import {记最近客户} from '@/lib/recent-customers';
    import {切换视图Provider} from '@/components/ViewAsContext';
    import {useSearchParams} from 'next/navigation';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    const 看得到 = Object.fromEntries(['甲','乙','丙','丁','戊','己','庚'].map((x, i) => ['k' + (i + 1), '示例客户' + x + (i === 1 ? '（超长名字贸易进出口有限公司）' : '')]));
    ['天','地','玄','黄'].forEach((x, i) => { 看得到['s' + (i + 1)] = '编造六字户' + x; });
    window.__记 = (ids) => [...ids].reverse().forEach((id) => 记最近客户(localStorage, 'u1', id));
    window.__问 = [];
    const 取 = (ids) => { window.__问.push(ids); return new Promise((r) => { window.__回 = () => r(ids.filter((id) => 看得到[id]).map((id) => ({ id, name: 看得到[id], 附注: null, 去: '/customers/' + id })).slice(0, 5)); if (!window.__慢) window.__回(); }); };
    const 刚 = new Date().toISOString();
    const 行们 = [{ id: 'c1', title: '今天该跟谁', lastAskedAt: 刚, 条数: 2 }, { id: 'c2', title: '哪些项目快回公海', lastAskedAt: 刚, 条数: 2 }];
    function 页({ 栏位, 在看, 待办行 }) {
      const c = useSearchParams().get('c');
      const 会话 = c ? { id: c, title: 行们.find((x) => x.id === c).title, messages: [{ id: c + 'q', role: 'user', text: '问：' + c, model: null, ms: null, steps: null, refs: null, createdAt: 刚 }, { id: c + 'a', role: 'assistant', text: '接上了：' + c, model: null, ms: 10, steps: null, refs: null, createdAt: 刚 }] } : null;
      return <切换视图Provider value={在看}>
        <HomeChat 会话={会话} userName="测试" suggestions={[{label:'今天该跟谁',question:'今天该跟谁',kind:'ask'},{label:'帮我记一条',question:'帮我记一条：',kind:'fill'}]} context="" models={[]} 空库={false} 企业版
          指标卡={{ "month-new": 1, key: 2, "no-follow": 3, "due-soon": 4 }} 渠道名们={['展会']} 最近客户={取} 用户id="u1"
          待复核={待办行 ? <>{Array.from({ length: 待办行 }, (_, i) => <div key={i} className="fx-todo" style={{ height: 44, flex: 'none' }}>待办 {i + 1}</div>)}</> : null} />
        {createPortal(<ConversationList rows={行们} />, 栏位)}
      </切换视图Provider>;
    }
    window.__画 = (el, 栏位, 在看, 待办行) => createRoot(el).render(<ConfigProvider locale={zhCN}><App component={false}><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}><页 栏位={栏位} 在看={在看} 待办行={待办行} /></BusinessProvider></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, loader: { ".css": "empty" }, plugins: [plugin], logLevel: "silent" });
  bundle = "window.process = { env: {} };\n" + r.outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

type 开参 = { 宽: number; ids?: string[]; 慢?: boolean; 在看?: boolean; 深?: boolean; 待办行?: number };
type 窗 = { __记: (ids: string[]) => void; __慢: boolean; __问: string[][]; __回: () => void; __画: (el: Element, 栏: Element, 在看: boolean, 待办行: number) => void };
async function 开(o: 开参): Promise<{ page: Page; errors: string[]; close: () => Promise<void> }> {
  const 手机 = o.宽 < 768;
  const ctx = await browser.newContext({ viewport: { width: o.宽, height: 手机 ? 844 : 900 }, reducedMotion: "reduce", hasTouch: 手机, colorScheme: o.深 ? "dark" : "light" });
  const page = await ctx.newPage();
  await page.clock.setFixedTime(1_800_000_000_000); // 固定时钟，不读真实今天
  page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  const 正文 = "<div class='page-fade' id='root'></div>";
  const 壳 = 手机
    ? `<div class='ant-layout' style='display:flex;flex-direction:column;min-height:100vh;background:var(--page-bg)'><header class='m-top' style='display:flex;align-items:center;padding:0 12px;position:sticky;top:0;z-index:10;height:48px;flex:none;box-sizing:border-box;background:var(--panel)'><button id='menu' aria-label='菜单' style='width:44px;height:44px'></button></header><main class='app-content' style='padding:22px 26px'>${正文}</main><div id='pane' style='display:contents'></div></div>`
    : `<div class='shell'><nav style='width:220px;flex:none'></nav><div id='pane' style='display:contents'></div><main class='main app-content' style='padding:22px 26px'>${正文}</main></div>`;
  await page.route("http://t0907.test/**", (r) => r.fulfill({ contentType: "text/html", body: `<!doctype html><html${o.深 ? " data-mode='dark'" : ""}><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><body style='margin:0'>${壳}</body></html>` }));
  await page.goto("http://t0907.test/dashboard");
  await page.addStyleTag({ content: 读全局样式() });
  if (o.深) await page.addStyleTag({ content: 读样式文件("dark.css") });
  await page.addScriptTag({ content: bundle });
  await page.evaluate(([ids, 慢, 在看, 待办行]) => {
    const w = window as unknown as 窗;
    w.__记(ids); w.__慢 = 慢;
    w.__画(document.getElementById("root")!, document.getElementById("pane")!, 在看, 待办行);
  }, [o.ids ?? [], !!o.慢, !!o.在看, o.待办行 ?? 0] as const);
  await page.locator("textarea").first().waitFor().catch((e) => { throw new Error(errors.join("\n") || String(e)); });
  // 刚挂上那一两帧整页（连右边卡）一起落位 8px，和「最近看过」无关（没有这一行时也一样）：落定了再量
  await page.waitForTimeout(200);
  return { page, errors, close: () => ctx.close() };
}
const 顶 = (page: Page, sel: string) => page.locator(sel).first().evaluate((e) => e.getBoundingClientRect().top);
const 不横滚 = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
const 入口 = (page: Page) => page.locator(".cli-empty > button[aria-label='显示对话列表']");
const 截 = async (page: Page, 名: string) => { if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/T-0907-${名}.png` }); };

for (const 宽 of [1440, 390]) {
  it(`最近看过（${宽}）：最近在前、最多 5 位、点了进客户页；取回来前后输入框不挪；不横滚`, async () => {
    const { page, errors, close } = await 开({ 宽, ids: ["k1", "k2", "k3", "k4", "k5", "k6", "k7"], 慢: true });
    try {
      await page.waitForFunction(() => (window as unknown as 窗).__问.length > 0);
      const 前 = await 顶(page, ".cli-composer textarea"), 卡前 = await 顶(page, ".home-cards");
      expect(await page.locator(".home-recent a").count()).toBe(0);
      await page.evaluate(() => (window as unknown as 窗).__回());
      const 们 = page.locator(".home-recent a:visible");
      await 们.first().waitFor();
      expect(await 们.count()).toBe(宽 === 390 ? 3 : 5);
      expect(await 们.first().getAttribute("href")).toBe("/customers/k1");
      expect(await 们.first().textContent()).toBe("示例客户甲");
      expect(Math.abs((await 顶(page, ".cli-composer textarea")) - 前)).toBeLessThanOrEqual(1);
      expect(Math.abs((await 顶(page, ".home-cards")) - 卡前)).toBeLessThanOrEqual(1);
      expect(await 们.first().evaluate((e) => e.scrollWidth <= e.clientWidth), "旁边有长名字，短名字也不被挤成省略号").toBe(true);
      // 一行：几颗同一条线，整行在外框里
      const 盒们 = await 们.evaluateAll((es) => es.map((e) => { const r = e.getBoundingClientRect(); return { t: r.top, h: r.height, r: r.right }; }));
      expect(new Set(盒们.map((x) => Math.round(x.t))).size).toBe(1);
      const 框 = await page.locator(".cli-frame").evaluate((e) => { const r = e.getBoundingClientRect(); return { r: r.right, b: r.bottom }; });
      for (const x of 盒们) { expect(x.r).toBeLessThanOrEqual(框.r); expect(x.t + x.h).toBeLessThanOrEqual(框.b + 1); if (宽 === 390) expect(x.h).toBeGreaterThanOrEqual(44); }
      await 不横滚(page);
      await 截(page, 宽 === 390 ? "手机" : "电脑");
      expect(errors).toEqual([]);
    } finally { await close(); }
  });
}

it("最近看过：一个长名字夹四个六字名（1440 / 390），六字名都写全，只有长的省略", async () => {
  for (const 宽 of [1440, 390]) {
    const { page, close } = await 开({ 宽, ids: ["s1", "k2", "s2", "s3", "s4"] });
    try {
      const 们 = page.locator(".home-recent a:visible > span");
      await 们.first().waitFor();
      const 量 = await 们.evaluateAll((es) => es.map((e) => ({ 长: e.textContent!.length > 6, 截: e.scrollWidth > e.clientWidth })));
      expect(量).toHaveLength(宽 === 390 ? 3 : 5);
      for (const x of 量) expect(x.截, `${宽}`).toBe(x.长);
      await 不横滚(page);
      await 截(page, `长短-${宽}`);
    } finally { await close(); }
  }
});

it.each([1440, 390])("最近看过（%i）：没有看过 / 切换视图时整行不摆，也不去问服务端；输入框位置和有这行时一样", async (宽) => {
  const 有 = await 开({ 宽, ids: ["k1"] });
  let 位: number;
  try { await 有.page.locator(".home-recent a").waitFor(); 位 = await 顶(有.page, ".cli-composer textarea"); } finally { await 有.close(); }
  // 切换视图时框下面少了建议、多了一句说明（T-1059），框本来就不在原处：和「同一视图、没有看过」比
  const 看 = await 开({ 宽, 在看: true });
  let 看位: number;
  try { await 看.page.waitForTimeout(100); 看位 = await 顶(看.page, ".cli-composer textarea"); } finally { await 看.close(); }
  for (const o of [{ 宽 }, { 宽, ids: ["k1"], 在看: true }] as 开参[]) {
    const { page, errors, close } = await 开(o);
    try {
      await page.waitForTimeout(100);
      expect(await page.locator(".home-recent").count()).toBe(0);
      expect(await page.evaluate(() => (window as unknown as 窗).__问.length)).toBe(0);
      expect(Math.abs((await 顶(page, ".cli-composer textarea")) - (o.在看 ? 看位 : 位))).toBeLessThanOrEqual(1);
      expect(errors).toEqual([]);
    } finally { await close(); }
  }
});

it("最近看过：有一位已看不到——不出现、不留痕；全都看不到就整行收掉", async () => {
  const { page, close } = await 开({ 宽: 1440, ids: ["k1", "gone9", "k3"] });
  try {
    await page.locator(".home-recent a").first().waitFor();
    expect(await page.locator(".home-recent a").allTextContents()).toEqual(["示例客户甲", "示例客户丙"]);
    expect(await page.locator("#root").innerHTML()).not.toContain("gone9");
  } finally { await close(); }
  const 空 = await 开({ 宽: 1440, ids: ["gone9"] });
  try { await expect.poll(() => 空.page.locator(".home-recent").count()).toBe(0); } finally { await 空.close(); }
});

it("390：往下滚，历史图标从顶栏底下过，不盖住菜单钮", async () => {
  const { page, close } = await 开({ 宽: 390, 待办行: 9 });
  try {
    await 入口(page).waitFor();
    const 中 = await page.evaluate(() => {
      const 心 = (e: Element) => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; };
      const 钮 = document.getElementById("menu")!, 标 = document.querySelector(".cli-empty > button[aria-label='显示对话列表']")!;
      window.scrollTo(0, 心(标).y - 心(钮).y);
      const c = 心(钮), b = 标.getBoundingClientRect();
      return { 叠着: b.left <= c.x && c.x <= b.right && b.top <= c.y && c.y <= b.bottom, 钮在顶: 钮.getBoundingClientRect().top < 10, 中的: document.elementFromPoint(c.x, c.y)?.id };
    });
    expect(中).toEqual({ 叠着: true, 钮在顶: true, 中的: "menu" });
  } finally { await close(); }
});

it("390：左上开历史对话、能关、点一条接着聊；聊起来后「最近看过」收起；都不横滚", async () => {
  const { page, errors, close } = await 开({ 宽: 390, ids: ["k1", "k2", "k3"] });
  try {
    await page.locator(".home-recent a").first().waitFor();
    const 盒 = (await 入口(page).boundingBox())!;
    expect(盒.width).toBeGreaterThanOrEqual(44); expect(盒.height).toBeGreaterThanOrEqual(44);
    expect(盒.y + 盒.height, "不压住问答卡").toBeLessThanOrEqual((await 顶(page, ".cli-frame")) + 1);
    const 抽屉 = page.locator(".pane-drawer-phone .ant-drawer-content-wrapper");
    await 入口(page).click();
    await 抽屉.waitFor();
    await 不横滚(page);
    await 截(page, "手机-历史");
    const 关 = page.locator(".pane-drawer-phone button[aria-label='隐藏对话列表']");
    const 关盒 = (await 关.boundingBox())!;
    expect(关盒.width).toBeGreaterThanOrEqual(44); expect(关盒.height).toBeGreaterThanOrEqual(44);
    await 关.click();
    await expect.poll(() => 抽屉.isVisible()).toBe(false);
    await 入口(page).click();
    await page.locator(".pane-drawer-phone .chat-row-b", { hasText: "哪些项目快回公海" }).click();
    await expect.poll(() => 抽屉.isVisible()).toBe(false);
    await page.getByText("接上了：c2").waitFor();
    expect(await page.locator(".home-recent").count()).toBe(0);
    await 不横滚(page);
    expect(errors).toEqual([]);
  } finally { await close(); }
});

it("1440：对话列表整栏摆着，不出现手机入口；深色下「最近看过」看得清", async () => {
  const { page, errors, close } = await 开({ 宽: 1440, ids: ["k1", "k2", "k3"], 深: true });
  try {
    await page.locator(".home-recent a").first().waitFor();
    expect(await 入口(page).count()).toBe(0);
    expect(await page.locator(".pane-chat").isVisible()).toBe(true);
    const 字 = await page.locator(".home-recent a").first().evaluate((e) => getComputedStyle(e).color.match(/\d+/g)!.slice(0, 3).map(Number));
    expect(Math.min(...字), "深色下是浅字").toBeGreaterThan(120);
    await 不横滚(page);
    await 截(page, "深色");
    expect(errors).toEqual([]);
  } finally { await close(); }
});

// T-1092 ⑥：欢迎态「/」命令表不压提示行和额度行；「+」在有快捷提问、开着命令表、待办很多时都点得动
for (const 宽 of [1440, 1366, 390]) {
  it(`T-1092「/」菜单不压提示行，「+」点得动（${宽}）`, async () => {
    for (const 待办行 of [0, 6]) {
      const { page, errors, close } = await 开({ 宽, 待办行 });
      try {
        const 加号 = page.locator("button[aria-label='更多入口']");
        const 点加号 = async (时: string) => {
          await 加号.scrollIntoViewIfNeeded();
          expect(await 加号.evaluate((el) => { const r = el.getBoundingClientRect(); const h = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return h === el || el.contains(h) ? "" : (h?.outerHTML.slice(0, 120) ?? "空"); }), 时).toBe("");
          await 加号.click();
          await page.locator(".ant-dropdown:not(.ant-dropdown-hidden) .ant-dropdown-menu-item").first().waitFor();
          await 加号.click();
          await page.locator(".ant-dropdown:not(.ant-dropdown-hidden)").waitFor({ state: "hidden" });
        };
        await 点加号("刚进来");
        await page.locator(".cli-composer textarea").fill("/");
        await page.locator(".cli-cmds").waitFor();
        const 压 = await page.evaluate(() => {
          const m = document.querySelector(".cli-cmds")!.getBoundingClientRect();
          return [...document.querySelectorAll(".cli-composer :is(.cli-hints, .cli-input)")].filter((e) => { const r = e.getBoundingClientRect(); return r.height > 0 && r.top < m.bottom - 1 && r.bottom > m.top + 1; }).map((e) => e.className);
        });
        expect(压).toEqual([]);
        await 点加号("开着命令表");
        await 不横滚(page);
        expect(errors).toEqual([]);
      } finally { await close(); }
    }
  });
}

it.each([1440, 1024, 390])("最近看过（%i）：左右留白相等；它和三个选项的间距 = 三个选项和输入框的间距（T-1622）", async (宽) => {
  for (const ids of [["k1", "k3"], ["k1", "k2", "k3", "k4", "k5"]]) {
    const { page, errors, close } = await 开({ 宽, ids });
    try {
      await page.locator(".home-recent a:visible").first().waitFor();
      const 量 = await page.evaluate(() => {
        const 盒 = (e: Element) => e.getBoundingClientRect();
        // 按字的行框量，不按可点区量：可点区比字高，量它会差几像素
        const 字盒 = (e: Element) => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect(); };
        const 框 = 盒(document.querySelector(".cli-frame .cli-input")!), 问们 = [...document.querySelectorAll(".cli-welcome-q .cli-q")].map(字盒);
        const 签 = 字盒(document.querySelector(".home-recent-k")!), 客 = [...document.querySelectorAll(".home-recent-i")].filter((e) => 盒(e).width).at(-1)!.querySelector("span")!;
        return { 左: 签.left - 框.left, 右: 框.right - 盒(客).right, 上: Math.min(...问们.map((x) => x.top)) - 框.bottom, 下: 签.top - Math.max(...问们.map((x) => x.bottom)) };
      });
      await 截(page, `T1622-${宽}-${ids.length}`);
      expect(Math.abs(量.左 - 量.右), JSON.stringify(量)).toBeLessThanOrEqual(1);
      expect(Math.abs(量.上 - 量.下), JSON.stringify(量)).toBeLessThanOrEqual(2.5); // 两行字号不同，行框高随系统字体差一两像素
      expect(errors).toEqual([]);
    } finally { await close(); }
  }
});
