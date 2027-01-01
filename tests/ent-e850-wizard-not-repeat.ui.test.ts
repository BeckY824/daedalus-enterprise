/**
 * E-850 向导确认卡点「不是」+ 理由后能继续保存（3704 实操 r2 缺陷：号拦 一直为真，点保存静默不提交）：
 *   - 号码撞同事客户 → 确认卡 → 「不是」写理由 → 保存：交出 建档向导（走 30 天二次新建，进审批 / 没审批人自动通过由服务端判）
 *   - 对照：没点「不是」、只是摆着卡 → 保存不交（照旧拦）
 *   - 名称撞号的卡同一道
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";
import { 时间线动作桩 } from "./helpers/timeline-actions";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "ent-e850-wizard-not-repeat", setup(b) { 时间线动作桩(b);
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(u){(window.__跳=window.__跳??[]).push(u)},replace(){}});export const usePathname=()=>'/customers';");
  stub(/^next\/link$/, "export default function L({href,children,prefetch,...p}){return <a href={href} {...p}>{children}</a>}");
  stub(/follow-method-actions$/, 补全动作桩("src/actions/follow-method-actions.ts", "export const 沟通方式选项=async()=>null;export const 发起主体选项=async()=>null;export const 我常用的沟通方式=async()=>null;", "async()=>null"));
  stub(/board-fill-action$|\/project-actions$|project-create-actions$|project-followup-actions$|^\.\.\/actions$/, "export const 建档向导=async(x)=>{(window.__调||=[]).push(['建档向导',x]);return {ok:true,customerId:'c1',projectId:'p1'}};export const 建档只建客户=async(x)=>{(window.__调||=[]).push(['建档只建客户',x]);return {ok:true,customerId:'c2',projectId:null}};export const 补填项目底价=async()=>({ok:true});export const 项目沟通须知=async()=>({ok:false});");
  stub(/customer-check-actions$|customers\/actions$/, "export const checkDuplicate=async()=>null;export const 推荐人候选=async()=>[];");
  stub(/(^|\/)number-actions$/, "export const 确认重复咨询=async(...a)=>{(window.__调||=[]).push(['确认',a]);return {ok:true,提示:'已记下「不是同一客户」的理由，可以继续新建',可新建:true}};export const 向导查号码=(...a)=>查号码(...a);export const 向导查客户名=(...a)=>查客户名(...a);export const 查号码=async(t,v)=>({ok:true,状态:'重复',提示:'销售甲某已有该客户信息',值:v,归属地:null,撞:{id:null,name:null,school:null,salesOwnerName:'销售甲某',createdAt:null},挂靠:{撞号id:'h1',键类型:'手机号',客户id:null,客户名:null,负责人:{姓名:'销售甲某',级别:'销售成员',状态:'在职'},客户状态:'活跃',...(window.__已批准?{二次新建已批准:true}:{})}});export const 查客户名=async()=>(window.__名撞?{ok:true,撞:{撞:{撞号id:'h2',键类型:'客户名',客户id:null,客户名:null,负责人:{姓名:'销售甲某',级别:'销售成员',状态:'在职'},客户状态:'活跃'}},提示:'客户名重复'}:{ok:true,撞:null});export const 申请挂靠=async()=>({ok:true});export const 从回收站捞回=async()=>({ok:true});export const 申请恢复无效号码的客户=async()=>({ok:true,提示:''});export const 恢复无效并重查=async()=>({ok:true,提示:'',查:{}});");
  stub(/customer\/RepeatInquiryKey$/, "export default function R(){return null}");
  stub(/(^|\/)DedupeClaimKey$/, "export default function D(){return null}");
  stub(/(^|\/)SalesClaimKey$/, "export default function S(){return null}");
  stub(/(^|\/)customer-pick$/, "export const 搜客户=async()=>[{id:'c9',name:'华东展具',附注:null}];");
  stub(/customer-project-actions$|customers\/\[id\]\/board-fill-action$|\/project-actions$/, 补全动作桩("src/actions/customer-project-actions.ts", "export const 给客户建项目=async(x)=>{(window.__调||=[]).push(['给客户建项目',x]);return {ok:true,projectId:'np9'}};export const 新项目分配数据=async()=>({分配方式们:[],默认分配方式:0,是销售:false,客户业务线:'外贸',客户区域线:null,客户有地址:false,客户电话线:null,客户渠道:'ch1'});export const 建项目带走的项目=async()=>({项目数:0,项目:[]});export const 一键建培育项目=async()=>({ok:true});export const 能一键建培育=async()=>({能:false});"));
  stub(/same-number-actions$/, "export const 同号协同录入=async()=>({ok:true});");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {建档弹窗} from '@/app/(app)/projects/new/ProjectWizard';import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';import {我Provider} from '@/lib/me-client';
    const 渠道们=[{id:'ch1',name:'示例展会',attr:null,platform:'示例展会',active:true},{id:'ch2',name:'示例阿里国际站',attr:null,platform:'示例阿里国际站',active:true}];
    const 数据={users:[{id:'u1',name:'我自己',email:'a'}],要下一步:false,企业:{渠道们,节点们:['潜客培育','线索验证'],分配方式们:[{i:0,名:'指定分配'},{i:1,名:'自动分配'}],默认分配方式:0,是销售:!window.__市场,按区域:!!window.__市场,本人线:window.__本人线??null,客户只给自己:false}};
    function 页(){const [开,set开]=React.useState(true);return <建档弹窗 open={开} 标题={window.__标题||'新增客户'} 项目={window.__开关||'关'} 数据={数据} onClose={()=>set开(false)}/>;}
    createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}><我Provider value={{id:'u1',name:'我自己'}}><页/></我Provider></BusinessProvider></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"', "process.env.CRM_ENTERPRISE": '"1"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(w: number, 设: Record<string, unknown> = {}): Promise<Page> {
  const page = await browser.newPage({ viewport: { width: w, height: 800 } }); page.setDefaultTimeout(5000);
  await page.route("http://npm.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://npm.test");
  await page.addStyleTag({ content: 读全局样式() });
  await page.evaluate((s) => { localStorage.clear(); Object.assign(window, s); }, 设);
  await page.addScriptTag({ content: bundle });
  await page.getByRole("dialog").getByText("首条沟通").first().waitFor();
  return page;
}
const 调 = (page: Page) => page.evaluate(() => (window as unknown as { __调?: unknown[][] }).__调 ?? []);
const 选 = async (page: Page, 标签: string, 项: string) => {
  await page.getByRole("dialog").getByLabel(标签, { exact: true }).click();
  await page.locator(".ant-select-dropdown:visible").getByTitle(项, { exact: true }).click();
};
async function 填齐(page: Page, 号码 = true) {
  const 框 = page.getByRole("dialog");
  if (号码) { await 框.getByLabel("号码", { exact: true }).fill("13905712266"); await 框.getByLabel("号码", { exact: true }).press("Enter"); }
  await 框.getByLabel("客户名称").fill("示例杭州公司");
  await 框.getByLabel("联系人姓名").fill("王总");
  await 选(page, "渠道触点", "公司资源");
  await 框.getByLabel("项目名称").fill("示例杭州公司-一期");
  await 框.getByLabel("沟通内容").fill("客户要报价");
}

it("号码撞同事客户：确认卡点「不是」写理由后保存，交出 建档向导（不再静默拦住）", async () => {
  const page = await 开(1280, { __开关: "锁开", __标题: "新线索", __市场: true, __本人线: "内贸" });
  try {
    const 框 = page.getByRole("dialog");
    await 选(page, "分配方式", "自动分配");
    await 填齐(page);
    await 框.getByTestId("repeat-confirm-card").waitFor();
    await 框.getByTestId("repeat-no").click();
    await 框.getByTestId("repeat-reason").fill("同号但不是同一家公司");
    await 框.getByTestId("repeat-no-submit").click();
    await 框.getByText("已记下「不是同一客户」的理由").waitFor();
    await 框.getByRole("button", { name: /^(保\s*存|新建客户)/ }).click();
    await expect.poll(async () => (await 调(page)).find((x) => x[0] === "建档向导")).toBeTruthy();
    const 确认 = (await 调(page)).find((x) => x[0] === "确认")![1] as unknown[];
    expect(确认[0]).toBe("h1");
    expect(确认[1]).toBe(false);
    expect(确认[2]).toBe("同号但不是同一家公司");
  } finally { await page.close(); }
});

it("对照：确认卡摆着、没点「不是」：保存不交（照旧拦）", async () => {
  const page = await 开(1280, { __开关: "锁开", __标题: "新线索", __市场: true, __本人线: "内贸" });
  try {
    const 框 = page.getByRole("dialog");
    await 选(page, "分配方式", "自动分配");
    await 填齐(page);
    await 框.getByTestId("repeat-confirm-card").waitFor();
    const 键 = 框.getByRole("button", { name: /^(保\s*存|新建客户)/ });
    expect(await 键.isDisabled()).toBe(true); // 别人名下没放行：键置灰（T-1214）
    await 键.click({ force: true });
    await page.waitForTimeout(600);
    expect((await 调(page)).find((x) => x[0] === "建档向导")).toBeUndefined();
  } finally { await page.close(); }
});

it("二次新建已批准（r3）：重开向导输同号，确认卡显示已批准、不点「是 / 不是」直接保存放行；对照：未批准照拦（上一条）", async () => {
  const page = await 开(1280, { __开关: "锁开", __标题: "新线索", __市场: true, __本人线: "内贸", __已批准: true });
  try {
    const 框 = page.getByRole("dialog");
    await 选(page, "分配方式", "自动分配");
    await 填齐(page);
    await 框.getByTestId("repeat-approved").waitFor();
    await 框.getByRole("button", { name: /^(保\s*存|新建客户)/ }).click();
    await expect.poll(async () => (await 调(page)).find((x) => x[0] === "建档向导")).toBeTruthy();
    expect((await 调(page)).find((x) => x[0] === "确认")).toBeUndefined();
  } finally { await page.close(); }
});
