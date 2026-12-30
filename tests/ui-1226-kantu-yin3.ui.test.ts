/**
 * UI-1226 看图修（寅三）：单项分段不画、窄左栏红数字让开图标、渠道抽屉组间 24、退回记录标题写全、
 * 场景包说明与功能名在手机上写全、手机操作记录出卡不横切。真浏览器量元素，数据编造。
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import { chromium, type Browser, type Page } from "playwright";
import { 读全局样式 } from "./css-read";

let browser: Browser, 包: string;
const 页样式 = ["../../packs/channels/ui/chan-drawer.css", "settings/scene-pack.css", "settings/settings.css", "settings/settings-1214.css"]
  .map((f) => readFileSync(path.resolve("src/app/(app)", f), "utf8")).join("\n");

const plugin: Plugin = { name: "audit", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/^\.\/(AuditProfileUndo|AuditCustomerFilter|AuditFeeMore)$/, "export default ()=>null");
  stub(/business-client$/, "export const useBusiness=()=>({customer:'客户'});");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  包 = (await build({
    stdin: { loader: "tsx", resolveDir: process.cwd(), contents: `
      import React from 'react';import {createRoot} from 'react-dom/client';
      import AuditTab from '@/app/(app)/settings/AuditTab';
      const logs=[{id:'a1',at:'2000-01-02T03:04:05.000Z',userName:'编造甲',action:'update',entity:'Customer',entityId:'c1',summary:'把一段很长的内容改掉了'.repeat(4),detail:null}];
      window.__go=()=>createRoot(document.getElementById('root')).render(<AuditTab logs={logs}/>);
    ` }, bundle: true, write: false, format: "iife", jsx: "automatic",
    alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent",
  })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 摆(width: number, html: string): Promise<Page> {
  const page = await browser.newPage({ viewport: { width, height: 844 } }); page.setDefaultTimeout(5000);
  await page.route("http://src.test/**", (r) => r.fulfill({ contentType: "text/html", body: `<meta charset='utf-8'><body style='margin:0'>${html}</body>` }));
  await page.goto("http://src.test");
  await page.addStyleTag({ content: 读全局样式() + "\n" + 页样式 });
  return page;
}

it("只有一项的分段整条不画，两项照画", async () => {
  const 页签 = (n: number, c: string) => `<div class="ant-tabs tabs-pill"><div class="ant-tabs-nav" id="${c}"><div class="ant-tabs-nav-list">${'<div class="ant-tabs-tab">项</div>'.repeat(n)}<div class="ant-tabs-ink-bar"></div></div></div></div>`;
  const 分段 = (n: number, c: string) => `<div class="seg-pill" id="${c}"><span class="seg-pill-thumb"></span>${'<button class="seg-pill-i">项</button>'.repeat(n)}</div>`;
  const page = await 摆(1440, 页签(1, "t1") + 页签(2, "t2") + 分段(1, "s1") + 分段(2, "s2"));
  for (const [id, 见] of [["t1", false], ["t2", true], ["s1", false], ["s2", true]] as const) expect(await page.locator(`#${id}`).isVisible(), id).toBe(见);
  await page.close();
});

it("窄左栏：红数字在图标右侧外面，不压图标", async () => {
  const page = await 摆(1000, `<div class="shell"><nav class="rail" style="width:64px"><a class="rail-item" style="position:relative;display:flex;justify-content:center;width:48px"><span class="anticon" id="i"><svg width="18" height="18"></svg></span><b>客户</b><span class="rail-count" id="n">25</span></a></nav></div>`);
  const 图 = (await page.locator("#i svg").boundingBox())!, 数 = (await page.locator("#n").boundingBox())!;
  expect(数.x).toBeGreaterThanOrEqual(图.x + 图.width - 1.5);
  expect(数.x + 数.width).toBeLessThanOrEqual(64);
  await page.close();
});

it("窄左栏：99+（is-wide）不盖图标、不出左栏", async () => {
  // 照 AppShell 的真结构摆（左栏内距、中段负边距都由样式给）；详情页带中栏时左栏内距不同，两种都量
  for (const 中栏 of ["", `<div class="pane"></div>`]) {
    const page = await 摆(1000, `<div class="shell"><nav class="rail"><div class="rail-mid"><a class="rail-item"><span class="anticon" id="i"><svg width="18" height="18"></svg></span><b>客户</b><span class="rail-count is-wide" id="n">99+</span></a></div></nav>${中栏}</div>`);
    const 图 = (await page.locator("#i svg").boundingBox())!, 数 = (await page.locator("#n").boundingBox())!;
    const 盖宽 = Math.min(数.x + 数.width, 图.x + 图.width) - Math.max(数.x, 图.x), 盖高 = Math.min(数.y + 数.height, 图.y + 图.height) - Math.max(数.y, 图.y);
    expect((await page.locator(".rail").boundingBox())!.width).toBe(64);
    expect(Math.min(盖宽, 盖高), "和图标框重叠不超过 1.5px").toBeLessThanOrEqual(1.5);
    expect(数.x).toBeGreaterThanOrEqual(0);
    expect(数.x + 数.width).toBeLessThanOrEqual(64);
    await page.close();
  }
});

it("渠道抽屉：上一组末行和下一组小标题之间留 24", async () => {
  // T-1238 定稿：一段一个白模块，模块间距 10，加上两块各自的内边距
  const 块 = (名: string, id: string) => `<section class="wmod kit-mod" id="${id}-mod" aria-label="${名}"><div class="kit-sec" id="${id}">${名}</div></section>`;
  const page = await 摆(390, `<div class="chan-drawer kit-drawer"><div class="ant-drawer-body">${块("统计", "a")}${块("基本信息", "b")}</div></div>`);
  const 框 = async (s: string) => (await page.locator(s).boundingBox())!;
  const a = await 框("#a"), b = await 框("#b"), 上 = await 框("#a-mod"), 下 = await 框("#b-mod");
  expect(Math.round(下.y - 上.y - 上.height)).toBe(10);
  expect(Math.round(b.y - a.y - a.height)).toBeGreaterThanOrEqual(24);
  await page.close();
});

it("390：退回记录标题、场景卡说明、功能名都写全", async () => {
  const 长 = "每人每天退回公海的条数".repeat(5);
  const page = await 摆(390, `<div class="ls-release-approval"><div id="return-log" class="ant-card"><div class="ant-card-head"><div class="ant-card-head-wrapper"><div class="ant-card-head-title" id="a">${长}</div></div></div></div></div>
    <div class="scp"><div class="scp-cards"><button class="scp-card"><p class="scp-ell" id="b">${长}</p></button></div></div>
    <div data-testid="feature-usage" style="width:120px"><span class="ml-cell" id="c">${长}</span></div>`);
  for (const id of ["a", "b", "c"]) expect(await page.locator(`#${id}`).evaluate((e) => e.scrollWidth <= e.clientWidth + 1), id).toBe(true);
  await page.close();
});

it("390 操作记录：一条一张卡、没有横滚表格、点详情能看全文；1440 照旧是表格", async () => {
  for (const w of [390, 1440]) {
    const page = await 摆(w, "<div id='root'></div>");
    await page.addScriptTag({ content: 包 });
    await page.evaluate(() => (window as unknown as Record<string, () => void>).__go());
    if (w === 390) {
      await page.locator(".dl-card").first().waitFor();
      expect(await page.locator(".ant-table").count()).toBe(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
      await page.getByRole("button", { name: "详情" }).click();
      expect(await page.locator(".dl-card .audit-detail-sum").isVisible()).toBe(true);
    } else {
      await page.locator(".ant-table-row").first().waitFor();
      expect(await page.locator(".dl-card").count()).toBe(0);
    }
    await page.close();
  }
});
