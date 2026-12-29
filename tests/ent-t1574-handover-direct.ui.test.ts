/**
 * 交接消息点进来直接看到「确认接手」（T-1574）：客户页地址带 handover=1，交接条自动展开、滚到眼前，参数用过就去掉。
 */
import { beforeAll, afterAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import { readFileSync } from "node:fs";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser; let bundle: string;
const plugin: Plugin = { name: "ent-t1574", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "stub", pluginData: code }));
  // useSearchParams 跟着地址走：真的 Next 在 push / replaceState(null) 后同样会换
  stub(/^next\/navigation$/, `
    import {useSyncExternalStore} from 'react';
    const 听=new Set(); for(const k of ['pushState','replaceState']){const 原=history[k].bind(history);history[k]=(...a)=>{原(...a);听.forEach(f=>f())}}
    export const useRouter=()=>({push(){},refresh(){},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;
    export const useSearchParams=()=>new URLSearchParams(useSyncExternalStore(f=>{听.add(f);return()=>听.delete(f)},()=>location.search));
  `);
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/^next\/dynamic$/, "import React from 'react';export default function d(f){const C=React.lazy(f);return (p)=><React.Suspense fallback={null}><C {...p}/></React.Suspense>}");
  stub(/handover-pick-actions$/, "export const 取改接手人候选=async()=>({ok:true,可选:null,话:null})");
  stub(/handover-actions$/, "const a=async()=>({ok:true,客户:0});export const 确认交接=a,撤回交接=a,拒收交接=a,改接手人=a;");
  stub(/handover-gone-actions$/, "export const 最近移交结局=async()=>{window.__查=(window.__查||0)+1;return window.__结局??null}");
  b.onLoad({ filter: /.*/, namespace: "stub" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

const 行 = (id: string) => ({
  id, kind: "转让", 从: "甲", 给: "乙", 发起人: "丙", 自己的: false, way: null, reason: "区域调整",
  个数: {}, 确认说明: "", 客户: ["编的客户"], 客户总数: 1, createdAt: new Date(0).toISOString(),
  我能确认: true, 我能撤回: false, 我能改接手人: false, 接手人id: "u1", 状态: "待确认",
});

beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import HandoverPending from '@/app/(app)/customers/HandoverPendingLazy';
    window.__画=(等我)=>createRoot(document.getElementById('root')).render(<App><HandoverPending 等我确认={等我} 我发起的={[]} 候选={[]} 我="u1"/></App>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" });
  bundle = r.outputFiles[0].text; browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(地址: string, 等我: unknown[], 结局?: string): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width: 390, height: 700 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  // 条上面垫一屏别的东西：不滚的话确认钮看不到
  await page.route("http://ent.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><body style='margin:0'><div style='height:900px'></div><div id='root'></div><div style='height:900px'></div></body>" }));
  await page.goto(`http://ent.test${地址}`);
  await page.addScriptTag({ content: bundle });
  if (结局) await page.evaluate((x) => { (window as unknown as { __结局: string }).__结局 = x; }, 结局);
  await page.evaluate((x) => (window as unknown as { __画: (x: unknown) => void }).__画(x), 等我);
  return { page, errors };
}
const 钮 = (p: Page) => p.getByRole("button", { name: "确认接手" });
const 在屏内 = (p: Page) => expect.poll(() => 钮(p).first().evaluate((el) => { const b = el.getBoundingClientRect(); return b.top >= 0 && b.bottom <= window.innerHeight; })).toBe(true);

it("带 handover=1 进来：几笔全展开、确认钮滚到眼前；参数去掉、别的不动；收起后在本页再点消息又展开", async () => {
  const { page, errors } = await 开("/customers?keyword=abc&handover=1", [行("h1"), 行("h2")]);
  await 在屏内(page);
  expect(await 钮(page).count()).toBe(2);
  await expect.poll(() => new URL(page.url()).search).toBe("?keyword=abc");
  await page.getByTestId("cu-handover-toggle").click();
  await expect.poll(() => 钮(page).count()).toBe(0);
  await page.evaluate(() => { window.scrollTo(0, 0); window.history.pushState(null, "", "/customers?handover=1"); });
  await 在屏内(page);
  expect(errors).toEqual([]);
  await page.close();
});

