/**
 * T-1135 渠道余额界面：列表「余额」一格、详情三个数和提醒线。
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "bal", setup(b) {
  b.onResolve({ filter: /^next\/navigation$/ }, (a) => ({ path: a.path, namespace: "nav" }));
  b.onLoad({ filter: /.*/, namespace: "nav" }, () => ({ contents: "export const useRouter=()=>({refresh(){},push(){},replace(){}});export const usePathname=()=>'/channels';export const useSearchParams=()=>new URLSearchParams();export const useParams=()=>({});", loader: "js" }));
  b.onResolve({ filter: /^@\/packs\/channels\/ui\/actions$/ }, (a) => ({ path: a.path, namespace: "f" }));
  b.onLoad({ filter: /.*/, namespace: "f" }, () => ({ contents: "export const setChannelBalanceLine=async(...a)=>{window.calls.push(a);return window.fail?{ok:false,error:'没存上'}:{ok:true}};", loader: "js" }));
} };
const entry = `
  import React from 'react';import {createRoot} from 'react-dom/client';
  import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
  import {余额列} from '@/packs/channels/ui/balance-col';import BalanceBox from '@/packs/channels/ui/balance-box';
  window.calls=[];
  const 行=(amount,kind,day)=>({id:kind+day,amount,currency:'CNY',kind,date:new Date(1_700_020_000_000+day*86400000).toISOString()});
  const 列=余额列('CNY',<span>—</span>,(r)=>!!r.历史);
  const 格=(r,i)=><div id={'c'+i} key={i}>{列.render(null,r)}</div>;
  const q=new URLSearchParams(location.hash.slice(1));
  const 投=q.get('empty')?[行(100,'消耗',1)]:[行(50000,'充值',0),行(48200,'消耗',1)];
  createRoot(document.getElementById('root')).render(<BusinessProvider value={DEFAULT_BUSINESS}>
    {格({余额:[{币种:'CNY',合计:1800,低:true}]},0)}{格({},1)}{格({历史:true,余额:[{币种:'CNY',合计:5,低:false}]},2)}
    <div id="box"><BalanceBox channelId="a" 投入={投} 线={5000} 线币种="CNY" 能改={!q.get('ro')} 存了={()=>{}}/></div></BusinessProvider>);
`;
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: entry, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", plugins: [plugin], loader: { ".css": "empty" }, alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" } })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function open(hash = "") {
  const page = await browser.newPage(); page.setDefaultTimeout(5000); page.on("pageerror", (e) => console.error("页面报错", String(e).slice(0, 300)));
  await page.route("http://bal.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto(`http://bal.test/#${hash}`);
  await page.addScriptTag({ content: bundle });
  await page.locator("#box").waitFor();
  return page;
}

it("列表格：低的标「余额低」；没充过值、历史渠道写「—」", async () => {
  const page = await open();
  expect(await page.locator("#c0").innerText()).toMatch(/1,800[\s\S]*余额低/);
  expect(await page.locator("#c1").innerText()).toBe("—");
  expect(await page.locator("#c2").innerText()).toBe("—");
  await page.close();
});

it("详情：三个数；清空提醒线保存传 null；没存上字还在", async () => {
  const page = await open();
  const box = page.locator("#box");
  for (const s of ["充值合计", "50,000", "消耗合计", "48,200", "余额", "1,800", "提醒线"]) expect(await box.innerText()).toContain(s);
  const input = page.getByLabel("提醒线金额");
  await page.evaluate("window.fail=true");
  await input.fill("3000");
  await page.getByRole("button", { name: /保\s*存/ }).click();
  await page.getByText("没存上").first().waitFor();
  expect((await input.inputValue()).replace(/,/g, "")).toBe("3000");
  await page.evaluate("window.fail=false");
  await input.fill("");
  await page.getByRole("button", { name: /保\s*存|没/ }).click();
  await page.waitForFunction("window.calls.length===2");
  expect(await page.evaluate("window.calls[1][1]")).toBeNull();
  await page.close();
});

it("没录过充值详情里不算；没权限的人只看", async () => {
  const empty = await open("empty=1");
  expect(await empty.locator("#box").innerText()).not.toContain("充值合计");
  await empty.close();
  const ro = await open("ro=1");
  expect(await ro.locator("#box input").count()).toBe(0);
  expect(await ro.locator("#box").innerText()).toMatch(/低于[\s\S]*5,000[\s\S]*提醒/);
  await ro.close();
});
