import { 读全局样式, 读样式文件 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";
/* 发货卡、阶段名换行全显示；付款方、凭证名手机换行、电脑省略；发货日期不从中间断；岗位壳有页边距。数据全是编的 */
let browser: Browser, bundle: string;
const 长 = "编造的很长很长的收货地址与货物说明".repeat(4);
const plugin: Plugin = { name: "stubs", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},prefetch(){}});export const usePathname=()=>'/projects';export const useSearchParams=()=>new URLSearchParams(location.search);");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>};export const useLinkStatus=()=>({pending:false});");
  stub(/^\.\/shipment-actions$|^@\/packs\/finance\/ui\/projects\/id\/finance\/shipment-actions$/, "const f=async()=>({ok:true});export const 改备货状态动作=f,撤销备好动作=f,撤销已发货动作=f,撤销已签收动作=f,只存货动作=f,需要发货动作=f,改发货申请动作=f,再提发货动作=f,改完再提动作=f,撤回发货动作=f,财务撤回放行动作=f,取消发货动作=f,请代办动作=f,填自提时间动作=f,签收动作=f,开通前已发货动作=f,退回开通前已发货动作=f,客户退回动作=f,放行摆数动作=f,放行发货动作=f;");
  stub(/^\.\/PostPassword$|^@\/packs\/finance\/ui\/shipping\/PostPassword$/, "export default function P(){return null}");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';
    import ShipmentCard from '@/packs/finance/ui/projects/id/finance/ShipmentCard';
    import PostShell from '@/packs/finance/ui/shipping/PostShell';
    const 长=${JSON.stringify(长)};
    const 单={id:'s1',seq:1,status:'待放行',method:'叫车',expectedDay:'2000-01-01',content:长,receiverName:'收货甲',receiverPhone:'13800000009',address:长,已请代办:true};
    const 数={单们:[单],当前:'s1',能:{},开通前:null,摆数:null,先取消才能标:false};
    const 景={发货:<ShipmentCard projectId='p1' 数据={数}/>,岗:<PostShell 名='岗位甲'><div className='wmod-page'><h1>发货待办</h1></div></PostShell>,
      行:<div><div className='stg-head'><span className='stg-name'>{长}</span><span className='stg-facts'><span className='stg-fact'>¥ 100</span></span></div>
        <div className='proj-one pay-receipt muted'>付款方 {长}</div><ul className='pf-list'><li className='pf-item'><a className='pf-name' href='#'>{长}.pdf</a></li></ul></div>};
    window.__开=名=>createRoot(document.getElementById('root')).render(<ConfigProvider><App>{景[名]}</App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 样 = () => 读全局样式() + ["../../../../packs/finance/ui/projects/id/finance/finance.css", "../../../../packs/finance/ui/projects/id/finance/shipment.css", "../../../../packs/finance/ui/projects/id/finance/StageCard.css", "proof-card.css"].map(f => 读样式文件(`(app)/projects/[id]/${f}`)).join("");
async function 开(景: string, width: number, 宽?: number) {
  const page = await browser.newPage({ viewport: { width, height: 844 } }); page.setDefaultTimeout(5000);
  await page.setContent(`<meta charset='utf-8'><body style='margin:0'><div id='root'${宽 ? ` style='width:${宽}px'` : ""}></div>`);
  await page.addStyleTag({ content: 样() });
  await page.addScriptTag({ content: bundle });
  await page.evaluate(n => (window as unknown as { __开: (x: string) => void }).__开(n), 景);
  await page.locator("#root *").first().waitFor();
  return page;
}
/** 每个元素：是否有被省略掉的字 */
const 省了 = async (景: string, width: number, 们: string) => {
  const page = await 开(景, width, width > 767 ? 360 : undefined);
  await page.locator(们).first().waitFor();
  const r = await page.locator(们).evaluateAll(els => els.map(e => e.scrollWidth > e.clientWidth + 1));
  await page.close();
  return r;
};

it("发货、收货两行手机 390 和电脑窄栏都换行全显示", async () => {
  const 行 = "[data-testid=shipment-current] .ship-line:not(.ship-head)";
  expect(await 省了("发货", 390, 行)).toEqual([false, false]);
  expect(await 省了("发货", 1440, 行)).toEqual([false, false]);
}, 30_000);

it("付款阶段名两种宽度都全显示；付款方、凭证文件名 390 全显示，1440 照旧省略", async () => {
  const 们 = ".stg-name, .pay-receipt, .pf-name";
  expect(await 省了("行", 390, 们)).toEqual([false, false, false]);
  expect(await 省了("行", 1440, 们)).toEqual([false, true, true]);
}, 30_000);

it("窄栏里预计日期不从中间断行", async () => {
  const page = await 开("发货", 1440, 360);
  await page.locator(".ship-head").waitFor();
  const 断 = await page.evaluate(() => {
    const 头 = document.querySelector(".ship-head")!, 走 = document.createTreeWalker(头, NodeFilter.SHOW_TEXT);
    let n: Node | null; while ((n = 走.nextNode()) && !n.textContent!.includes("2000-01-01"));
    const r = document.createRange(); r.selectNodeContents(n!);
    const 坏: number[] = [];
    for (let w = 120; w <= 420; w += 2) { document.getElementById("root")!.style.width = `${w}px`; if (r.getClientRects().length > 1) 坏.push(w); }
    return 坏;
  });
  expect(断).toEqual([]);
  await page.close();
}, 30_000);

it.each([[390, "12px", "14px"], [1440, "26px", "22px"]])("岗位账号的壳在 %i 宽有页边距，和别的页同一个令牌", async (width, 左右, 上) => {
  const page = await 开("岗", width);
  const 壳 = page.getByTestId("post-shell");
  await 壳.waitFor();
  expect(await 壳.evaluate(e => { const s = getComputedStyle(e); return [s.paddingLeft, s.paddingRight, s.paddingTop]; })).toEqual([左右, 左右, 上]);
  await page.close();
}, 30_000);
