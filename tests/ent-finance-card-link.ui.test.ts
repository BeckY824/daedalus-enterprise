import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";
/* 财务提醒点开落到那张卡：?card=（服务端跳转丢了锚点时只剩它）、同一条再点；卡不在时说一句、只说一次。数据全是编的 */
let browser: Browser, bundle: string;
const plugin: Plugin = { name: "card-link-boundaries", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},prefetch(){}});export const usePathname=()=>'/projects';export const useSearchParams=()=>new URLSearchParams(location.search);");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>};export const useLinkStatus=()=>({pending:false});");
  stub(/^\.\/shipment-actions$|^@\/packs\/finance\/ui\/projects\/id\/finance\/shipment-actions$/, "const f=async()=>({ok:true});export const 改备货状态动作=f,撤销备好动作=f,撤销已发货动作=f,撤销已签收动作=f,只存货动作=f,需要发货动作=f,改发货申请动作=f,再提发货动作=f,改完再提动作=f,撤回发货动作=f,财务撤回放行动作=f,取消发货动作=f,请代办动作=f,填自提时间动作=f,签收动作=f,开通前已发货动作=f,退回开通前已发货动作=f,客户退回动作=f,放行摆数动作=f,放行发货动作=f;");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import ShipmentCard from '@/packs/finance/ui/projects/id/finance/ShipmentCard';
    import CardMissing from '@/packs/finance/ui/projects/id/finance/CardMissing';
    const 数={单们:[],当前:null,能:{提:true},开通前:null,摆数:null,先取消才能标:false};
    function 晚到(){const [在,set]=useState(false);window.__到=()=>set(true);return <CardMissing projectId='p1' 在={{发货:在,建议成交价:true}}/>}
    const 景={发货:()=><ShipmentCard projectId='p1' 数据={数}/>,缺:()=><CardMissing projectId='p1' 在={{发货:false,建议成交价:false}}/>,有:()=><CardMissing projectId='p1' 在={{发货:true,建议成交价:true}}/>,晚到};
    window.__开=名=>{const C=景[名];createRoot(document.getElementById('root')).render(<App><C/></App>)};
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(景: string, 尾: string) {
  const page = await browser.newPage(); page.setDefaultTimeout(5000);
  await page.route("http://card.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><body style='margin:0'><div style='height:1500px'></div><div id='root'></div><div style='height:2000px'></div>" }));
  await page.goto(`http://card.test/${尾}`);
  await page.addScriptTag({ content: bundle });
  await page.evaluate(n => (window as unknown as { __开: (x: string) => void }).__开(n), 景);
  return page;
}
const 点 = (page: import("playwright").Page, 到: string) => page.evaluate(d => window.dispatchEvent(new CustomEvent("dl:link-focus", { detail: d })), 到);

it.each(["?card=project-shipment", "#project-shipment"])("发货卡：%s 进来滚过去并亮；同一条再点再滚再亮", async (尾) => {
  const page = await 开("发货", 尾);
  const 亮 = () => page.evaluate(() => !!document.getElementById("project-shipment")?.hasAttribute("data-flash"));
  const 顶 = () => page.evaluate(() => Math.round(document.getElementById("project-shipment")!.getBoundingClientRect().top));
  await expect.poll(亮).toBe(true);
  await expect.poll(顶, { timeout: 4000 }).toBe(0);
  await page.waitForTimeout(1700);
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect.poll(亮).toBe(false);
  await 点(page, `/${尾}`);
  await expect.poll(亮).toBe(true);
  await expect.poll(顶, { timeout: 4000 }).toBe(0);
  await page.close();
}, 30_000);

it.each([["project-shipment", "发货信息这里看不到"], ["project-price", "参考底价这里看不到"]])("%s 的卡不在：说一句，再点不重复", async (卡, 话) => {
  const page = await 开("缺", `?card=${卡}`);
  await page.getByText(话).waitFor();
  await 点(page, `/?card=${卡}`);
  await page.waitForTimeout(2000);
  expect(await page.getByText(话).count()).toBe(1);
  await page.close();
}, 30_000);

it("卡在、或稍后才到的，不提示", async () => {
  for (const 景 of ["有", "晚到"]) {
    const page = await 开(景, "?card=project-shipment");
    if (景 === "晚到") { await page.waitForTimeout(300); await page.evaluate(() => (window as unknown as { __到: () => void }).__到()); }
    await page.waitForTimeout(2500);
    expect(await page.locator(".ant-message-notice").count(), 景).toBe(0);
    await page.close();
  }
}, 30_000);
