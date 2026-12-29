import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";
/* F-073 渠道页转化漏斗点不进去：总线索 / 商机 / 订单三层和「线索→商机」「商机→订单」两张转化率卡可点，去项目列表，带当前页筛出来的渠道 + 同口径时间段；
   有效线索（项目列表筛不出来）和 MQL 有效率不可点，旁边 / 悬停里说明；手型 + 悬停下划线 */
let browser: Browser, bundle: string;
const plugin: Plugin = { name: "chan-funnel-link", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import ChannelDash from '@/app/(app)/channels/ChannelDash';
    const 空={线索:0,已判定:0,有效:0,商机:0,订单:0,成交:[],投入:[],起线索:0,起有效:0,起转商机:0,起有效转商机:0};
    const 实={...空,线索:10,已判定:5,有效:3,商机:4,订单:2,起线索:10,起有效:3,起转商机:4,起有效转商机:4,...(window.__roster?{名单:{列表:window.__roster==='all'?10:4,公海:0,商机公海:0,订单公海:0,...(window.__roster==='hidden'?{订单看不到:1}:{})}}:{})};
    const 渠道们=(window.__n===1?['c0']:['c0','c1','c2']).map((id)=>({id,name:'渠道'+id,attr:null,channelOwnerName:'—',投入数:1}));
    const 份=Object.fromEntries(渠道们.map((c)=>[c.id,实]));
    const 底数={本月:份,本季:份,全部:份};
    // 依据（用户 12-25 一轮审看）：时段钮挪到页头，看板的档由外面给；这里用三个钮代页头
    function 带档(p){const [期,set期]=React.useState();return <>{['本月','本季','全部'].map((v)=><button key={v} onClick={()=>set期(v)}>{v}</button>)}<ChannelDash {...p} 期={期}/></>}
    createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App>
      <带档 渠道们={渠道们} 底数={底数} 筛了负责人={false} 能录={false} 看详情={()=>{}} 取名单={async(参)=>{window.__ask=参;return Array.from({length:12},(_,i)=>({id:'p'+i,项目名:'项目'+i,客户名:i?'客户'+i:null,阶段:'商机',到达:new Date(0).toISOString(),公海:i===1}))}}/>
    </App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function open(width: number, n = 3, roster = "") {
  const page = await browser.newPage({ viewport: { width, height: 1100 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://dash.test/**", r => r.fulfill({ contentType: "text/html", body: `<meta charset='utf-8'><div id='root' style='width:${width - 268}px;padding:0 24px;margin-left:220px'></div>` }));
  await page.goto("http://dash.test"); await page.addStyleTag({ content: 读全局样式() });
  await page.evaluate(([x, r]) => { Object.assign(window, { __n: x, __roster: r }); }, [n, roster] as [number, string]);
  await page.addScriptTag({ content: bundle });
  await page.locator(".chan-dash-fun").waitFor();
  return { page, errors };
}
const 参 = (href: string) => new URL(href, "http://x").searchParams;

for (const 宽 of [1366, 1024]) {
  it(`${宽}：只有总线索是链接，带渠道名单；商机 / 订单不是链接、有 ⓘ`, async () => {
    const { page, errors } = await open(宽);
    try {
      const 链 = page.locator(".chan-dash-fun a.chan-dash-fun-link");
      expect(await 链.count()).toBe(1);
      const hrefs = await 链.evaluateAll((els) => els.map((e) => e.getAttribute("href")!));
      for (const h of hrefs) { expect(h.startsWith("/projects?")).toBe(true); expect(参(h).get("channelIds")).toBe("c0,c1,c2"); }
      expect(参(hrefs[0]).get("phase")).toBeNull();
      // 商机 / 订单层是「到过」口径，项目列表筛不出来：不可点，旁边有 ⓘ 说明
      for (const [i, 名] of [[1, "商机"], [2, "订单"]] as const) {
        const li = page.locator(".chan-dash-fun > li:not(.chan-dash-tier)").nth(i);
        expect(await li.locator("a").count()).toBe(0);
        expect(await li.getByLabel(`${名}为什么不能点开`).count()).toBe(1);
      }
      // 主漏斗只有总线索 / 商机 / 订单三层（方案 C）；MQL 有效是从属行，不是链接
      expect(await page.locator(".chan-dash-fun > li:not(.chan-dash-tier)").count()).toBe(3);
      expect(await page.locator('[data-testid="chan-dash-mql"] a').count()).toBe(0);
      // 两道转化率 + 有效率夹在漏斗里，共三行淡字（UI-1226 丁二，不再做卡）；都只看数，不可点
      const 夹 = page.locator(".chan-dash-fun > li.chan-dash-tier");
      expect(await 夹.count()).toBe(3);
      expect(await 夹.locator("a, button").count()).toBe(0);
      // 手型；悬停有下划线
      expect(await 链.first().evaluate((e) => getComputedStyle(e).cursor)).toBe("pointer");
      await 链.first().hover();
      expect(await 链.first().evaluate((e) => getComputedStyle(e).textDecorationLine)).toContain("underline");
      // 不溢出、漏斗行不撑破
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
}

it("切到本月：总线索带创建时间段；只剩一个渠道走 channelId", async () => {
  const { page, errors } = await open(1366, 1);
  try {
    const 链 = page.locator(".chan-dash-fun a.chan-dash-fun-link");
    expect(参((await 链.nth(0).getAttribute("href"))!).get("channelId")).toBe("c0");
    expect(参((await 链.nth(0).getAttribute("href"))!).get("channelIds")).toBeNull();
    expect(参((await 链.nth(0).getAttribute("href"))!).get("createdFrom")).toBeNull();
    await page.getByText("本月", { exact: true }).first().click();
    await expect.poll(async () => (await 链.nth(0).getAttribute("href"))!.includes("createdFrom=")).toBe(true);
    const 总 = 参((await 链.nth(0).getAttribute("href"))!);
    expect(总.get("createdFrom")).toMatch(/^\d{4}-\d{2}-01$/);
    expect(总.get("onlyNew")).toBe("1");
    expect(await 链.count()).toBe(1);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

/* 1213A UI-01 / 2-一-2a：漏斗「总线索」的数字本身可点——点进名单的行数 = 这个数才摆链接；对不上（含公海 / 只能数到的）数字不摆，沿用旁边名字那条链 */
it("名单行数 = 总线索：数字是链接，和名字同一个去处；对不上就不是链接；商机 / 订单数字点开是名单弹窗", async () => {
  const 全 = await open(1366, 3, "all");
  try {
    const li = 全.page.locator(".chan-dash-fun > li:not(.chan-dash-tier)").nth(0);
    const 数链 = li.locator(".chan-dash-fun-val a");
    expect(await 数链.count()).toBe(1);
    expect(await 数链.innerText()).toBe("30");
    expect(await 数链.getAttribute("href")).toBe(await li.locator("a.chan-dash-fun-name").getAttribute("href"));
    expect(await 数链.evaluate((e) => getComputedStyle(e).cursor)).toBe("pointer");
    // T-1096：商机 / 订单点开是名单弹窗，行数 = 漏斗上的数，带的是当前这批渠道和这一档
    for (const [i, 层, 值] of [[1, "商机", "12"], [2, "订单", "6"]] as const) {
      const 钮 = 全.page.locator(".chan-dash-fun > li:not(.chan-dash-tier)").nth(i).locator("button.chan-dash-fun-link");
      expect(await 钮.innerText()).toBe(值);
      expect(await 全.page.getByLabel(`${层}为什么不能点开`).count()).toBe(0);
    }
    await 全.page.locator(".chan-dash-fun > li:not(.chan-dash-tier)").nth(1).locator("button.chan-dash-fun-link").click();
    await 全.page.getByTestId("chan-fun-list").waitFor();
    expect(await 全.page.locator(".chan-fun-list li").count()).toBe(12);
    expect(await 全.page.locator(".ant-modal-title").innerText()).toBe("商机名单（12）");
    expect(await 全.page.locator(".chan-fun-list li a").first().getAttribute("href")).toBe("/projects/p0");
    expect(await 全.page.evaluate(() => (window as unknown as { __ask: unknown }).__ask)).toEqual({ channelIds: ["c0", "c1", "c2"], 层: "商机", 期: "全部" });
    expect(全.errors).toEqual([]);
  } finally { await 全.page.close(); }
  const 缺 = await open(1366, 3, "part");
  try {
    expect(await 缺.page.locator(".chan-dash-fun > li:not(.chan-dash-tier)").nth(0).locator(".chan-dash-fun-val a").count()).toBe(0);
    expect(await 缺.page.locator(".chan-dash-fun > li:not(.chan-dash-tier)").nth(0).locator("a.chan-dash-fun-name").count()).toBe(1);
  } finally { await 缺.page.close(); }
  // 有列不出的（项目列表、公海页都没有）：那一层不能点，也不说有几个
  const 藏 = await open(1366, 3, "hidden");
  try {
    expect(await 藏.page.locator(".chan-dash-fun > li:not(.chan-dash-tier)").nth(1).locator("button.chan-dash-fun-link").count()).toBe(1);
    expect(await 藏.page.locator(".chan-dash-fun > li:not(.chan-dash-tier)").nth(2).locator("button, a").count()).toBe(0);
    await 藏.page.getByLabel("订单为什么不能点开").hover();
    await 藏.page.getByRole("tooltip").waitFor();
    expect(await 藏.page.getByRole("tooltip").innerText()).not.toMatch(/\d/);
    // 卡片 ⓘ 不再叫人去点点不开的数；点得开的照说
    for (const [问, 说] of [["order", false], ["opp", true]] as const) {
      // ⓘ 现在是公用数字条里那一颗（UI-1226 丁二），按那一格找
      await 藏.page.mouse.move(0, 0);
      await 藏.page.getByRole("tooltip").waitFor({ state: "hidden" });
      await 藏.page.locator(`[data-testid="chan-k-${问}"] .sc-info`).hover();
      await 藏.page.getByRole("tooltip").waitFor();
      expect((await 藏.page.getByRole("tooltip").innerText()).includes("要看名单"), 问).toBe(说);
    }
  } finally { await 藏.page.close(); }
  const 无 = await open(1366, 3);
  try { expect(await 无.page.locator(".chan-dash-fun > li:not(.chan-dash-tier)").nth(0).locator(".chan-dash-fun-val a").count()).toBe(0); } finally { await 无.page.close(); }
});
