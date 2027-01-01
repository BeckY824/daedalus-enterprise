import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";
/* 填结算框里的手录汇率（1217A-223 第 2 条）：服务端带「要手录汇率」标记才出汇率 + 原因两格；填了 7.1 再切币种，汇率、原因、标记都清空，提交不带旧汇率。数据都是编的 */
let browser: Browser, bundle: string;
const plugin: Plugin = { name: "settle-formula-ui", setup(b) {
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
/*
 * 结算金额、底价可填算式（1218A T-0507）：敲「=100*1.06」失焦后框里是算出来的数，框下一行小字写原算式；保存时把原式一起交给服务端；
 * 出错各给一句人话、不存；旧写法（「5万」）不带算式；390 宽不溢出。
 */
type 填调用 = [string, { 结算金额: number; 底价?: number; 算式?: { 结算金额?: string; 底价?: string } }];
const 调用们 = (page: import("playwright").Page) => page.evaluate(() => ((window as unknown as { __填?: unknown[] }).__填 ?? []) as 填调用[]);
describe("填结算：算式", () => {
  it("敲算式失焦：框里是两位小数的数，下面一行写原算式；保存带原式", async () => {
    const page = await open();
    const 框 = page.getByLabel("结算金额");
    await 框.fill("=1,000*1.06+0.005");
    await 框.blur();
    expect(await 框.inputValue()).toBe("1,060.01");
    expect(await page.getByTestId("proj-settle-formula-amount").innerText()).toBe("算式：1,000*1.06+0.005");
    await page.getByRole("button", { name: /保\s*存/ }).click();
    await page.waitForFunction(() => ((window as unknown as { __填: unknown[] }).__填 ?? []).length === 1);
    const [[, 填]] = await 调用们(page);
    expect(填.结算金额).toBe(1060.01);
    expect(填.算式).toEqual({ 结算金额: "1,000*1.06+0.005" });
    await page.close();
  });
  it("底价也认算式；两格各带各的原式", async () => {
    const page = await open();
    await page.getByLabel("结算金额").fill("=200000*0.8");
    await page.getByLabel(/底价/).fill("＝（100000＋20000）÷2");
    await page.getByLabel(/底价/).blur();
    expect(await page.getByLabel(/底价/).inputValue()).toBe("60,000");
    await page.getByRole("button", { name: /保\s*存/ }).click();
    await page.waitForFunction(() => ((window as unknown as { __填: unknown[] }).__填 ?? []).length === 1);
    const [[, 填]] = await 调用们(page);
    expect(填).toMatchObject({ 结算金额: 160000, 底价: 60000, 算式: { 结算金额: "200000*0.8", 底价: "（100000＋20000）÷2" } });
    await page.close();
  });
  it("旧写法逐字不变：纯数字、「5万」不带算式、框下没有算式行", async () => {
    const page = await open();
    await page.getByLabel("结算金额").fill("5万");
    await page.getByLabel("结算金额").blur();
    expect(await page.getByLabel("结算金额").inputValue()).toBe("50,000");
    expect(await page.getByTestId("proj-settle-formula-amount").count()).toBe(0);
    await page.getByRole("button", { name: /保\s*存/ }).click();
    await page.waitForFunction(() => ((window as unknown as { __填: unknown[] }).__填 ?? []).length === 1);
    const [[, 填]] = await 调用们(page);
    expect(填.结算金额).toBe(50000);
    expect(填.算式).toBeUndefined();
    await page.close();
  });
  it("算式改回纯数字：原式行消失、提交不再带算式", async () => {
    const page = await open();
    await page.getByLabel("结算金额").fill("=100*2");
    await page.getByLabel("结算金额").blur();
    await page.getByTestId("proj-settle-formula-amount").waitFor();
    await page.getByLabel("结算金额").fill("300");
    await page.getByLabel("结算金额").blur();
    await page.waitForFunction(() => !document.querySelector("[data-testid='proj-settle-formula-amount']"));
    await page.getByRole("button", { name: /保\s*存/ }).click();
    await page.waitForFunction(() => ((window as unknown as { __填: unknown[] }).__填 ?? []).length === 1);
    const [[, 填]] = await 调用们(page);
    expect(填.算式).toBeUndefined();
    await page.close();
  });
  it("敲算式后用上键步进改数：算式行消失、提交不带算式、存 201", async () => {
    const page = await open();
    const 框 = page.getByLabel("结算金额");
    await 框.fill("=100*2");
    await 框.blur();
    await page.getByTestId("proj-settle-formula-amount").waitFor();
    await 框.focus();
    await page.keyboard.press("ArrowUp");
    await page.waitForFunction(() => !document.querySelector("[data-testid='proj-settle-formula-amount']"));
    expect(await 框.inputValue()).toBe("201");
    await page.getByRole("button", { name: /保\s*存/ }).click();
    await page.waitForFunction(() => ((window as unknown as { __填: unknown[] }).__填 ?? []).length === 1);
    const [[, 填]] = await 调用们(page);
    expect(填.结算金额).toBe(201);
    expect(填.算式).toBeUndefined();
    await page.close();
  });
  it("底价同样：敲算式后点步进按钮，算式行消失、不带算式", async () => {
    const page = await open();
    await page.getByLabel("结算金额").fill("500");
    const 框 = page.getByLabel(/底价/);
    await 框.fill("=100*2");
    await 框.blur();
    await page.getByTestId("proj-settle-formula-base").waitFor();
    await 框.focus();
    await page.keyboard.press("ArrowUp");
    await page.waitForFunction(() => !document.querySelector("[data-testid='proj-settle-formula-base']"));
    await page.getByRole("button", { name: /保\s*存/ }).click();
    await page.waitForFunction(() => ((window as unknown as { __填: unknown[] }).__填 ?? []).length === 1);
    const [[, 填]] = await 调用们(page);
    expect(填.底价).toBe(201);
    expect(填.算式?.底价).toBeUndefined();
    await page.close();
  });
  it("补底价弹窗同样：敲算式后上键步进，算式行消失、提交不带算式", async () => {
    const page = await open({ 状态: "已确认", 金额: 1000, 币种: "CNY", 底价: { 值: null, 币种: null, 已固定: false } });
    const 框 = page.getByRole("spinbutton", { name: /^补/ });
    await 框.fill("=100*2");
    await 框.blur();
    await page.getByTestId("proj-settle-formula-addbase").waitFor();
    await 框.focus();
    await page.keyboard.press("ArrowUp");
    await page.waitForFunction(() => !document.querySelector("[data-testid='proj-settle-formula-addbase']"));
    await page.getByRole("button", { name: /保\s*存/ }).click();
    await page.waitForFunction(() => ((window as unknown as { __补: unknown[] }).__补 ?? []).length === 1);
    const [补] = await page.evaluate(() => (window as unknown as { __补: unknown[][] }).__补);
    expect(补[1]).toBe(201);
    expect(补[3]).toBeNull();
    await page.close();
  });
  it("算式里有百分号：同一行加小字「百分号按除以 100 算」；没有就不加", async () => {
    const page = await open();
    const 框 = page.getByLabel("结算金额");
    await 框.fill("=200*5%");
    await 框.blur();
    expect(await page.getByTestId("proj-settle-formula-amount").innerText()).toBe("算式：200*5%（百分号按除以 100 算）");
    await 框.fill("=200*2");
    await 框.blur();
    expect(await page.getByTestId("proj-settle-formula-amount").innerText()).toBe("算式：200*2");
    await page.close();
  });
  it("出错各一句人话、不提交：除以 0、没写完、负数", async () => {
    const page = await open();
    const 框 = page.getByLabel("结算金额");
    for (const [写, 话] of [["=100/0", "除以了 0"], ["=100+", "没写完"], ["=5-10", "负数"]] as const) {
      await 框.fill(写);
      await 框.focus();
      await page.getByRole("tooltip").filter({ hasText: 话 }).waitFor();
    }
    await page.getByRole("button", { name: /保\s*存/ }).click();
    await page.waitForTimeout(300);
    expect((await 调用们(page)).length).toBe(0);
    await page.close();
  });
  it("390 宽：长算式不撑破弹窗", async () => {
    const page = await open();
    await page.setViewportSize({ width: 390, height: 800 });
    const 长 = "=" + Array.from({ length: 30 }, (_, i) => `${1000 + i}`).join("+");
    await page.getByLabel("结算金额").fill(长);
    await page.getByLabel("结算金额").blur();
    await page.getByTestId("proj-settle-formula-amount").waitFor();
    const 溢 = await page.evaluate(() => { const m = document.querySelector(".proj-settle-modal .ant-modal") as HTMLElement; return [m.scrollWidth - m.clientWidth, document.documentElement.scrollWidth - window.innerWidth]; });
    expect(溢[0]).toBeLessThanOrEqual(0);
    expect(溢[1]).toBeLessThanOrEqual(0);
    await page.close();
  });
});
