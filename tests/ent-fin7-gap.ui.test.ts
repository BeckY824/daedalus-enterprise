import { 读全局样式, 读样式文件 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";
/* 岗位壳「改密码」和姓名左对齐；手机筛选条里没在用的「重置」不占一行；放行框「已收」不和金额拆两行。数据全是编的 */
let browser: Browser, bundle: string;
const plugin: Plugin = { name: "stubs", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/dynamic$/, "export default function d(){return ()=>null}");
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){}});export const usePathname=()=>'/';export const useSearchParams=()=>new URLSearchParams();");
  stub(/shipment-actions$/, "const f=async()=>({ok:true});export const 改备货状态动作=f,撤销备好动作=f,撤销已发货动作=f,撤销已签收动作=f,改完再提动作=f,财务撤回放行动作=f,客户退回动作=f;export const 放行摆数动作=async()=>null;export const 放行发货动作=async()=>({ok:true});");
  stub(/\.css$/, "");
  stub(/retry-lazy$/, "export const 可重试=f=>f();export const 没取到=()=>null;");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {Input,ConfigProvider} from 'antd';
    import PostShell from '@/packs/finance/ui/shipping/PostShell';
    import ResetFilters from '@/components/ResetFilters';
    import R from '@/packs/finance/ui/projects/id/finance/ShipRelease';
    const 币={币种:'CNY',合同总额:12880000,已收:3864000,发货前应收:9016000,还差:5152000};
    const 景={放:<R projectId='p' 单={{id:'s',版本:'v'}} 数={{平台单:false,款齐:false,不自动判:null,提示:null,追加款欠:[],按币:[币]}} 追款人们={[]} 默认追款人='u' 默认币='CNY'/>,岗:<PostShell 名='岗位甲'><h1>发货待办</h1></PostShell>,
      条:<div><div className='list-bar'><Input className='fp-search'/><ResetFilters 显示={false}/><span className='list-bar-gap'/></div><div id='下'>卡片</div></div>,
      条筛:<div><div className='list-bar'><Input className='fp-search'/><ResetFilters 显示={true}/><span className='list-bar-gap'/></div></div>};
    window.__开=名=>createRoot(document.getElementById('root')).render(<ConfigProvider>{景[名]}</ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(景: string, width: number) {
  const page = await browser.newPage({ viewport: { width, height: 844 } }); page.setDefaultTimeout(5000);
  await page.setContent("<meta charset='utf-8'><body style='margin:0'><div id='root'></div>");
  await page.addStyleTag({ content: 读全局样式() + 读样式文件("../packs/finance/ui/projects/id/finance/shipment.css") });
  await page.addScriptTag({ content: bundle });
  await page.evaluate(n => (window as unknown as { __开: (x: string) => void }).__开(n), 景);
  await page.locator("#root *").first().waitFor();
  return page;
}

it("岗位壳「改密码」的字和上面的姓名左对齐", async () => {
  for (const width of [390, 1440]) {
    const page = await 开("岗", width);
    const 名 = await page.locator(".post-shell > p").evaluate(e => e.getBoundingClientRect().left);
    const 字 = await page.getByTestId("post-password-open").locator("span").evaluate(e => e.getBoundingClientRect().left);
    expect(字 - 名, `${width}`).toBeCloseTo(0, 0);
    await page.close();
  }
}, 30_000);

it("手机 390 没筛时「重置」不占行，筛了才出来", async () => {
  const page = await 开("条", 390);
  const 底 = await page.locator(".fp-search").evaluate(e => e.getBoundingClientRect().bottom);
  const 下 = await page.locator("#下").evaluate(e => e.getBoundingClientRect().top);
  expect(下 - 底).toBeLessThanOrEqual(8);
  await page.close();
  const 筛 = await 开("条筛", 390);
  expect(await 筛.locator(".list-reset").isVisible()).toBe(true);
  await 筛.close();
}, 30_000);

it("放行框窄屏换行时，名目和它的金额在同一行", async () => {
  const page = await 开("放", 390);
  await page.locator("#root").evaluate(e => { e.style.width = "258px"; });
  const 拆了 = await page.getByTestId("ship-release-money").evaluate(line => {
    const 字: { c: string; top: number }[] = [];
    const 走 = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
    let n: Node | null; while ((n = 走.nextNode())) for (let i = 0; i < n.textContent!.length; i++) {
      const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + 1);
      字.push({ c: n.textContent![i], top: r.getBoundingClientRect().top });
    }
    return 字.map(x => x.c).join("").split("·").reduce<{ 起: number; 出: string[] }>((a, 段) => {
      const 们 = 字.slice(a.起, a.起 + 段.length).filter(x => x.c.trim());
      if (Math.max(...们.map(x => x.top)) - Math.min(...们.map(x => x.top)) > 8) a.出.push(段.trim());
      return { 起: a.起 + 段.length + 1, 出: a.出 };
    }, { 起: 0, 出: [] }).出;
  });
  expect(拆了).toEqual([]);
  await page.close();
}, 30_000);
