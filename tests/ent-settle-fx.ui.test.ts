import { 选到 } from "./helpers/pick-option";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";
/* 填结算框里的手录汇率（1217A-223 第 2 条）：服务端带「要手录汇率」标记才出汇率 + 原因两格；填了 7.1 再切币种，汇率、原因、标记都清空，提交不带旧汇率。数据都是编的 */
let browser: Browser, bundle: string;
const plugin: Plugin = { name: "settle-fx-ui", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){window.__刷=(window.__刷||0)+1},push(){}});");
  stub(/(^|\/)project-settle-actions$/, 补全动作桩("src/actions/project-settle-actions.ts", "export const 填项目结算=async(...a)=>{(window.__填||=[]).push(a);if(window.__断)throw window.__断==='网'?new TypeError('Failed to fetch'):new Error('x');return window.__填回??{ok:true,变了:true,状态:'待确认'}};"));
  stub(/board-fill-action$|\/project-actions$|project-followup-actions$|^\.\.\/actions$|^@\/app\/\(app\)\/projects\/actions$/, "export const 补填项目底价=async()=>({ok:true});export const 项目沟通须知=async()=>({ok:false});");
  stub(/^\.\.\/commission-actions$|^@\/packs\/finance\/ui\/projects\/commission-actions$/, "export const 存项目底价=async()=>({ok:true});");
  stub(/^\.\/ProjectInvoiceCard$|^@\/packs\/finance\/ui\/projects\/id\/ProjectInvoiceCard$/, "export const 已开票只读格=()=>null;");
  stub(/^\.\/ProjectFillRequired$|^@\/app\/\(app\)\/projects\/\[id\]\/ProjectFillRequired$|^@\/components\/project\/locate-block$/, "export const 定位到模块=()=>{};");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import ProjectSettle from '@/packs/finance/ui/projects/id/ProjectSettle';
    const 结算={订单:true,金额:null,币种:null,状态:null,确认人:null,确认于:null,已开票金额:null,已开票币种:'CNY',可开票金额:null,开票比:null,底价:null,能填:true,能撤销:false};
    window.__render=()=>createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><ProjectSettle projectId='p1' 结算={结算}/></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });
async function open() {
  const page = await browser.newPage({ viewport: { width: 1366, height: 900 } }); page.setDefaultTimeout(5000);
  await page.route("http://fx.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://fx.test"); await page.addScriptTag({ content: bundle });
  await page.evaluate(() => (window as unknown as { __render: () => void }).__render());
  await page.getByTestId("proj-settle-fill").click();
  return page;
}
const 选币种 = async (page: import("playwright").Page, 名: string) => {
  await page.getByLabel("结算币种").click();
  await page.getByLabel("结算币种").fill(名);
  await 选到(page, page.getByLabel("结算币种"), 名);
};
type 填调用 = [string, { 币种?: string; 汇率?: { rate: number; reason: string } }];
describe("填结算：手录汇率两格", () => {
  it("没连上服务器：不刷新、框不关、填的数还在；连上后再点能存（T-1412）", async () => {
    const page = await open();
    const 设 = (v: string) => page.evaluate((x) => { (window as unknown as { __断: string }).__断 = x; }, v);
    const 刷 = () => page.evaluate(() => (window as unknown as { __刷?: number }).__刷 ?? 0);
    await page.getByLabel("结算金额").fill("6000");
    await 设("网");
    await page.getByRole("button", { name: /保\s*存/ }).click();
    await page.getByText("没连上服务器，填的还在，连上网后再点一次").waitFor();
    expect(await 刷()).toBe(0);
    expect((await page.getByLabel("结算金额").inputValue()).replace(/,/g, "")).toMatch(/^6000/);
    await 设("别的");
    await page.getByRole("button", { name: /保\s*存/ }).click();
    await page.getByText("没成功，请稍后再试").waitFor();
    expect(await 刷(), "服务端出错照旧刷新").toBe(1);
    await 设("");
    await page.getByRole("button", { name: /保\s*存/ }).click();
    await page.waitForFunction(() => (window as unknown as { __填: unknown[] }).__填.length === 3);
    await page.close();
  }, 30_000);

  it("平时不出；服务端带标记才出；填了 7.1 + 原因再切币种：两格消失、值清空，再保存不带旧汇率", async () => {
    const page = await open();
    await page.getByLabel("结算金额").fill("100");
    expect(await page.getByTestId("proj-settle-fx-manual").count()).toBe(0);
    await page.evaluate(() => { (window as unknown as { __填回: unknown }).__填回 = { ok: false, error: "没取到当天汇率，请在这里手录一次", 需手录汇率: true }; });
    await page.getByRole("button", { name: /保\s*存/ }).click();
    await page.getByTestId("proj-settle-fx-manual").waitFor();
    await page.getByLabel("手动汇率", { exact: true }).fill("7.1");
    await page.getByLabel("手动汇率原因").fill("银行牌价");
    await 选币种(page, "JPY");
    await page.waitForFunction(() => !document.querySelector("[data-testid='proj-settle-fx-manual']"));
    // 服务端这次放行：提交里不能带着美元时填的 7.1
    await page.evaluate(() => { (window as unknown as { __填回: unknown }).__填回 = { ok: true, 变了: true, 状态: "待确认" }; });
    await page.getByRole("button", { name: /保\s*存/ }).click();
    await page.waitForFunction(() => ((window as unknown as { __填: unknown[] }).__填 ?? []).length === 2);
    const 调用 = await page.evaluate(() => (window as unknown as { __填: 填调用[] }).__填);
    expect(调用[0][1].汇率).toBeUndefined();
    expect(调用[1][1].币种).toBe("JPY");
    expect(调用[1][1].汇率).toBeUndefined();
    await page.close();
  });
  it("标记出来后填 7.1 + 原因再保存：同一张表带汇率和原因一次提交", async () => {
    const page = await open();
    await page.getByLabel("结算金额").fill("100");
    await page.evaluate(() => { (window as unknown as { __填回: unknown }).__填回 = { ok: false, error: "没取到当天汇率，请在这里手录一次", 需手录汇率: true }; });
    await page.getByRole("button", { name: /保\s*存/ }).click();
    await page.getByTestId("proj-settle-fx-manual").waitFor();
    await page.getByLabel("手动汇率", { exact: true }).fill("7.1");
    await page.getByLabel("手动汇率原因").fill("银行牌价");
    await page.evaluate(() => { (window as unknown as { __填回: unknown }).__填回 = { ok: true, 变了: true, 状态: "待确认" }; });
    await page.getByRole("button", { name: /保\s*存/ }).click();
    await page.waitForFunction(() => ((window as unknown as { __填: unknown[] }).__填 ?? []).length === 2);
    const 调用 = await page.evaluate(() => (window as unknown as { __填: 填调用[] }).__填);
    expect(调用[1][1].汇率).toEqual({ rate: 7.1, reason: "银行牌价" });
    await page.close();
  });
});
