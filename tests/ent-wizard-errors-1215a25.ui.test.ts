/**
 * 1215A-25（UI-09 / UI-10）：新增项目（建档弹窗）——服务端拒绝对得上哪一格就写在那格下面并聚焦，对不上写底栏上面一行；
 * 保存键的字不变、已填的不丢、改一格旧错当场消失；手机宽 390 同样成立。不涉及日期，不依赖真实今天。
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";
import { 时间线动作桩 } from "./helpers/timeline-actions";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "wiz-err-1215a25", setup(b) { 时间线动作桩(b);
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){window.__刷新=(window.__刷新??0)+1},push(u){(window.__跳=window.__跳??[]).push(u)},replace(u){(window.__跳=window.__跳??[]).push(u)}});export const usePathname=()=>'/customers/a';");
  stub(/^next\/link$/, "export default function L({href,children,prefetch,...p}){return <a href={href} {...p}>{children}</a>}");
  stub(/follow-method-actions$/, 补全动作桩("src/actions/follow-method-actions.ts", "export const 沟通方式选项=async()=>null;export const 发起主体选项=async()=>null;export const 我常用的沟通方式=async()=>window.__习惯??null;", "async()=>null"));
  // 新客户那条路的动作：这里一条都不该走到，走到就记下来
  stub(/board-fill-action$|\/project-actions$|project-create-actions$|project-followup-actions$|^\.\.\/actions$/, "export const 建档向导=async(x)=>{(window.__调||=[]).push(['建档向导',x]);return {ok:true,customerId:'c1',projectId:'p1'}};export const 建档只建客户=async(x)=>{(window.__调||=[]).push(['建档只建客户',x]);return {ok:true,customerId:'c2',projectId:null}};export const 补填项目底价=async()=>({ok:true});export const 项目沟通须知=async()=>({ok:false});");
  stub(/customer-check-actions$|customers\/actions$/, "export const checkDuplicate=async()=>null;export const 推荐人候选=async()=>[];");
  stub(/(^|\/)number-actions$/, "export const 确认重复咨询=async()=>({ok:true,提示:'已记下'});export const 向导查号码=(...a)=>查号码(...a);export const 向导查客户名=(...a)=>查客户名(...a);export const 查号码=async(t,v)=>{(window.__调||=[]).push(['查号码',t,v]);return {ok:true,状态:'首次录入',提示:'首次录入',值:v,归属地:null}};export const 查客户名=async(n)=>{(window.__调||=[]).push(['查客户名',n]);return {ok:true,撞:null}};export const 申请挂靠=async()=>({ok:true});export const 从回收站捞回=async()=>({ok:true});export const 申请恢复无效号码的客户=async()=>({ok:true,提示:''});export const 恢复无效并重查=async()=>({ok:true,提示:'',查:{}});");
  stub(/customer\/RepeatInquiryKey$/, "export default function R(){return null}");
  stub(/(^|\/)DedupeClaimKey$/, "export default function D(){return null}");
  stub(/(^|\/)SalesClaimKey$/, "export default function S(){return null}");
  stub(/(^|\/)customer-pick$/, "export const 搜客户=async(w)=>{(window.__调||=[]).push(['搜客户',w]);return []};");
  stub(/customer-project-actions$|customers\/\[id\]\/board-fill-action$|\/project-actions$/, 补全动作桩("src/actions/customer-project-actions.ts", "export const 给客户建项目=async(x)=>{window.__建={...x};return window.__回??{ok:true,projectId:'np1'}};export const 新项目分配数据=async()=>({分配方式们:[{i:0,名:'指定分配'},{i:1,名:'自动分配'}],默认分配方式:0,是销售:false,客户业务线:'内贸',...(window.__后售?{客户有交付结清:true}:{})});export const 建项目带走的项目=async(...a)=>{(window.__预览=window.__预览??[]).push(a);if(window.__预览失败)throw new Error('断网');return window.__带走??{项目数:0,项目:[]}};export const 一键建培育项目=async()=>({ok:true});export const 能一键建培育=async()=>({能:false});"));
  stub(/same-number-actions$/, "export const 同号协同录入=async()=>({ok:true});");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {建档弹窗} from '@/app/(app)/projects/new/ProjectWizard';import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';import {我Provider} from '@/lib/me-client';
    const 数据=()=>({users:[{id:'u1',name:'我自己',email:'a'},{id:'u2',name:'客户负责人乙',email:'b'}],要下一步:false,企业:{渠道们:[],节点们:['潜客培育','线索验证'],分配方式们:[{i:0,名:'指定分配'},{i:1,名:'自动分配'}],默认分配方式:window.__默认分配??0,是销售:!!window.__销售,客户只给自己:false}});
    function 页(){
      const [开,set开]=React.useState(true);
      return <><div data-testid="还在客户页">客户页</div><建档弹窗 open={开} 标题="新增项目" 数据={数据()} onClose={()=>set开(false)}
        老客户={{id:'a',name:'测试客户甲有限公司',附注:null}}
        预选={{项目名:'测试客户甲',默认负责人:'u2',联系人们:[{id:'k0',name:'王次要',isPrimary:false},{id:'k1',name:'李主要',isPrimary:true}]}}/></>;
    }
    createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}><我Provider value={{id:'u1',name:'我自己'}}><页/></我Provider></BusinessProvider></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"', "process.env.CRM_ENTERPRISE": '"1"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

type 窗 = { __建?: Record<string, unknown>; __跳?: string[]; __刷新?: number; __预览?: unknown[][]; __调?: unknown[][] };
async function 开(设: Record<string, unknown> = {}, w = 1024): Promise<Page> {
  const page = await browser.newPage({ viewport: { width: w, height: 800 } }); page.setDefaultTimeout(5000);
  await page.route("http://npm.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://npm.test");
  await page.addStyleTag({ content: 读全局样式() });
  await page.evaluate((s) => { localStorage.clear(); Object.assign(window, s); }, 设);
  await page.addScriptTag({ content: bundle });
  await page.getByRole("dialog").getByText("首条沟通").first().waitFor();
  return page;
}
const 窗of = (page: Page) => page.evaluate(() => { const w = window as unknown as 窗; return { 建: w.__建 ?? null, 跳: w.__跳 ?? [], 刷新: w.__刷新 ?? 0, 预览: w.__预览 ?? [], 调: w.__调 ?? [] }; });
const 填沟通 = async (page: Page) => { await page.getByRole("dialog").getByLabel("沟通内容").fill("第一次电话，聊了需求"); };
const 建好键 = (page: Page) => page.getByRole("dialog").locator(".cr-foot button.ant-btn-primary");

for (const 宽 of [1024, 390]) {
  it(`服务端拒绝对得上项目名：红字在项目名格下面、键字不变、已填不丢；改项目名旧错消失（宽 ${宽}）`, async () => {
    const 话 = "项目名称已经被这位客户名下的另一个项目用了，请换一个";
    const page = await 开({ __回: { ok: false, error: 话 } }, 宽);
    try {
      const 框 = page.getByRole("dialog");
      await 填沟通(page);
      await 建好键(page).click();
      const 格 = 框.locator('[data-ge="项目名"]');
      await expect.poll(() => 格.locator(".cr-err").allInnerTexts(), { timeout: 5000 }).toEqual([话]);
      expect(await 框.locator(".csq-err").count()).toBe(0);
      expect((await 建好键(page).innerText()).replace(/\s/g, "")).toBe("保存");
      expect(await 框.getByLabel("沟通内容").inputValue()).toBe("第一次电话，聊了需求");
      // 改了那一格，旧错当场消失
      await 格.locator("input").first().fill("新的项目名");
      await expect.poll(() => 格.locator(".cr-err").count(), { timeout: 5000 }).toBe(0);
    } finally { await page.close(); }
  });

  it(`服务端拒绝对不上任何一格：写在按钮上方一行、键字不变、改任意一格就收（宽 ${宽}）`, async () => {
    const 话 = "这位销售今天建的项目已经到上限了，请明天再建或联系管理员";
    const page = await 开({ __回: { ok: false, error: 话 } }, 宽);
    try {
      const 框 = page.getByRole("dialog");
      await 填沟通(page);
      await 建好键(page).click();
      const 行 = 框.locator(".csq-err");
      await expect.poll(() => 行.allInnerTexts(), { timeout: 5000 }).toEqual([话]);
      expect(await 框.locator(".cr-err").count()).toBe(0);
      expect((await 建好键(page).innerText()).replace(/\s/g, "")).toBe("保存");
      // 报错行滚进视野（粘底的按钮栏不挡它）后，整行在按钮上方、在窗口里
      await expect.poll(async () => { const r = (await 行.boundingBox())!, k = (await 建好键(page).boundingBox())!; return r.y + r.height <= k.y + 1; }, { timeout: 5000 }).toBe(true);
      const r = (await 行.boundingBox())!;
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.x + r.width).toBeLessThanOrEqual(宽);
      await 框.getByLabel("沟通内容").fill("改一句内容");
      expect(await 框.getByLabel("沟通内容").inputValue()).toBe("改一句内容");
      await expect.poll(() => 框.locator(".csq-err").count(), { timeout: 5000 }).toBe(0);
    } finally { await page.close(); }
  });
}
