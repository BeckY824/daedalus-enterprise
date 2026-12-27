/**
 * 项目页「开票申请」卡：点了意向马上照点的显示，新样子没回来前不让再点；没存上的退回原来那格。
 * 动作换成记录调用的假件，在真浏览器里点；数据都是编的。
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 读全局样式 } from "./css-read";

let browser: Browser, bundle: string;
const 假件: Plugin = { name: "stub", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({push(){},refresh(){return window.__刷?.()}});export const usePathname=()=>'/';export const useSearchParams=()=>new URLSearchParams();");
  stub(/invoice-ask-actions$/, "export const 存开票意向Action=async(...a)=>{(window.__调||=[]).push(a);return window.__回??{ok:true}};export const 提开票申请Action=async()=>({ok:true});export const 撤回开票申请Action=提开票申请Action;");
  b.onLoad({ filter: /\.css$/ }, () => ({ contents: "", loader: "js" }));
  b.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({ contents: a.pluginData as string, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  const 入口 = `import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';import C from '@/app/(app)/projects/[id]/finance/InvoiceAskCard';import {我Provider} from '@/lib/me-client';
  createRoot(document.getElementById('root')).render(<App><我Provider value={{id:'u1',name:'甲'}}><C projectId="p1" 数据={window.__数}/></我Provider></App>);`;
  bundle = (await build({ stdin: { contents: 入口, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [假件], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 开 = async (回?: object): Promise<Page> => {
  const p = await browser.newPage({ viewport: { width: 1280, height: 860 } });
  p.setDefaultTimeout(5000);
  await p.route("http://t.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await p.goto("http://t.test/x");
  await p.addStyleTag({ content: 读全局样式() });
  await p.evaluate((x) => {
    const w = window as unknown as { __数: unknown; __回?: object; __刷: () => Promise<void>; __放: () => void };
    w.__数 = { 意向: "还没定", 能改意向: true, 能撤: false, 能提: false, 外贸: false, 没合同: false, 申请们: [], 抬头们: [], 付款方们: [], 默认币: "CNY" };
    w.__回 = x;
    w.__刷 = () => new Promise((r) => { w.__放 = r; });
  }, 回);
  await p.addScriptTag({ content: bundle });
  await p.getByTestId("invoice-ask-card").waitFor();
  return p;
};
const 选中 = (p: Page) => p.locator(".ant-segmented-item-selected").textContent();
const 灰着 = (p: Page) => p.locator(".ant-segmented").evaluate((e) => e.classList.contains("ant-segmented-disabled"));
const 调数 = (p: Page) => p.evaluate(() => (window as unknown as { __调?: unknown[] }).__调?.length ?? 0);

describe("开票申请卡", () => {
  it("点「要票」马上选中，刷新没回来前点不动；回来后能点", async () => {
    const p = await 开();
    await p.getByText("要票", { exact: true }).click();
    await p.waitForFunction(() => !!(window as unknown as { __放?: unknown }).__放);
    expect(await 选中(p)).toBe("要票");
    expect(await 灰着(p)).toBe(true);
    expect(await 调数(p)).toBe(1);
    await p.evaluate(() => (window as unknown as { __放: () => void }).__放());
    await expect.poll(() => 灰着(p)).toBe(false);
    await p.close();
  });
  it("没存上：退回原来那格，写原因", async () => {
    const p = await 开({ ok: false, error: "编造的原因" });
    await p.getByText("要票", { exact: true }).click();
    await p.getByRole("alert").waitFor();
    expect(await p.getByRole("alert").textContent()).toBe("编造的原因");
    await expect.poll(() => 选中(p)).toBe("还没定");
    expect(await 灰着(p)).toBe(false);
    await p.close();
  });
});
