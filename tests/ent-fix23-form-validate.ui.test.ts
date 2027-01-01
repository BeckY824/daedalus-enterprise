/**
 * 1214A-fix23：T-0273 表单校验统一（渠道录投入 / 新建卡点：红字在格下 + 聚焦首个错 + 按钮不浮「没存上」；保存键的报错浮签离键 12px）。数据全是编的，不用日期。
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import { 补全动作桩 } from "./helpers/action-stubs";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "f23", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/customer-detail-actions$|^\.\/actions$|^@\/packs\/channels\/ui\/actions$/, `const f=async()=>({ok:true,id:'x'});
    export const setChannelBalanceLine=f,addChannelInvest=f,deleteChannelInvest=f;
    export const listChannelInvests=async()=>({ok:true,能录:true,rows:[]});`);
  stub(/notice-actions$/, 补全动作桩("src/actions/notice-actions.ts", `export const 读我的通知=async()=>({行们:[],未读:0}),读未读通知数=async()=>0,读通知动静=async()=>({未读:0,最新:0}),标已读=async()=>0,全部标已读=async()=>0,驳回恢复申请=async()=>({ok:true});`));
  stub(/blocker-actions$/, 补全动作桩("src/actions/blocker-actions.ts", "export const 发布卡点Action=async()=>({ok:true});"));
  stub(/^\.\/giveup-actions$/, 补全动作桩("src/app/(app)/projects/[id]/giveup-actions.ts", "export const 放弃线索Action=async()=>({ok:true});"));
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider,Tooltip,Button} from 'antd';
    import zhCN from 'antd/locale/zh_CN';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';import {我Provider} from '@/lib/me-client';
    import ChannelDrawer from '@/packs/channels/ui/ChannelDrawer';
    import SaveButton from '@/components/SaveButton';import {PublishBlockerModal} from '@/components/project/BlockerPanel';import {没填好话,是没填好话} from '@/lib/form-validation';
    const 统={关联线索:3,有效线索:3,已判定:3,关联商机:1,关联订单:0,关联项目:3,累计成交:[],当前投入:[],产出比:null,产出比说明:'还没录投入',累计运营天数:3,线索转商机:{分子:1,分母:3,比例:1/3},商机转订单:{分子:0,分母:0,比例:null}};
    const 行={id:'c1',name:'渠道一',phone:null,remark:null,active:true,attr:'公域引流',platform:'渠道一',mainId:null,strategies:[],endDate:null,createdAt:'2000-10-01T00:00:00.000Z',updatedAt:'2000-10-01T00:00:00.000Z',createdByName:'QA',channelOwnerId:'me',channelOwnerName:'小王',统计:统,客户数:0,投入数:0,项目数:0};
    const 壳=(x)=>createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}><我Provider value={{id:'me',name:'小王'}}>{x}</我Provider></BusinessProvider></App></ConfigProvider>);
    window.__画=(k)=>{
      if(k==='drawer') 壳(<ChannelDrawer row={行} 不问归属={true} 先录 onClose={()=>{window.__关了=true}} />);
      if(k==='save') 壳(<div style={{padding:'200px 300px',display:'flex',gap:8}}><Button>取消</Button><SaveButton 做={()=>({ok:false,error:'这条原因要长一点长一点长一点长一点长一点长一点'})}>保存</SaveButton><SaveButton 原因在别处={是没填好话} 做={()=>({ok:false,error:没填好话})}>保存二</SaveButton></div>);
      if(k==='blocker') 壳(<PublishBlockerModal followUpId="f1" 默认={{默认类型:'轻度卡点',默认影响:'中'}} 原因们={['价格','预算']} 沟通们={[]} onClose={()=>{window.__关了=true}} on存好={()=>{window.__存好=true}} />);
    };
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 打开(k: string): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://f23.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://f23.test/x");
  await page.addStyleTag({ content: 读全局样式() });
  await page.addScriptTag({ content: bundle });
  await page.evaluate((x) => (window as unknown as { __画: (o: string) => void }).__画(x), k);
  return { page, errors };
}


it("渠道录投入：不填点保存，红字写在金额下面、焦点落到金额框、按钮不浮「没存上」", async () => {
  const { page, errors } = await 打开("drawer");
  try {
    await page.locator(".chan-invest-form").waitFor();
    await page.locator(".chan-invest-form .save-btn").click();
    await page.locator(".chan-invest-form .fm-err").first().waitFor();
    expect(await page.locator(".chan-invest-form .fm-err").first().innerText()).toContain("请填写金额");
    await page.waitForFunction(() => document.activeElement?.closest(".chan-invest-form") && /amount|投入金额/.test((document.activeElement as HTMLElement).id + (document.activeElement as HTMLElement).getAttribute("aria-label")));
    // 按钮回原样：没有「没存上」的态，也没有浮签
    await page.waitForTimeout(300);
    expect(await page.locator(".chan-invest-form .save-btn[data-state=\"没成\"]").count()).toBe(0);
    expect(await page.locator(".save-why").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("新建卡点：不选原因点保存，红字在阻碍原因下、焦点进原因格、按钮不浮「没存上」；框不关", async () => {
  const { page, errors } = await 打开("blocker");
  try {
    await page.locator(".blocker-modal .save-btn").click();
    await page.locator(".blocker-modal [data-fk=\"阻碍原因\"] .fm-err").waitFor();
    await page.waitForFunction(() => !!document.activeElement?.closest("[data-fk=\"阻碍原因\"]"));
    await page.waitForTimeout(300);
    expect(await page.locator(".save-why").count()).toBe(0);
    expect(await page.locator(".blocker-modal .save-btn[data-state=\"没成\"]").count()).toBe(0);
    expect(await page.evaluate(() => (window as unknown as { __关了?: boolean }).__关了)).toBeUndefined();
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("保存键报错浮签：离保存键（同一行的取消键）≥ 12px；用了「原因在别处」的不浮", async () => {
  const { page, errors } = await 打开("save");
  try {
    await page.locator(".save-btn").first().click();
    await page.locator(".save-why").waitFor();
    const 距 = await page.evaluate(() => {
      const 签 = document.querySelector(".save-why")!.getBoundingClientRect();
      const 取消 = [...document.querySelectorAll("button")].find((b) => b.textContent?.replace(/\s/g, "") === "取消")!.getBoundingClientRect();
      return 取消.top - 签.bottom;
    });
    expect(距).toBeGreaterThanOrEqual(11.5);
    await page.waitForTimeout(4400);
    await page.locator(".save-btn").nth(1).click();
    await page.waitForTimeout(400);
    expect(await page.locator(".save-why").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("T-0288 抽屉：antd 的进出场过渡读 --ant-motion-duration-slow，在抽屉上量到 180ms", async () => {
  const { page, errors } = await 打开("drawer");
  try {
    await page.locator(".ant-drawer-open").first().waitFor();
    const r = await page.evaluate(() => {
      const 抽屉 = document.querySelector(".ant-drawer") as HTMLElement;
      const 用到 = [...document.styleSheets].some((sh) => { try { return [...sh.cssRules].some((x) => x.cssText.includes("drawer-mask-motion") && x.cssText.includes("--ant-motion-duration-slow")); } catch { return false; } });
      return { 变量: getComputedStyle(抽屉).getPropertyValue("--ant-motion-duration-slow").trim(), 用到 };
    });
    expect(r.用到).toBe(true);
    expect(r.变量).toBe("180ms");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);
