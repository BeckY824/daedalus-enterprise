/** T-1879 「撤回已签收」的页面入口：给不给按钮只认服务端的 可撤签 / 撤签挡 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "stub", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fx", pluginData: code }));
  stub(/^next\/navigation$/, "const r={refresh(){},push(){},prefetch(){}};export const useRouter=()=>r;export const usePathname=()=>'/';export const useSearchParams=()=>new URLSearchParams();");
  stub(/\.css$/, "");
  stub(/shipment-actions$/, "export const 撤销已签收动作=async(...a)=>{(window.__调||=[]).push(['撤销已签收动作',...a]);return window.__回||{ok:true}};"
    + "const f=async()=>({ok:true});export const 撤销已发货动作=f,客户退回动作=f,改完再提动作=f,只存货动作=f,需要发货动作=f,改发货申请动作=f,再提发货动作=f,撤回发货动作=f,财务撤回放行动作=f,取消发货动作=f,请代办动作=f,填自提时间动作=f,签收动作=f,开通前已发货动作=f,退回开通前已发货动作=f,放行摆数动作=f,放行发货动作=f;");
  b.onLoad({ filter: /.*/, namespace: "fx" }, (a) => ({ contents: a.pluginData as string, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import ShipmentCard from '@/packs/finance/ui/projects/id/finance/ShipmentCard';
    import {切换视图Provider} from '@/components/ViewAsContext';
    const {批数,可撤签,撤签挡=null,看=false}=window.__景;
    const 单=(id,seq)=>({id,seq,status:'已签收',版本:'v',content:'编造货',method:'自提',可撤:false,可撤签,撤签挡,已请代办:false,可记退回:false,退回原因:null});
    const 单们=批数===2?[单('o',1),单('n',2)]:[单('n',1)];
    createRoot(document.getElementById('root')).render(<App><切换视图Provider value={看}>
      <ShipmentCard projectId='p' 数据={{单们,当前:'n',能:{},开通前:null,摆数:null,先取消才能标:false,追款人们:[],默认追款人:'',默认币:'CNY'}}/></切换视图Provider></App>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" }, plugins: [plugin] })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(景: { 批数?: number; 可撤签?: boolean; 撤签挡?: string; 看?: boolean }, 宽 = 1280) {
  const page = await browser.newPage({ viewport: { width: 宽, height: 800 } }); page.setDefaultTimeout(5000);
  await page.route("http://proj.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://proj.test/");
  await page.evaluate((v) => { (window as unknown as { __景: unknown }).__景 = v; }, { 批数: 1, 可撤签: true, ...景 });
  await page.addScriptTag({ content: bundle });
  await page.getByText("编造货").first().waitFor();
  return page;
}
const 调 = (page: Page) => page.evaluate(() => (window as unknown as { __调?: unknown[][] }).__调 ?? []);
const 撤钮 = (page: Page) => page.getByRole("button", { name: /撤回.*已签收/ });
async function 撤(page: Page, 钮名: string) {
  await page.getByRole("button", { name: 钮名, exact: true }).click();
  await page.getByLabel("撤回已签收原因").fill("编造原因");
  await page.getByRole("button", { name: "确认撤回已签收" }).click();
}

describe("撤回已签收按钮", () => {
  it("已签收的批：几批时写第几批；写了原因才能交", async () => {
    const page = await 开({ 批数: 2 });
    expect(await 撤钮(page).allInnerTexts()).toEqual(["撤回第 1 批已签收", "撤回已签收"]);
    await page.getByRole("button", { name: "撤回第 1 批已签收" }).click();
    expect(await page.getByRole("button", { name: "确认撤回已签收" }).isDisabled()).toBe(true);
    expect(await 调(page)).toEqual([]);
    await page.getByRole("button", { name: "不填了" }).click();
    await 撤(page, "撤回第 1 批已签收");
    await page.getByRole("status").getByText("回到已发货").waitFor();
    expect(await 调(page)).toEqual([["撤销已签收动作", "p", "o", "编造原因"]]);
    await page.close();
  });
  it("单上有撤签挡：钮照出，点了说那句原话，不交", async () => {
    const page = await 开({ 可撤签: false, 撤签挡: "编造的挡住原话" });
    await page.getByRole("button", { name: "撤回已签收" }).click();
    await page.getByRole("alert").getByText("编造的挡住原话").waitFor();
    expect(await page.getByTestId("shipment-reason").count()).toBe(0);
    expect(await 调(page)).toEqual([]);
    await page.close();
  });
  it.each([["看别人视角", { 看: true }], ["没权", { 可撤签: false }]])("%s：不出按钮", async (_, 景) => {
    const page = await 开({ 批数: 2, ...景 });
    expect(await 撤钮(page).count()).toBe(0);
    await page.close();
  });
  it("回执：带提示的把提示也说出来", async () => {
    const page = await 开({});
    await page.evaluate(() => { (window as unknown as { __回: unknown }).__回 = { ok: true, 提示: "编造的提示" }; });
    await 撤(page, "撤回已签收");
    await page.getByRole("status").getByText("回到已发货；编造的提示").waitFor();
    await page.close();
  });
  it("390 宽：不横滚，按钮点得到", async () => {
    const page = await 开({ 批数: 2 }, 390);
    await 撤(page, "撤回第 1 批已签收");
    await page.getByRole("status").waitFor();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await page.close();
  });
});
