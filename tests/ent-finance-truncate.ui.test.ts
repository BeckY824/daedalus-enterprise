/** 发货卡到车备注、回款行确认时刻：放不下换行，不许省略号截掉 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "stub", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fx", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},prefetch(){}});export const usePathname=()=>'/';export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>};export const useLinkStatus=()=>({pending:false});");
  stub(/\.css$/, "");
  stub(/^\.\/shipment-actions$|^@\/packs\/finance\/ui\/projects\/id\/finance\/shipment-actions$/, "const f=async()=>({ok:true});export const 改备货状态动作=f,撤销备好动作=f,撤销已发货动作=f,撤销已签收动作=f,只存货动作=f,需要发货动作=f,改发货申请动作=f,再提发货动作=f,改完再提动作=f,撤回发货动作=f,财务撤回放行动作=f,取消发货动作=f,请代办动作=f,填自提时间动作=f,签收动作=f,开通前已发货动作=f,退回开通前已发货动作=f,客户退回动作=f,放行摆数动作=f,放行发货动作=f;");
  b.onLoad({ filter: /.*/, namespace: "fx" }, (a) => ({ contents: a.pluginData as string, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import ShipmentCard from '@/packs/finance/ui/projects/id/finance/ShipmentCard';
    const 单={id:'s',版本:'v',seq:1,status:'已安排',method:'自提',pickupAt:'下午三点',trackingNo:null,arrangeNote:'编造备注很长'.repeat(8),content:'货',追款人:null};
    createRoot(document.getElementById('root')).render(<App><ShipmentCard projectId='p' 数据={{退回话:'已退回：'+'x'.repeat(300),单们:[单],当前:'s',能:{},开通前:null,摆数:null,先取消才能标:false}}/></App>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 放得下 = (e: Element) => e.scrollWidth <= e.clientWidth;

it("390 发货卡：到车那行的备注看得全", async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 800 } }); page.setDefaultTimeout(5000);
  await page.setContent("<meta charset='utf-8'><div id='root'></div>");
  await page.addStyleTag({ path: "src/packs/finance/ui/projects/id/finance/shipment.css" });
  await page.addScriptTag({ content: bundle });
  expect(await page.getByText(/^到车：/).evaluate(放得下)).toBe(true);
  expect(await page.getByText(/^已退回：/).evaluate(放得下)).toBe(true);
  await page.close();
});

it("回款行：确认日期和时刻看得全", async () => {
  const page = await browser.newPage(); page.setDefaultTimeout(5000);
  await page.setContent("<meta charset='utf-8'><div style='width:160px'><div class='pp'><span class='pp-ok'>财务已确认 · 编造确认人 · 某月某日 下午三点四十分</span></div></div>");
  await page.addStyleTag({ path: "src/app/(app)/projects/[id]/proof-card.css" });
  expect(await page.locator(".pp-ok").evaluate(放得下)).toBe(true);
  await page.close();
});
