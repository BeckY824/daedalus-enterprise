import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";
/* 填结算框里的手录汇率（1217A-223 第 2 条）：服务端带「要手录汇率」标记才出汇率 + 原因两格；填了 7.1 再切币种，汇率、原因、标记都清空，提交不带旧汇率。数据都是编的 */
/* 平台单结算金额默认值（T-1162）：框里带数、框下写怎么来的、不点保存不提交；外币换币种不带；390 宽不溢出。数据都是编的 */
let browser: Browser, bundle: string;
const plugin: Plugin = { name: "settle-prefill-ui", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){}});");
  stub(/(^|\/)project-settle-actions$/, 补全动作桩("src/actions/project-settle-actions.ts", "export const 填项目结算=async(...a)=>{(window.__填||=[]).push(a);return window.__填回??{ok:true,变了:true,状态:'待确认'}};"));
  stub(/board-fill-action$|\/project-actions$|project-followup-actions$|^\.\.\/actions$|^@\/app\/\(app\)\/projects\/actions$/, "export const 补填项目底价=async()=>({ok:true});export const 项目沟通须知=async()=>({ok:false});");
  stub(/^\.\.\/commission-actions$|^@\/packs\/finance\/ui\/projects\/commission-actions$/, "export const 存项目底价=async(...a)=>{(window.__补||=[]).push(a);return {ok:true,变了:true,固定了:false}};");
  stub(/^\.\/ProjectInvoiceCard$|^@\/packs\/finance\/ui\/projects\/id\/ProjectInvoiceCard$/, "export const 已开票只读格=()=>null;");
  stub(/^\.\/ProjectFillRequired$|^@\/app\/\(app\)\/projects\/\[id\]\/ProjectFillRequired$|^@\/components\/project\/locate-block$/, "export const 定位到模块=()=>{};");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import ProjectSettle from '@/packs/finance/ui/projects/id/ProjectSettle';
    const 结算={订单:true,金额:null,币种:null,状态:null,确认人:null,确认于:null,已开票金额:null,已开票币种:'CNY',可开票金额:null,开票比:null,底价:{值:null,币种:null,已固定:false},能填:true,能撤销:false};
    window.__render=()=>createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><ProjectSettle projectId='p1' 结算={{...结算,...(window.__结算||{})}}/></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });
async function open(结算?: object) {
  const page = await browser.newPage({ viewport: { width: 1366, height: 900 } }); page.setDefaultTimeout(5000);
  await page.route("http://fx.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://fx.test"); if (结算) await page.evaluate((x) => { (window as unknown as { __结算: object }).__结算 = x; }, 结算); await page.addScriptTag({ content: bundle });
  await page.evaluate(() => (window as unknown as { __render: () => void }).__render());
  await page.getByTestId(结算 ? "proj-settle-addbase" : "proj-settle-fill").click();
  return page;
}
type 填 = [string, { 结算金额: number; 币种: string }];
const 调用们 = (page: import("playwright").Page) => page.evaluate(() => ((window as unknown as { __填?: unknown[] }).__填 ?? []) as 填[]);
const 开框 = async (预填: object | undefined, 宽 = 1366) => {
  const page = await browser.newPage({ viewport: { width: 宽, height: 900 } }); page.setDefaultTimeout(5000);
  await page.route("http://fx.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://fx.test");
  if (预填) await page.evaluate((x) => { (window as unknown as { __结算: object }).__结算 = { 预填: x }; }, 预填);
  await page.addScriptTag({ content: bundle });
  await page.evaluate(() => (window as unknown as { __render: () => void }).__render());
  await page.getByTestId("proj-settle-fill").click();
  return page;
};
const 预 = { 金额: 25, 币种: "CNY", 订单金额: 30, 退货: 5, 待确认退货: 0 };
const 值 = (page: import("playwright").Page) => page.getByLabel("结算金额").inputValue();
const 话 = (page: import("playwright").Page) => page.getByTestId("proj-settle-prefill");
const 保存 = (page: import("playwright").Page) => page.getByRole("button", { name: /保\s*存/ }).click();

describe("填结算：平台单默认值", () => {
  it("带数和来历；只开框不提交；点保存才交这个数；改过的数不被盖", async () => {
    const page = await 开框(预);
    expect(await 值(page)).toBe("25");
    expect(await 话(page).innerText()).toMatch(/订单金额 .*30.* 减退货 .*5.*保存前不记/);
    expect(await 调用们(page)).toEqual([]);
    await 保存(page);
    await page.waitForFunction(() => ((window as unknown as { __填?: unknown[] }).__填 ?? []).length === 1);
    expect((await 调用们(page))[0][1]).toMatchObject({ 结算金额: 25, 币种: "CNY" });
    await page.close();
    const 改 = await 开框(预);
    await 改.getByLabel("结算金额").fill("18");
    await 改.getByLabel("结算金额").blur();
    expect(await 值(改)).toBe("18");
    expect(await 话(改).count()).toBe(0);
    await 改.close();
  });
  it("外币：币种跟订单走，保存交外币", async () => {
    const page = await 开框({ ...预, 币种: "USD", 退货: 0, 金额: 30 });
    expect(await 值(page)).toBe("30");
    expect(await 话(page).innerText()).not.toContain("减退货");
    await 保存(page);
    await page.waitForFunction(() => ((window as unknown as { __填?: unknown[] }).__填 ?? []).length === 1);
    expect((await 调用们(page))[0][1]).toMatchObject({ 结算金额: 30, 币种: "USD" });
    await page.close();
  });
  it("没有默认值：框是空的，没有那句话", async () => {
    const page = await 开框(undefined);
    expect(await 值(page)).toBe("");
    expect(await 话(page).count()).toBe(0);
    await page.close();
  });
  it("390 宽：长金额和待确认退货那句不撑破弹窗", async () => {
    const page = await 开框({ 金额: 999999999999, 币种: "CNY", 订单金额: 999999999999, 退货: 0, 待确认退货: 888888888888 }, 390);
    await page.addStyleTag({ path: path.resolve("src/app/styles/05-record.css") });
    await 话(page).waitFor();
    const 溢 = await page.evaluate(() => { const m = document.querySelector(".proj-settle-modal .ant-modal") as HTMLElement; return [m.scrollWidth - m.clientWidth, document.documentElement.scrollWidth - window.innerWidth]; });
    expect(溢[0]).toBeLessThanOrEqual(0);
    expect(溢[1]).toBeLessThanOrEqual(0);
    await page.close();
  });
});
