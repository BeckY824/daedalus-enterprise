/**
 * 新增项目撞号卡（公海）：全站一行规矩——标题、客户行各一行，放不下「…」，title 给全文；390 宽与电脑宽都成立。
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";
import { 时间线动作桩 } from "./helpers/timeline-actions";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "new-project-preset", setup(b) { 时间线动作桩(b);
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){window.__刷新=(window.__刷新??0)+1},push(u){(window.__跳=window.__跳??[]).push(u)},replace(u){(window.__跳=window.__跳??[]).push(u)}});export const usePathname=()=>'/customers/a';");
  stub(/^next\/link$/, "export default function L({href,children,prefetch,...p}){return <a href={href} {...p}>{children}</a>}");
  stub(/follow-method-actions$/, 补全动作桩("src/app/(app)/follow-method-actions.ts", "export const 沟通方式选项=async()=>null;export const 发起主体选项=async()=>null;export const 我常用的沟通方式=async()=>window.__习惯??null;", "async()=>null"));
  // 新客户那条路的动作：这里一条都不该走到，走到就记下来
  stub(/^\.\.\/actions$/, "export const 建档向导=async(x)=>{(window.__调||=[]).push(['建档向导',x]);return {ok:true,customerId:'c1',projectId:'p1'}};export const 建档只建客户=async(x)=>{(window.__调||=[]).push(['建档只建客户',x]);return {ok:true,customerId:'c2',projectId:null}};export const 补填项目底价=async()=>({ok:true});");
  stub(/customers\/actions$/, "export const checkDuplicate=async()=>null;export const 推荐人候选=async()=>[];");
  stub(/(^|\/)number-actions$/, "export const 确认重复咨询=async()=>({ok:true,提示:'已记下'});export const 向导查号码=(...a)=>查号码(...a);export const 向导查客户名=(...a)=>查客户名(...a);export const 查号码=async(t,v)=>{(window.__调||=[]).push(['查号码',t,v]);return {ok:true,状态:'首次录入',提示:'首次录入',值:v,归属地:null}};export const 查客户名=async(n)=>{(window.__调||=[]).push(['查客户名',n]);return {ok:true,撞:null}};export const 申请挂靠=async()=>({ok:true});export const 从回收站捞回=async()=>({ok:true});export const 申请恢复无效号码的客户=async()=>({ok:true,提示:''});export const 恢复无效并重查=async()=>({ok:true,提示:'',查:{}});");
  stub(/customers\/RepeatInquiryKey$/, "export default function R(){return null}");
  stub(/customers\/DedupeClaimKey$/, "export default function D(){return null}");
  stub(/(^|\/)SalesClaimKey$/, "export default function S(){return null}");
  stub(/customers\/\[id\]\/pick$/, "export const 搜客户=async(w)=>{(window.__调||=[]).push(['搜客户',w]);return []};");
  stub(/customers\/\[id\]\/project-actions$/, "export const 给客户建项目=async(x)=>{window.__建={...x};return window.__回??{ok:true,projectId:'np1'}};export const 新项目分配数据=async()=>({分配方式们:[{i:0,名:'指定分配'},{i:1,名:'自动分配'}],默认分配方式:0,是销售:false,客户业务线:'内贸',...(window.__后售?{客户有交付结清:true}:{})});export const 建项目带走的项目=async(...a)=>{(window.__预览=window.__预览??[]).push(a);if(window.__预览失败)throw new Error('断网');return window.__带走??{项目数:0,项目:[]}};export const 一键建培育项目=async()=>({ok:true});export const 能一键建培育=async()=>({能:false});");
  stub(/same-number-actions$/, "export const 同号协同录入=async()=>({ok:true});");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {撞号面板} from '@/app/(app)/projects/new/ProjectWizard';
    const 查={ok:true,状态:'公海待捞',提示:'这个号码的客户在公海，可以去公海页领取，领取后才能建项目并继续跟进',值:'13800000000',归属地:'浙江省杭州市移动',在推个数:3,撞:{id:'c1',name:'测试客户甲有限公司超长名称用来撑满一行并且继续往后延伸',school:'某某集团华东区域事业部',salesOwnerName:''}};
    createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><div style={{padding:16}}><撞号面板 查={查} users={[]} 类型="phone" 捞回了={()=>{}}/></div></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"', "process.env.CRM_ENTERPRISE": '"1"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(w: number): Promise<Page> {
  const page = await browser.newPage({ viewport: { width: w, height: 800 } }); page.setDefaultTimeout(5000);
  await page.route("http://claim.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://claim.test");
  await page.addStyleTag({ content: 读全局样式() });
  await page.addScriptTag({ content: bundle });
  await page.locator(".prop-claim-line").waitFor();
  return page;
}

for (const w of [390, 1280]) {
  it(`宽 ${w}：标题、客户行各一行省略，title 给全文`, async () => {
    const page = await 开(w);
    for (const sel of [".prop-claim-card .ant-alert-title", ".prop-claim-card .prop-claim-line"]) {
      const r = await page.evaluate((s) => {
        const e = document.querySelector(s) as HTMLElement;
        const c = getComputedStyle(e);
        const lh = parseFloat(c.lineHeight) || parseFloat(c.fontSize) * 1.5;
        return { ws: c.whiteSpace, to: c.textOverflow, h: e.getBoundingClientRect().height, lh, t: e.querySelector("[title]")?.getAttribute("title") ?? e.getAttribute("title") };
      }, sel);
      expect(r.ws).toBe("nowrap");
      expect(r.to).toBe("ellipsis");
      expect(r.h).toBeLessThan(r.lh * 1.6);
      expect(r.t).toBeTruthy();
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await page.close();
  });
}

it("宽 1280：撞号卡的状态点和标题同一行（不掉到下面输入框旁边）", async () => {
  const page = await 开(1280);
  const 点 = (await page.locator(".prop-claim-card .ant-alert-icon").boundingBox())!;
  const 题 = (await page.locator(".prop-claim-card .ant-alert-title").boundingBox())!;
  expect(Math.abs(点.y + 点.height / 2 - (题.y + 题.height / 2))).toBeLessThanOrEqual(3);
  await page.close();
});
