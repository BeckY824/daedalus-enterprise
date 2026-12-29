import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { readFileSync } from "node:fs";
import { chromium, type Browser } from "playwright";
/* 总第 2 份 2-一-2b（T-0240）：零值漏斗层的柱宽严格为 0（不画最小可见的实心胶囊）；有值的层仍有宽；
   2-一-1：按主渠道看时看板的渠道数 / TOP5 按主渠道，漏斗链接仍带名下全部子渠道 */
let browser: Browser, bundle: string;
const plugin: Plugin = { name: "chan-zero-bar", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import ChannelDash from '@/app/(app)/channels/ChannelDash';
    const 空={线索:0,已判定:0,有效:0,商机:0,订单:0,成交:[],投入:[],起线索:0,起有效:0,起转商机:0,起有效转商机:0};
    const 实={...空,线索:10,已判定:5,有效:0,起线索:10};
    const 渠道们=['c0','c1','c2'].map((id,i)=>({id,name:'渠道'+id,attr:null,channelOwnerName:'—',投入数:1,mainId:i<2?'m1':'m2',platform:null}));
    const 份=Object.fromEntries(渠道们.map((c)=>[c.id,实]));
    const 底数={本月:份,本季:份,全部:份};
    const 主们=[{id:'m1',name:'主一',allowSub:true,selfDev:false,category:null,active:true,sort:0},{id:'m2',name:'主二',allowSub:true,selfDev:false,category:null,active:true,sort:1}];
    createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App>
      <ChannelDash 渠道们={渠道们} 底数={底数} 主渠道们={主们} 按主看={window.__主===1} 筛了负责人={false} 能录={false} 看详情={()=>{}}/>
    </App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

/* globals.css 只剩 @import（UI-00 拆分）：addStyleTag 的 path 方式取不到子文件，样式全丢、柱成了 inline 的 0 宽；
   这里按 @import 顺序把子文件拼成一段内联 */
function 全部样式() {
  const 入口 = path.resolve("src/app/globals.css");
  return [...readFileSync(入口, "utf8").matchAll(/@import\s+"(\.\/[^"]+)"/g)].map((m) => readFileSync(path.resolve(path.dirname(入口), m[1]), "utf8")).join("\n");
}

async function open(主: 0 | 1) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://dash.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root' style='width:1172px;padding:0 24px;margin-left:220px'></div>" }));
  await page.goto("http://dash.test"); await page.addStyleTag({ content: 全部样式() });
  await page.evaluate((x) => { (window as unknown as { __主: number }).__主 = x; }, 主);
  await page.addScriptTag({ content: bundle });
  await page.locator(".chan-dash-fun").waitFor();
  return { page, errors };
}

it("商机 0 / 订单 0 的漏斗层柱宽严格为 0，总线索有宽", async () => {
  const { page, errors } = await open(0);
  try {
    const 宽 = await page.locator(".chan-dash-fun-bar").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().width));
    expect(宽.length).toBe(3);
    expect(宽[0]).toBeGreaterThan(0);
    expect(宽[1]).toBe(0);
    expect(宽[2]).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("按主渠道：渠道数 = 主渠道数，TOP5 一个主渠道一行，漏斗总线索仍带全部 3 个子渠道", async () => {
  const { page, errors } = await open(1);
  try {
    expect(await page.locator(".chan-dash-hint").innerText()).toMatch(/按全部 2 个主渠道算/);
    const 榜 = await page.getByTestId("chan-dash-top").locator("li").evaluateAll((els) => els.map((e) => (e as HTMLElement).innerText.replace(/\s+/g, " ")));
    expect(榜.length).toBe(2);
    expect(榜[0]).toContain("主一");
    expect(榜[0]).toContain("20");
    expect(await page.getByTestId("chan-dash-top").locator("li button").count()).toBe(0);
    const href = await page.locator(".chan-dash-fun a.chan-dash-fun-link").first().getAttribute("href");
    expect(new URL(href!, "http://x").searchParams.get("channelIds")).toBe("c0,c1,c2");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
