/**
 * T-0553 客户星标页面件：星列（先变再存、存失败退回）、列头排前、只看星标、下一步时间列、手机卡片点星不进客户页、切换视图点不动。
 * 真 DataList + 全局样式；时刻用固定墙钟。
 */
import { 读全局样式 } from "./css-read";
import { beforeAll, afterAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";

let browser: Browser; let bundle: string;
const plugin: Plugin = { name: "star-page", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/link$/, "import React from 'react';export default function L({href,prefetch,...p}){return <a href={href} {...p}/>}");
  stub(/^next\/navigation$/, "export const useRouter=()=>({push(u){window.__pushed=u},refresh(){},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);");
  stub(/^@\/app\/\(app\)\/demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
  b.onLoad({ filter: /.*/, namespace: "stub" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import DataList from '@/components/DataList';
    import {切换视图Provider} from '@/components/ViewAsContext';
    import {星列,下一步列,下一步附,只看星标钮,没星标话} from '@/app/(app)/customers/CustomerStarColumn';
    const 行=[
      {id:'a',name:'示例客户甲',星:false,下一步:{projectId:'p1',at:null,墙钟:null,能改:true}},
      {id:'b',name:'示例客户乙',星:true,下一步:null},
    ];
    const 切=async(id,要)=>{(window.__调||=[]).push([id,要]);await new Promise(r=>{window.__放=r});return window.__不行?{ok:false,error:'这位客户已经不在了'}:{ok:true,收藏了:要}};
    const 存=async(id,墙)=>{window.__存=[id,墙];return {ok:true}};
    window.__画=(视图,排前=false)=>createRoot(document.getElementById('root')).render(<App><切换视图Provider value={视图}>
      <只看星标钮 开={false} 换={(v)=>{window.__只看=v}}/>
      <DataList 页="m-star" 列={[星列({切,排前,换排:(v)=>{window.__排=v}}),{title:'客户',key:'name',dataIndex:'name',width:200,常驻:true,fixed:'left',render:(v,r)=><a href={'/customers/'+r.id}>{v}</a>},...下一步列(true,存)]}
        行={行} 空库={false} 空态={{title:'空'}} 行链接={(r)=>'/customers/'+r.id} 手机卡={{前:'star',名:'name',附:下一步附(true)}}/>
      <没星标话 名="客户" keyword=""/>
    </切换视图Provider></App>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" });
  bundle = r.outputFiles[0].text; browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(宽: number, 视图 = false) {
  const page = await browser.newPage({ viewport: { width: 宽, height: 800 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://star.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><style>body{margin:0}</style><div id='root' style='padding:0 12px'></div>" }));
  await page.goto("http://star.test/");
  await page.addStyleTag({ content: 读全局样式() });
  await page.addScriptTag({ content: bundle });
  await page.evaluate((v) => (window as unknown as { __画: (v: boolean) => void }).__画(v), 视图);
  await page.locator(".ant-table, .dl-cards").first().waitFor();
  return { page, errors };
}
const 读 = <T,>(page: import("playwright").Page, k: string) => page.evaluate((x) => (window as unknown as Record<string, unknown>)[x], k) as Promise<T>;
const 放 = (page: import("playwright").Page) => page.evaluate(() => (window as unknown as { __放: () => void }).__放());

it("电脑：星先变再存，存失败退回并说原因；列头、只看星标、下一步时间、空状态", async () => {
  const { page, errors } = await 开(1280);
  try {
    const 甲 = page.locator("tr[data-row-key=a]");
    await 甲.getByRole("button", { name: "点亮星标" }).click();
    await 甲.getByRole("button", { name: "取消星标" }).waitFor(); // 回话还没到，星已经亮了
    await 放(page);
    expect(await 读(page, "__调")).toEqual([["a", true]]);
    await page.evaluate(() => { (window as unknown as { __不行: boolean }).__不行 = true; });
    await page.locator("tr[data-row-key=b]").getByRole("button", { name: "取消星标" }).click();
    await 放(page);
    await page.getByRole("alert").filter({ hasText: "这位客户已经不在了" }).waitFor();
    expect(await page.locator("tr[data-row-key=b]").getByRole("button", { name: "取消星标" }).count()).toBe(1);
    await page.getByRole("button", { name: "星标排前" }).click();
    expect(await 读(page, "__排")).toBe(true);
    await page.getByRole("button", { name: "只看星标" }).click();
    expect(await 读(page, "__只看")).toBe(true);
    expect(await 甲.getByRole("button", { name: "改下一步时间" }).innerText()).toBe("没排下一步");
    expect(await page.locator("tr[data-row-key=b]").getByRole("button", { name: "改下一步时间" }).count()).toBe(0);
    await 甲.getByRole("button", { name: "改下一步时间" }).click();
    await page.locator(".ant-picker-dropdown").waitFor();
    await page.locator(".ant-picker-dropdown .ant-picker-time-panel").first().click();
    expect(await 读(page, "__pushed")).toBeUndefined();
    expect(await page.getByText("还没有点过星标的客户").count()).toBe(1);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("390 宽：卡片上点星不进客户页，触控区 44；点卡别处照旧进详情", async () => {
  const { page, errors } = await 开(390);
  try {
    const 星 = page.locator(".dl-card[data-row-key=a]").getByRole("button", { name: "点亮星标" });
    const 框 = (await 星.boundingBox())!;
    expect(Math.min(框.width, 框.height)).toBeGreaterThanOrEqual(44);
    await 星.click();
    await 放(page);
    expect(await 读(page, "__调")).toEqual([["a", true]]);
    expect(await 读(page, "__pushed")).toBeUndefined();
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("390 宽：只看星标时卡片显示下一步时间，点它改时间、不进客户页", async () => {
  const { page, errors } = await 开(390);
  try {
    const 钮 = page.locator(".dl-card[data-row-key=a]").getByRole("button", { name: "改下一步时间" });
    expect(await 钮.innerText()).toBe("没排下一步");
    await 钮.click();
    await page.locator(".ant-picker-dropdown").waitFor();
    expect(await 读(page, "__pushed")).toBeUndefined();
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("切换视图：星看得到、点不动，点在星上也不进客户页", async () => {
  const { page, errors } = await 开(390, true);
  try {
    const 星 = page.locator(".dl-card[data-row-key=b]").getByRole("button", { name: "取消星标" });
    expect(await 星.isDisabled()).toBe(true);
    await 星.click({ force: true });
    expect(await 读(page, "__调")).toBeUndefined();
    expect(await 读(page, "__pushed")).toBeUndefined();
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("没有勾选列：表头那颗星和行里的星上下对齐、不出格子，排前时也一样", async () => {
  const { page } = await 开(1280);
  try {
    for (const 排前 of [false, true]) {
      await page.evaluate((v) => { document.getElementById("root")!.outerHTML = "<div id='root' style='padding:0 12px'></div>"; (window as unknown as { __画: (a: boolean, b: boolean) => void }).__画(false, v); }, 排前);
      await page.locator("tr[data-row-key=a]").waitFor();
      const 量 = await page.evaluate(() => { const 格 = document.querySelector("td.cust-star-col")!; const 左 = (e: Element) => e.getBoundingClientRect().left; const 钮 = 格.querySelector("button")!.getBoundingClientRect();
        return { 差: Math.abs(左(document.querySelector("th.cust-star-col svg")!) - 左(格.querySelector("svg")!)), 露: 格.getBoundingClientRect().right - 钮.right }; });
      expect(量.差).toBeLessThanOrEqual(1); expect(量.露).toBeGreaterThanOrEqual(0);
    }
  } finally { await page.close(); }
});
