import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";
/* 渠道看板线索榜「展开全部」（员工反馈 #5）：Windows 1024 / 1280 / 1366 宽，主栏 = 视口扣掉左栏 220 和页边距；
   12 个渠道、名字很长：收起摆 5 个 + 「查看完整排行（共 12 个渠道）」，展开摆 12 个，列表自己滚、不横向溢出，按钮、名字点得中；切档跟着换数 */
let browser: Browser, bundle: string;
const plugin: Plugin = { name: "chan-dash-boundaries", setup(b) {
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
    const 渠道们=Array.from({length:13},(_,i)=>({id:'c'+i,name:'超长渠道名'+'很'.repeat(60)+i,attr:null,channelOwnerName:'—',投入数:1}));
    // 全部：c0..c11 各 i+1 条（c12 没有）；本月：只有 c0..c6
    const 份=(n)=>Object.fromEntries(渠道们.map((c,i)=>[c.id,i<n?{...空,线索:i+1,起线索:i+1,...(n===12&&i===11?{名单:{列表:9,公海:3}}:n===12&&i===10?{名单:{列表:0,公海:11}}:{})}:空]));
    const 底数={本月:份(7),本季:份(7),全部:份(12)};
    window.__calls=[];
    // 依据（用户 12-25 一轮审看）：时段钮挪到页头，看板的档由外面给；这里用三个钮代页头
    function 带档(p){const [期,set期]=React.useState();return <>{['本月','本季','全部'].map((v)=><button key={v} onClick={()=>set期(v)}>{v}</button>)}<ChannelDash {...p} 期={期}/></>}
    createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App>
      <带档 渠道们={渠道们} 底数={底数} 筛了负责人={false} 能录={false} 看详情={(id)=>window.__calls.push(id)}/>
    </App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function open(width: number) {
  const page = await browser.newPage({ viewport: { width, height: 1100 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  const 主栏 = width - 220 - 48;
  await page.route("http://dash.test/**", r => r.fulfill({ contentType: "text/html", body: `<meta charset='utf-8'><div id='root' style='width:${主栏}px;padding:0 24px;margin-left:220px'></div>` }));
  await page.goto("http://dash.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
  await page.getByTestId("chan-dash-top").waitFor({ state: width > 800 ? "visible" : "attached" }); // 窄屏默认收着
  return { page, errors, 右界: 220 + 24 + 主栏 };
}

it.each([1024, 1280, 1366])("Windows %ipx：卡片只 5 个，完整排行进弹层 12 个，长名字不撑宽、列表自己滚，按钮点得中", async (w) => {
  const { page, errors, 右界 } = await open(w);
  try {
    const 榜 = page.getByTestId("chan-dash-top");
    const 行数 = () => 榜.locator("li").count();
    expect(await 行数()).toBe(5);
    const 钮 = page.getByTestId("chan-dash-top-more");
    expect(await 钮.innerText()).toBe("查看完整排行（共 12 个渠道）");
    const 点得中 = async () => {
      const b = (await 钮.boundingBox())!;
      expect(b.x + b.width).toBeLessThanOrEqual(右界);
      return page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest("[data-testid=chan-dash-top-more]") != null, [b.x + b.width / 2, b.y + b.height / 2]);
    };
    expect(await 点得中()).toBe(true);
    await 钮.click();
    expect(await 行数()).toBe(5);
    const 全 = page.getByTestId("chan-dash-top-full");
    await 全.waitFor();
    expect(await 全.locator("li").count()).toBe(12);
    expect(await page.getByText("线索排行（全部 12 个渠道）").isVisible()).toBe(true);
    // 从多到少：第一行 c11（12 条），最后一行 c0（1 条）；没线索的 c12 不列
    expect(await 全.locator("li").first().locator("button").innerText()).toMatch(/11$/);
    expect(await 全.locator("li").last().locator("button").innerText()).toMatch(/很0$/);
    const 量 = await 全.evaluate((e) => ({ sw: e.scrollWidth, cw: e.clientWidth }));
    expect(量.sw).toBeLessThanOrEqual(量.cw + 1);
    // 弹层面板走浮层底 --pop-bg（玻璃版半透明加模糊，UI-1226 甲二），不透明度不低于 0.9
    const 底 = await page.evaluate(() => {
      const 样 = document.createElement("i"); 样.style.background = "var(--pop-bg)"; document.body.append(样);
      const out = [getComputedStyle(document.querySelector(".ant-modal-container")!).backgroundColor, getComputedStyle(样).backgroundColor];
      样.remove(); return out;
    });
    expect(底[0]).toBe(底[1]);
    expect(Number(底[0].match(/^rgba\([^)]*, ([\d.]+)\)$/)?.[1] ?? (底[0].startsWith("rgb(") ? 1 : 0))).toBeGreaterThanOrEqual(0.9);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const 末 = 全.locator("li").last().locator("button");
    await 末.scrollIntoViewIfNeeded();
    await 末.click();
    expect(await page.evaluate(() => (window as unknown as { __calls: string[] }).__calls)).toEqual(["c0"]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it.each([1024, 1280])("T-1261 · %ipx：行上数字和项目列表对不上、差的在公海的，常显「另 N 条在公海」链去公海页", async (w) => {
  const { page, errors, 右界 } = await open(w);
  try {
    await page.getByText("全部", { exact: true }).click();
    const 榜 = page.getByTestId("chan-dash-top");
    const 另 = 榜.getByRole("link", { name: "另 3 条在公海" });
    await 另.waitFor();
    expect(await 另.getAttribute("href")).toContain("c11");
    const b = (await 另.boundingBox())!;
    expect(b.x + b.width).toBeLessThanOrEqual(右界);
    // 全在公海的那行数字本身就去公海页，不写「另」；对得上的行也不写
    expect(await 榜.getByText(/条在公海/).count()).toBe(1);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("跟档走：本月只有 7 个渠道有线索，展开就是 7 个", async () => {
  const { page, errors } = await open(1280);
  try {
    await page.getByText("本月", { exact: true }).click();
    const 钮 = page.getByTestId("chan-dash-top-more");
    expect(await 钮.innerText()).toBe("查看完整排行（共 7 个渠道）");
    await 钮.click();
    await page.getByTestId("chan-dash-top-full").waitFor();
    expect(await page.getByTestId("chan-dash-top-full").locator("li").count()).toBe(7);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("子渠道模式（默认）：榜单行名按钮悬停出 antd Tooltip 全名，不带原生 title；长名仍一行省略号", async () => {
  const { page, errors } = await open(1280);
  try {
    const 钮 = page.getByTestId("chan-dash-top").locator("li").first().locator("button.chan-dash-ell");
    expect(await 钮.getAttribute("title")).toBeNull();
    await 钮.scrollIntoViewIfNeeded(); await 钮.hover({ position: { x: 10, y: 5 } });
    const 提示 = page.getByRole("tooltip");
    await 提示.waitFor().catch(async (e) => { const 体 = await page.evaluate(() => Array.from(document.querySelectorAll("[class*=ant-tooltip]")).map(n => n.outerHTML.slice(0, 300)).join("|")); throw new Error(`${e.message} TIP:${体}`); });
    expect(await 提示.innerText()).toMatch(/^超长渠道名很+\d+$/);
    expect(await 钮.evaluate(e => getComputedStyle(e).whiteSpace)).toBe("nowrap");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("两种模式的行名（榜单 / 预警）都走 antd Tooltip，本文件不剩原生 title 行名", async () => {
  const { readFileSync } = await import("node:fs");
  const 源 = readFileSync(path.resolve("src/app/(app)/channels/ChannelDash.tsx"), "utf8");
  expect(源).not.toMatch(/<button[^>]*title=\{[wx]\.name\}/);
  expect(源).toContain("<Tooltip title={x.name}><button");
  expect(源).toContain("<Tooltip title={w.name}><button");
  expect(源).toContain("<Tooltip title={x.name}><span");
  expect(源).toContain("<Tooltip title={w.name}><span");
});

it("右边三选一选中的那块：离开再回来还停在那块（T-0903）", async () => {
  const { page, errors } = await open(700);
  const 选中 = () => page.locator(".chan-dash-tabs .ant-segmented-item-selected").innerText();
  try {
    expect(await 选中()).not.toContain("低效预警");
    await page.locator(".chan-dash-tabs .ant-segmented-item", { hasText: "低效预警" }).click();
    await page.reload();
    await page.addScriptTag({ content: bundle });
    await page.locator(".chan-dash-tabs").waitFor();
    await expect.poll(选中).toContain("低效预警");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
