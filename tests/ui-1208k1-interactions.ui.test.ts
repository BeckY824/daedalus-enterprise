/**
 * UI 1208-k1 交互专项：通知抽屉 Esc 收起、渠道抽屉里「录一笔投入」按 Esc 只收表单（抽屉留着）、浮层 tooltip 底不透明。
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import { 补全动作桩 } from "./helpers/action-stubs";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "k1", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/^\.\/actions$/, `const f=async()=>({ok:true,id:'x'});
    export const addChannelInvest=f,deleteChannelInvest=f;
    export const listChannelInvests=async()=>({ok:true,能录:true,rows:[]});`);
  stub(/notice-actions$/, 补全动作桩("src/app/(app)/notice-actions.ts", `export const 读我的通知=async()=>({行们:[],未读:0}),读未读通知数=async()=>0,读通知动静=async()=>({未读:0,最新:0}),标已读=async()=>0,全部标已读=async()=>0,驳回恢复申请=async()=>({ok:true});`));
  stub(/^\.\/giveup-actions$/, 补全动作桩("src/app/(app)/projects/[id]/giveup-actions.ts", "export const 放弃线索Action=async()=>({ok:true});"));
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider,Tooltip,Button} from 'antd';
    import zhCN from 'antd/locale/zh_CN';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';import {我Provider} from '@/lib/me-client';
    import ChannelDrawer from '@/app/(app)/channels/ChannelDrawer';
    import NoticeBell from '@/components/NoticeBell';
    const 统={关联线索:3,有效线索:3,已判定:3,关联商机:1,关联订单:0,关联项目:3,累计成交:[],当前投入:[],产出比:null,产出比说明:'还没录投入',累计运营天数:3,线索转商机:{分子:1,分母:3,比例:1/3},商机转订单:{分子:0,分母:0,比例:null}};
    const 行={id:'c1',name:'渠道一',phone:null,remark:null,active:true,attr:'公域引流',platform:'渠道一',mainId:null,strategies:[],endDate:null,createdAt:'2000-10-01T00:00:00.000Z',updatedAt:'2000-10-01T00:00:00.000Z',createdByName:'QA',channelOwnerId:'me',channelOwnerName:'小王',统计:统,客户数:0,投入数:0,项目数:0};
    const 壳=(x)=>createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}><我Provider value={{id:'me',name:'小王'}}>{x}</我Provider></BusinessProvider></App></ConfigProvider>);
    window.__画=(k)=>{
      if(k==='drawer') 壳(<ChannelDrawer row={行} 不问归属={true} 先录 onClose={()=>{window.__关了=true}} />);
      if(k==='bell') 壳(<NoticeBell 初始未读={0} />);
      if(k==='tip') 壳(<div style={{padding:80}}><Tooltip open title="浅色提示一句话"><Button>进公海 ?</Button></Tooltip></div>);
    };
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 打开(k: string): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://k1.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://k1.test/x");
  await page.addStyleTag({ content: 读全局样式() });
  await page.addScriptTag({ content: bundle });
  await page.evaluate((x) => (window as unknown as { __画: (o: string) => void }).__画(x), k);
  return { page, errors };
}

it("通知抽屉：点铃铛打开，Esc 收起（焦点不在抽屉里也一样）", async () => {
  const { page, errors } = await 打开("bell");
  try {
    await page.getByRole("button", { name: /通知/ }).first().click();
    await page.locator(".notice-drawer.ant-drawer-open, .notice-drawer .ant-drawer-content").first().waitFor();
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press("Escape");
    await page.locator(".notice-drawer.ant-drawer-open").waitFor({ state: "detached" });
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("渠道抽屉里「录一笔投入」按一次 Esc 只收表单，抽屉留着；再按一次才关抽屉", async () => {
  const { page, errors } = await 打开("drawer");
  try {
    await page.locator(".chan-invest-form").waitFor();
    await page.locator(".chan-invest-form input").first().focus();
    await page.keyboard.press("Escape");
    await page.locator(".chan-invest-form").waitFor({ state: "detached" });
    expect(await page.locator(".ant-drawer-open").count()).toBeGreaterThan(0);
    expect(await page.evaluate(() => (window as unknown as { __关了?: boolean }).__关了)).toBeUndefined();
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => (window as unknown as { __关了?: boolean }).__关了 === true);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("渠道抽屉里「录一笔投入」展开、焦点不在表单里（含填了一半）按 Esc 也只收表单，抽屉留着", async () => {
  const { page, errors } = await 打开("drawer");
  try {
    await page.locator(".chan-invest-form").waitFor();
    // 填金额框（第一个 input 是币种下拉的搜索框，往里填会开下拉，失焦后下拉要等收起动画才不算「开着」，CI 慢机上 Esc 先到就归下拉了）
    await page.locator(".chan-invest-form input[aria-label='投入金额']").fill("12");
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.waitForFunction(() => !document.querySelector(".ant-select-open, [aria-expanded='true']"));
    await page.keyboard.press("Escape");
    await page.locator(".chan-invest-form").waitFor({ state: "detached" });
    expect(await page.locator(".ant-drawer-open").count()).toBeGreaterThan(0);
    expect(await page.evaluate(() => (window as unknown as { __关了?: boolean }).__关了)).toBeUndefined();
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("tooltip 底是不透明白（不透字）", async () => {
  const { page } = await 打开("tip");
  try {
    const c = page.locator(".ant-tooltip .ant-tooltip-container, .ant-tooltip .ant-tooltip-inner").first();
    await c.waitFor();
    const 底 = await c.evaluate((e) => getComputedStyle(e).backgroundColor);
    expect(底).toMatch(/^rgb\(/); // rgba(…) = 带透明度
  } finally { await page.close(); }
}, 60_000);