it("没带参数（老消息、刷新、回来）：照旧收着；这一笔已经没了：停在列表不报错", async () => {
  const a = await 开("/customers", [行("h1")]);
  await a.page.getByTestId("cu-handover-bar").waitFor();
  expect(await 钮(a.page).count()).toBe(0);
  await a.page.close();
  const b = await 开("/customers?handover=1", []);
  await expect.poll(() => new URL(b.page.url()).search).toBe("");
  expect(await b.page.getByTestId("cu-handover").count()).toBe(0);
  expect(b.errors).toEqual([]);
  await b.page.close();
});

it("要接手人动手的几处消息都指到带参数的地址", () => {
  const 读 = (f: string) => readFileSync(`src/lib/enterprise/${f}`, "utf8");
  expect(读("notice-sources.ts")).toContain('事件 === "发起" ? 待我接手链接');
  expect(读("offboard-void.ts")).toContain("h.余 ? 待我接手链接");
  expect(读("handover-expire.ts")).toContain("给接手人 ? 待我接手链接");
});

it("同事自己转来的、主管转来的：接受之前都看得到完整的转让原因，长的换行不截断", async () => {
  const 长 = "客户总部搬到外省，后面都由那边的采购对接，那边归你负责，".repeat(4);
  const { page, errors } = await 开("/customers?handover=1", [{ ...行("h1"), 发起人: "甲", 自己的: true, reason: 长 }, 行("h2"), { ...行("h3"), reason: null }]);
  const 因 = page.getByTestId("cu-ho-why-h1");
  await expect.poll(() => 因.textContent()).toBe(`转让原因：${长}`);
  expect(await 因.evaluate((el) => el.scrollWidth <= el.clientWidth + 1 && getComputedStyle(el).whiteSpace !== "nowrap")).toBe(true);
  expect(await page.getByTestId("cu-ho-why-h2").textContent()).toBe("转让原因：区域调整");
  expect(await page.getByTestId("cu-ho-why-h3").count()).toBe(0);
  expect(errors).toEqual([]);
  await page.close();
});

it("没有等我确认的（T-1720）：按结局各写各的、查不到用通用话；点「知道了」就没，390 宽不横滚；再点消息再说", async () => {
  for (const [结局, 话] of [["已撤回", "已经撤回了"], ["已确认", "你已经接受了"], ["已拒收", "你已经拒绝了"], ["已作废", "已经作废了"], ["已改给别人", "已经改给别人了"], [undefined, "可能对方已撤回、你已经处理过，或者到期作废了"]] as const) {
    const { page, errors } = await 开("/customers?handover=1", [], 结局);
    const 条 = page.getByTestId("cu-handover-gone");
    await 条.waitFor();
    expect(await 条.textContent()).toContain("现在没有等你确认的移交");
    expect(await 条.textContent()).toContain(话);
    await expect.poll(() => new URL(page.url()).search).toBe("");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.getByRole("button", { name: "知道了" }).click();
    await expect.poll(() => 条.count()).toBe(0);
    await page.evaluate(() => window.history.pushState(null, "", "/customers?handover=1"));
    await 条.waitFor();
    expect(errors).toEqual([]);
    await page.close();
  }
});

it("不带参数、或还有等我确认的：不出这行话，也不查", async () => {
  for (const [地址, 等我] of [["/customers", []], ["/customers?handover=1", [行("h1")]]] as const) {
    const { page } = await 开(地址, [...等我]);
    await page.waitForTimeout(500);
    expect(await page.getByTestId("cu-handover-gone").count()).toBe(0);
    expect(await page.evaluate(() => (window as unknown as { __查?: number }).__查 ?? 0)).toBe(0);
    await page.close();
  }
});
