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
  stub(/invoice-ask-actions$/, "export const 存开票意向Action=async(...a)=>{(window.__调||=[]).push(a);return window.__回??{ok:true}};export const 提开票申请Action=async(...a)=>{(window.__提||=[]).push(a);return {ok:true}};export const 撤回开票申请Action=提开票申请Action;");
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

const 开 = async (回?: object, 补?: object): Promise<Page> => {
  const p = await browser.newPage({ viewport: { width: 1280, height: 860 } });
  p.setDefaultTimeout(5000);
  await p.route("http://t.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await p.goto("http://t.test/x");
  await p.addStyleTag({ content: 读全局样式() });
  await p.evaluate(([x, 补]) => {
    const w = window as unknown as { __数: unknown; __回?: object; __刷: () => Promise<void>; __放: () => void };
    w.__数 = { 意向: "还没定", 能改意向: true, 能撤: false, 能提: false, 外贸: false, 没合同: false, 申请们: [], 抬头们: [], 付款方们: [], 默认币: "CNY", ...(补 as object) };
    w.__回 = x;
    w.__刷 = () => new Promise((r) => { w.__放 = r; });
  }, [回, 补] as const);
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

describe("表单上的「合同还能开」（T-1390）", () => {
  const 开表单 = async (补: object) => {
    const p = await 开(undefined, { 意向: "要票", 能提: true, ...补 });
    await p.getByRole("button", { name: "申请开票" }).click();
    await p.getByTestId("invoice-ask-form").waitFor();
    return p;
  };
  it("合同 10 万已开 8 万：写还能开 2 万；填 5 万改成超过的提示，照样能提交", async () => {
    const p = await 开表单({ 还能开: { 数: 20_000, 币种: "CNY" } });
    const 行 = p.getByTestId("invoice-ask-room");
    expect(await 行.textContent()).toMatch(/^合同还能开 .*20,000/);
    await p.getByLabel("开票金额").fill("50000");
    await expect.poll(() => 行.textContent()).toMatch(/^超过还能开的 .*20,000.*，仍可提交$/);
    await p.getByRole("button", { name: /提\s*交/ }).click();
    await p.waitForFunction(() => !!(window as unknown as { __提?: unknown }).__提);
    await p.close();
  });
  it("没有这个数（没填合同金额）：不出这行", async () => {
    const p = await 开表单({ 还能开: null });
    expect(await p.getByTestId("invoice-ask-room").count()).toBe(0);
    await p.close();
  });
});
