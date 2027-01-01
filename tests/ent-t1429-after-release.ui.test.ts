/** T-1429 发货卡页面：放行后「改」只给收货三格；「撤回放行」只认服务端的 能.财务撤回，原因必填 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, bundle: string;
const 名们 = ["撤销已发货动作", "撤销已签收动作", "客户退回动作", "撤销备好动作", "货已备好动作", "安排发车动作", "只存货动作", "需要发货动作", "改发货申请动作", "再提发货动作", "改完再提动作", "撤回发货动作", "财务撤回放行动作", "取消发货动作", "请代办动作", "填自提时间动作", "签收动作", "开通前已发货动作", "退回开通前已发货动作", "放行摆数动作", "放行发货动作", "点已发货动作"];
const plugin: Plugin = { name: "stub", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fx", pluginData: code }));
  stub(/^next\/navigation$/, "const r={refresh(){},push(){},prefetch(){}};export const useRouter=()=>r;export const usePathname=()=>'/';export const useSearchParams=()=>new URLSearchParams();");
  stub(/\.css$/, "");
  stub(/shipment-actions$/, 名们.map((n) => `export const ${n}=async(...a)=>{(window.__调||=[]).push(['${n}',...a]);return {ok:true}};`).join(""));
  b.onLoad({ filter: /.*/, namespace: "fx" }, (a) => ({ contents: a.pluginData as string, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import ShipmentCard from '@/packs/finance/ui/projects/id/finance/ShipmentCard';
    const {status,能,撤回人}=window.__景;
    const 单={id:'n',seq:1,status,版本:'v',content:'编造货',method:'叫车',expectedDay:null,address:'编造旧地址',receiverName:'收货甲',receiverPhone:'13900000001',withdrawReason:撤回人?'编造原因':null,撤回人,已请代办:false,可撤:false,可记退回:false,退回原因:null};
    createRoot(document.getElementById('root')).render(<App><ShipmentCard projectId='p' 数据={{单们:[单],当前:'n',能,开通前:null,摆数:null,先取消才能标:false,追款人们:[],默认追款人:'',默认币:'CNY'}}/></App>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" }, plugins: [plugin] })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(status: string, 能: Record<string, boolean>, 撤回人: string | null = null) {
  const page = await browser.newPage({ viewport: { width: 375, height: 800 } }); page.setDefaultTimeout(5000);
  await page.route("http://proj.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://proj.test/");
  await page.evaluate((v) => { (window as unknown as { __景: unknown }).__景 = v; }, { status, 能, 撤回人 });
  await page.addScriptTag({ content: bundle });
  await page.getByText(/编造货/).first().waitFor();
  return page;
}
const 调 = (page: Page) => page.evaluate(() => (window as unknown as { __调?: unknown[][] }).__调 ?? []);

describe.each(["已放行", "已安排"])("%s 时点「改」", (status) => {
  it("只有收货三格能填；存了带回原货、原方式，回执说发运会收到", async () => {
    const page = await 开(status, { 改: true });
    await page.getByRole("button", { name: "改", exact: true }).click();
    const 表 = page.getByTestId("shipment-form");
    await 表.getByText("已放行，只能改收货信息").waitFor();
    expect(await 表.locator("input, textarea").evaluateAll((es) => es.map((e) => e.getAttribute("aria-label")))).toEqual(["收货地址", "收货人", "收货电话"]);
    await 表.getByText("发货：编造货").waitFor();
    await page.getByLabel("收货地址").fill("编造新地址");
    await 表.getByRole("button", { name: /保\s*存/ }).click();
    await page.getByText("收货信息已改，发运会收到通知").waitFor();
    expect((await 调(page))[0]).toEqual(["改发货申请动作", "p", "n", expect.objectContaining({ content: "编造货", method: "叫车", expectedDay: "", address: "编造新地址" })]);
    await page.close();
  });
});

describe("撤回放行", () => {
  it("服务端说不能：不出按钮", async () => {
    const page = await 开("已放行", { 改: true });
    expect(await page.getByRole("button", { name: "撤回放行" }).count()).toBe(0);
    await page.close();
  });
  it("没写原因点不下去；写了调财务那个动作", async () => {
    const page = await 开("已安排", { 财务撤回: true });
    await page.getByRole("button", { name: "撤回放行" }).click();
    const 确认 = page.getByRole("button", { name: "确认撤回放行" });
    expect(await 确认.isDisabled()).toBe(true);
    await page.getByLabel("撤回放行原因").fill("编造原因");
    await 确认.click();
    await page.waitForTimeout(300);
    expect(await 调(page)).toEqual([["财务撤回放行动作", "p", "n", "编造原因"]]);
    await page.close();
  });
  it("撤回以后卡上有原因和人", async () => {
    const page = await 开("已备好", {}, "测试财务甲");
    await page.getByText("撤回原因：编造原因（测试财务甲）").waitFor();
    await page.close();
  });
});
