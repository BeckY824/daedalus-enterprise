import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { readFileSync } from "node:fs";
import { chromium, type Browser } from "playwright";
/* 赢单日汇率录入框（1217A-203 第 2 条）：两个币种共用一个值；切换、收起清空；清空输入不退回旧值；差得多先问再收。数据都是编的 */
let browser: Browser, bundle: string;
const plugin: Plugin = { name: "order-fx-ui", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){}});");
  stub(/^\.\.\/payment-actions$|^@\/packs\/finance\/ui\/projects\/payment-actions$/, "export const 录赢单日汇率=async(...a)=>{(window.__录||=[]).push(a);return window.__录回??{ok:true}},重取赢单日汇率=async()=>{window.__重取数=(window.__重取数||0)+1;return window.__重取回??{ok:true,取到:true}};");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {OrderFxDetail} from '@/packs/finance/ui/projects/id/OrderFx';
    const 行=(c,rate)=>({currency:c,rate,day:'2000-01-05',rateDay:rate?'2000-01-05':null,source:'auto',确认人:null,确认于:null});
    window.__render=()=>createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><OrderFxDetail projectId='p1' 汇率={{行:window.__行??[行('USD',7.1),行('JPY',null)],能录:true}}/></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });
async function open(行?: unknown[]) {
  const page = await browser.newPage({ viewport: { width: 1366, height: 900 } }); page.setDefaultTimeout(5000);
  if (行) await page.addInitScript((x) => { (window as unknown as { __行: unknown }).__行 = x; }, 行);
  await page.route("http://fx.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://fx.test"); await page.addScriptTag({ content: bundle });
  await page.evaluate(() => (window as unknown as { __render: () => void }).__render());
  await page.getByTestId("order-fx").waitFor();
  return page;
}
const 框 = (page: import("playwright").Page) => page.getByLabel("赢单日汇率（1 单位外币折多少人民币）");
describe("赢单日汇率录入框", () => {
  it("窄格里「录汇率」「重取」露得全、点得到，不被单行裁掉", async () => {
    const page = await open([{ currency: "USD", rate: null, day: null, rateDay: null, source: "auto", 确认人: null, 确认于: null }]);
    for (const f of ["01-tokens", "09-board-nav", "14-cust-detail-d"]) await page.addStyleTag({ content: readFileSync(`src/app/styles/${f}.css`, "utf8") });
    for (const 宽 of [240, 340]) {
      await page.evaluate((w) => { document.getElementById("root")!.style.width = `${w}px`; }, 宽);
      for (const 名 of [/录汇率/, /重\s?取/]) {
        const 钮 = page.getByRole("button", { name: 名 });
        const 出界 = await 钮.evaluate((e) => { const r = e.getBoundingClientRect(), 格 = document.getElementById("root")!.getBoundingClientRect(), 顶 = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { 右: r.right > 格.right + 8, 点到: !!顶 && e.contains(顶) }; });
        expect(出界, `${宽} ${名}`).toEqual({ 右: false, 点到: true });
      }
    }
    await page.getByRole("button", { name: "录汇率" }).click();
    await page.getByRole("button", { name: "保存并锁定" }).waitFor();
    for (const 宽 of [240, 340]) expect(await page.evaluate((w) => { const r = document.getElementById("root")!; r.style.width = `${w}px`; const 右 = r.getBoundingClientRect().right; return [...r.querySelectorAll(".order-fx *")].filter((e) => e.getBoundingClientRect().right > 右 + 0.5).map((e) => `${e.tagName}.${e.className} 超 ${Math.round(e.getBoundingClientRect().right - 右)}`); }, 宽), `${宽} 填写框打开也不撑宽`).toEqual([]);
    await page.locator("#root").screenshot({ path: process.env.SHOT_FX || undefined });
    await page.close();
  });
  it("合同金额和「3 份合同」不连在一起：窄宽都隔开", async () => {
    const page = await browser.newPage();
    await page.setContent('<div id="格"><span class="pc-cell"><span class="num pc-amt">¥ 1,200</span><button class="pc-jump">3 份合同</button></span></div>');
    for (const f of ["src/app/styles/01-tokens.css", "src/app/(app)/projects/[id]/contract-card.css"]) await page.addStyleTag({ content: readFileSync(f, "utf8") });
    for (const 宽 of [90, 200, 600]) {
      const 隔 = await page.evaluate((w) => { document.getElementById("格")!.style.width = `${w}px`; const a = document.querySelector(".pc-amt")!.getBoundingClientRect(), b = document.querySelector(".pc-jump")!.getBoundingClientRect(); return b.left - a.right >= 8 || b.top >= a.bottom - 1; }, 宽);
      expect(隔, `${宽}`).toBe(true);
    }
    await page.close();
  });
  it("没填汇率时保存灰着，说明先填汇率；填了就不说（T-0843）", async () => {
    const page = await open();
    await page.getByTestId("order-fx-JPY").getByRole("button", { name: "录汇率" }).click();
    const 存 = page.getByRole("button", { name: "保存并锁定" });
    const 灰因 = () => 存.locator("xpath=ancestor::*[contains(@class,'why-off')]").getAttribute("aria-description");
    expect(await 存.isDisabled()).toBe(true);
    expect(await 灰因()).toBe("先填汇率，才能保存");
    await 框(page).fill("0.05");
    await expect.poll(灰因).toBeNull();
    await page.close();
  });
  it("美元填一半切到日元：框是空的；收起再开也是空的", async () => {
    const page = await open();
    await page.getByTestId("order-fx-USD").getByRole("button", { name: "确认汇率" }).click();
    await 框(page).fill("7.");
    await page.getByTestId("order-fx-USD").getByRole("button", { name: "收起" }).waitFor();
    await page.getByTestId("order-fx-JPY").getByRole("button", { name: "录汇率" }).click();
    expect(await 框(page).inputValue()).toBe("");
    await page.getByTestId("order-fx-JPY").getByRole("button", { name: "收起" }).click();
    await page.getByTestId("order-fx-JPY").getByRole("button", { name: "录汇率" }).click();
    expect(await 框(page).inputValue()).toBe("");
    await page.close();
  });
  it("清空输入不自动退回旧值；差得多先问一句，再点确认才带 确认差大", async () => {
    const page = await open();
    await page.getByTestId("order-fx-USD").getByRole("button", { name: "确认汇率" }).click();
    await 框(page).fill("9");
    await 框(page).fill("");
    expect(await 框(page).inputValue()).toBe("");
    await 框(page).fill("9");
    await page.evaluate(() => { (window as unknown as { __录回: unknown }).__录回 = { ok: false, error: "和当天中间价差得多，确认就用这个？", 需确认差大: true }; });
    await page.getByLabel("赢单日汇率原因").fill("客户合同约定");
    await page.getByRole("button", { name: "保存并锁定" }).click();
    await page.getByTestId("order-fx-ask").waitFor();
    await page.evaluate(() => { (window as unknown as { __录回: unknown }).__录回 = { ok: true }; });
    await page.getByRole("button", { name: "确认用这个" }).click();
    const 调用 = await page.evaluate(() => (window as unknown as { __录: unknown[][] }).__录);
    expect(调用).toHaveLength(2);
    expect((调用[0][3] as { 确认差大?: boolean }).确认差大).toBe(false);
    expect((调用[1][3] as { 确认差大?: boolean; 原因?: string }).确认差大).toBe(true);
    expect((调用[1][3] as { 原因?: string }).原因).toBe("客户合同约定");
    await page.close();
  });
  it("自动取到、没锁的行：框空着直接确认，提交自动值、不带原因；输入过又清空的不能存", async () => {
    const page = await open();
    await page.getByTestId("order-fx-USD").getByRole("button", { name: "确认汇率" }).click();
    await page.getByRole("button", { name: "保存并锁定" }).click();
    await page.getByTestId("order-fx-USD").getByRole("button", { name: "确认汇率" }).waitFor();
    const 调用 = await page.evaluate(() => (window as unknown as { __录: unknown[][] }).__录);
    expect(调用).toHaveLength(1);
    expect(调用[0][2]).toBe(7.1);
    expect((调用[0][3] as { 原因?: string }).原因).toBeUndefined();
    await page.getByTestId("order-fx-USD").getByRole("button", { name: "确认汇率" }).click();
    await 框(page).fill("9");
    await 框(page).fill("");
    expect(await page.getByRole("button", { name: "保存并锁定" }).isDisabled()).toBe(true);
    await page.close();
  });
  it("自动值小数超 6 位（反向报价币种）：框空着直接确认，提交的是完整值，不被框的 6 位精度截掉", async () => {
    const 长 = 0.00734567891;
    const page = await open([{ currency: "JPY", rate: 长, day: "2000-01-05", rateDay: "2000-01-05", source: "auto", 确认人: null, 确认于: null }]);
    await page.getByTestId("order-fx-JPY").getByRole("button", { name: "确认汇率" }).click();
    expect(await 框(page).inputValue()).toBe("");
    await page.getByRole("button", { name: "保存并锁定" }).click();
    await page.getByTestId("order-fx-JPY").getByRole("button", { name: "确认汇率" }).waitFor();
    const 调用 = await page.evaluate(() => (window as unknown as { __录: unknown[][] }).__录);
    expect(调用).toHaveLength(1);
    expect(调用[0][2]).toBe(长);
    expect((调用[0][3] as { 原因?: string }).原因).toBeUndefined();
    await page.close();
  });
  it("重取按钮的话跟服务端一致：还没公布才说「还没公布」；服务端说取到了就不说", async () => {
    const page = await open();
    await page.evaluate(() => { (window as unknown as { __重取回: unknown }).__重取回 = { ok: true, 取到: false }; });
    await page.getByRole("button", { name: /^重\s*取$/ }).click();
    await page.getByRole("tooltip", { name: "这个日期的汇率还没公布，晚点再取，或者直接录" }).waitFor();
    await page.evaluate(() => { (window as unknown as { __重取回: unknown }).__重取回 = { ok: false, error: "不知道这单哪天进的订单，只能手录" }; });
    await page.getByRole("button", { name: /^重\s*取$/ }).click();
    await page.getByRole("tooltip", { name: "不知道这单哪天进的订单，只能手录" }).waitFor();
    await page.evaluate(() => { (window as unknown as { __重取回: unknown }).__重取回 = { ok: true, 取到: true }; });
    await page.getByRole("button", { name: /^重\s*取$/ }).click();
    await page.getByRole("button", { name: /已取到汇率/ }).waitFor();
    expect(await page.getByRole("tooltip", { name: "这个日期的汇率还没公布，晚点再取，或者直接录" }).count()).toBe(0);
    expect(await page.evaluate(() => (window as unknown as { __重取数: number }).__重取数)).toBe(3);
    await page.close();
  });
});
