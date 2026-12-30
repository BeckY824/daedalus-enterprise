/**
 * 项目页「平台单」卡（界面-07 返修3）：动作换成记录调用的假件，在真浏览器里点。
 * 数据都是编的；对不对由 ent-finance-platform.test.ts 在服务端核。
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 读全局样式 } from "./css-read";

let browser: Browser, bundle: string;
const 动作 = ["标平台单", "填订单金额", "确认平台单取消", "改平台单留下金额", "填退货", "确认退货"];
const 假件: Plugin = { name: "stub", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({push(){},refresh(){return window.__刷?.()??new Promise((r)=>setTimeout(r,80))}});export const usePathname=()=>'/';export const useSearchParams=()=>new URLSearchParams();");
  stub(/platform-actions$/, 动作.map((n) => `export const ${n}Action=async(...a)=>{(window.__调||=[]).push(['${n}',...a]);return {ok:true}};`).join(""));
  b.onLoad({ filter: /\.css$/ }, () => ({ contents: "", loader: "js" }));
  b.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({ contents: a.pluginData as string, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  const 入口 = `import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';import C from '@/packs/finance/ui/projects/id/finance/PlatformCard';import {我Provider} from '@/lib/me-client';
  createRoot(document.getElementById('root')).render(<App><我Provider value={{id:'u1',name:'甲'}}><C projectId="p1" 数据={window.__数}/></我Provider></App>);`;
  bundle = (await build({ stdin: { contents: 入口, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [假件], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 页 = async (补: object): Promise<Page> => {
  const 数 = { 平台单: true, 本人: false, 默认币: "CNY", 金额: { amount: 20, currency: "CNY" }, 批: null, 退货: null, 取消: null, 能标: false, 能填: false, 能取消: false, 能填退货: false, 能确认退货: false, 能确认取消: false, 能改留下: false, ...补 };
  const p = await browser.newPage({ viewport: { width: 1280, height: 860 } });
  p.setDefaultTimeout(5000);
  await p.route("http://t.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await p.goto("http://t.test/x");
  await p.addStyleTag({ content: 读全局样式() });
  await p.evaluate((x) => { (window as unknown as { __数: unknown }).__数 = x; }, 数);
  await p.addScriptTag({ content: bundle });
  await p.getByTestId("platform-card").waitFor();
  return p;
};
const 调 = (p: Page): Promise<unknown[][]> => p.evaluate(() => (window as unknown as { __调?: unknown[][] }).__调 ?? []);
const 钮 = (p: Page, 名: RegExp) => p.getByTestId("platform-card").getByRole("button", { name: 名 });
const 格 = (p: Page) => p.getByTestId("platform-form").locator("input.ant-input-number-input, input.ant-input").last();

const 左到右 = (l: import("playwright").Locator) => l.locator(".ant-btn").evaluateAll((els) => els.map((e) => ({ r: e.getBoundingClientRect(), 字: e.textContent!.replace(/\s/g, "") })).sort((a, b) => a.r.top - b.r.top || a.r.left - b.r.left).map((x) => x.字));

describe("钮序", () => {
  it("次钮在左、主钮在右：顶部操作行和确认取消框", async () => {
    const p = await 页({ 能填: true, 能改留下: true, 能确认取消: true });
    const 卡 = p.getByTestId("platform-card");
    expect(await 左到右(卡.locator(".plat-acts").first())).toEqual(["改订单金额", "改留下金额", "确认取消"]);
    await 钮(p, /确认取消/).click();
    expect(await 左到右(p.getByTestId("platform-form").locator(".plat-acts"))).toEqual(["返回", "确认取消"]);
    await p.close();
  });
});

describe("平台单卡返修3", () => {
  it("确认退货成了、新样子还没回来：钮一直转、再点不发第二次；回来才停", async () => {
    const p = await 页({ 批: { 结清: false, 批次id: "b1" }, 退货: { amount: 5, currency: "CNY", 已确认: false }, 能确认退货: true });
    await p.evaluate(() => { const w = window as unknown as { __刷: () => Promise<void>; __放: () => void }; w.__刷 = () => new Promise((r) => { w.__放 = r; }); });
    await 钮(p, /确认退货/).click();
    await expect.poll(() => 调(p)).toEqual([["确认退货", "b1", "p1", 5]]);
    await p.waitForFunction(() => !!(window as unknown as { __放?: unknown }).__放);
    const 转着 = () => 钮(p, /确认退货/).evaluate((el) => el.classList.contains("ant-btn-loading"));
    expect(await 转着()).toBe(true);
    await 钮(p, /确认退货/).click({ force: true });
    expect(await 调(p)).toHaveLength(1);
    await p.evaluate(() => (window as unknown as { __放: () => void }).__放());
    await expect.poll(转着).toBe(false);
    await p.close();
  });
  const 有留 = { 取消: { 留下: 5 }, 能改留下: true };
  it("改留下：空着保存不发、提示点清掉；填 0 再点一次；清掉确认一次", async () => {
    const p = await 页(有留);
    await 钮(p, /改留下金额/).click();
    await 格(p).fill("");
    await 钮(p, /保\s?存/).click();
    await p.getByText("要清成没有点「清掉」").waitFor();
    await 格(p).fill("0");
    await 钮(p, /保\s?存/).click();
    await p.getByText("这单一分不留").waitFor();
    expect(await 调(p)).toEqual([]);
    await 钮(p, /保\s?存/).click();
    await expect.poll(() => 调(p)).toEqual([["改平台单留下金额", "p1", { keep: 0, 清掉: true, currency: "CNY", 看到留下: 5 }]]);
    await 钮(p, /改留下金额/).click();
    await 钮(p, /清\s?掉/).click();
    expect((await 调(p)).length).toBe(1);
    await 钮(p, /确认清掉/).click();
    await expect.poll(async () => (await 调(p))[1]).toEqual(["改平台单留下金额", "p1", { keep: null, 清掉: true, currency: "CNY", 看到留下: 5 }]);
    await p.close();
  });
  it("没约定过、空着点保存：直接收框，不发、不提示（T-1300）", async () => {
    const p = await 页({ 取消: { 留下: null }, 能改留下: true });
    await 钮(p, /改留下金额/).click();
    await 钮(p, /保\s?存/).click();
    await expect.poll(() => p.getByTestId("platform-form").count()).toBe(0);
    expect(await p.getByText("填一下留下多少").count()).toBe(0);
    expect(await 调(p)).toEqual([]);
    await p.close();
  });
  it("确认取消填 0 再点一次", async () => {
    const p = await 页({ 能确认取消: true });
    await 钮(p, /确认取消/).click();
    await 格(p).fill("0");
    await 钮(p, /确认取消/).click();
    await p.getByText("这单一分不留").waitFor();
    expect(await 调(p)).toEqual([]);
    await 钮(p, /确认取消/).click();
    await expect.poll(() => 调(p)).toEqual([["确认平台单取消", "p1", { keep: 0, 清掉: true, currency: "CNY" }]]);
    await p.close();
  });
  it("改订单金额带打开框时的数和币种", async () => {
    const p = await 页({ 能填: true });
    await 钮(p, /改订单金额/).click();
    await 格(p).fill("30");
    await 钮(p, /保\s?存/).click();
    await expect.poll(() => 调(p)).toEqual([["填订单金额", "p1", { amount: 30, currency: "CNY", 看到金额: 20, 看到币种: "CNY" }]]);
    await p.close();
  });
});
