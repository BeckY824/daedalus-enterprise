/**
 * T-1438 界面：号码撞本人名下老客户时，首页弹窗、整页向导、客户页表单三个入口都能写明理由另建；
 * 公海照旧没有另建。
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";
import { 时间线动作桩 } from "./helpers/timeline-actions";

let browser: Browser, bundle: string;
const 本人查 = `{ok:true,状态:'我的通讯录已有',提示:'你名下已有该客户',值:v,归属地:null,撞:{id:'c9',name:'示例老客户',school:null,salesOwnerName:'我自己',createdAt:null},挂靠:{撞号id:'h1',键类型:'手机号',客户id:'c9',客户名:'示例老客户',负责人:{姓名:'我自己',级别:'销售成员',状态:'在职'},客户状态:'活跃',本人:true}}`;
const 公海查 = `{ok:true,状态:'公海待捞',提示:'该客户在公海',值:v,归属地:null,撞:{id:'c8',name:'示例公海客户',school:null,salesOwnerName:null,createdAt:null},挂靠:null}`;
const plugin: Plugin = { name: "ent-t1438-own-dupe", setup(b) { 时间线动作桩(b);
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  const 空 = "async()=>({ok:true})";
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){},prefetch(){}});export const usePathname=()=>'/customers';export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({href,children,prefetch,...p}){return <a href={href} {...p}>{children}</a>}");
  stub(/follow-method-actions$/, 补全动作桩("src/actions/follow-method-actions.ts", "export const 沟通方式选项=async()=>null;export const 发起主体选项=async()=>null;export const 我常用的沟通方式=async()=>null;", "async()=>null"));
  stub(/form-data-action$|line-lock-actions$/, 补全动作桩("src/app/(app)/customers/form-data-action.ts", "export const 取客户页表单料=async()=>({channels:[],建档:null});", "async()=>null"));
  stub(/channels\/actions$|^@\/packs\/channels\/ui\/actions$/, `export const saveChannel=${空};`);
  // 向导（../actions = 建档向导）和客户页表单（./actions、../actions = 保存）共用一份
  stub(/board-fill-action$|\/project-actions$|project-create-actions$|customer-actions$|customer-check-actions$|project-followup-actions$|^(\.\/|\.\.\/)actions$|customers\/actions$/, `const 记=(n,x)=>(window.__调||=[]).push([n,x]);
    export const 建档向导=async(x)=>{记('建档向导',x);return {ok:true,customerId:'c1',projectId:'p1'}};export const 建档只建客户=async()=>({ok:true});export const 补填项目底价=async()=>({ok:true});export const 项目沟通须知=async()=>({ok:false});
    export const saveCustomer=async(x)=>{记('保存',x);return window.__放行?{ok:true,id:'new'}:{ok:false,error:'这个号码在你名下的客户上',撞号:{撞:((v)=>(${本人查}).挂靠)('')}}};
    export const checkDuplicate=async()=>null,推荐人候选=async()=>[],供应商候选=async()=>[];`);
  stub(/(^|\/)number-actions$/, `export const 确认重复咨询=async(...a)=>{(window.__调||=[]).push(['确认',a]);window.__放行=true;return {ok:true,提示:'已记下「不是同一客户」的理由，可以继续新建',可新建:true}};
    const 查=async(t,v)=>(window.__公海?${公海查}:${本人查});export const 查号码=查,向导查号码=查;export const 向导查客户名=async()=>({ok:true,撞:null}),查客户名=向导查客户名;export const 申请挂靠=${空},从回收站捞回=${空},申请恢复无效号码的客户=${空},恢复无效并重查=${空};`);
  stub(/customer\/RepeatInquiryKey$/, "export default function R(){return null}");
  stub(/(^|\/)DedupeClaimKey$/, "export default function D(){return null}");
  stub(/(^|\/)SalesClaimKey$/, "export default function S(){return null}");
  stub(/(^|\/)customer-pick$/, "export const 搜客户=async()=>[];");
  stub(/customer-project-actions$|customers\/\[id\]\/board-fill-action$|\/project-actions$/, 补全动作桩("src/actions/customer-project-actions.ts", "export const 新项目分配数据=async()=>({分配方式们:[],默认分配方式:0,是销售:false,项目:[]});export const 建项目带走的项目=async()=>({项目数:0,项目:[]});export const 能一键建培育=async()=>({能:false});"));
  stub(/same-number-actions$/, `export const 同号协同录入=${空};`);
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import 整页,{建档弹窗} from '@/app/(app)/projects/new/ProjectWizard';import CustomerForm from '@/app/(app)/customers/CustomerForm';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';import {我Provider} from '@/lib/me-client';
    const 渠道们=[{id:'ch1',name:'示例展会',attr:null,platform:'示例展会',active:true}];
    const users=[{id:'u1',name:'我自己',email:'a',role:'SALES',active:true}];
    const 企业={渠道们,节点们:['潜客培育','线索验证'],分配方式们:[{i:0,名:'指定分配'},{i:1,名:'自动分配'}],默认分配方式:0,是销售:true,按区域:false,本人线:'内贸',客户只给自己:false};
    const 页=()=>window.__页==='表单'?<CustomerForm open editing={null} users={users} channels={[]} onClose={()=>{}}/>
      :window.__页==='整页'?<整页 users={users} 要下一步={false} 企业={企业} 开关="锁开" 新线索/>
      :<建档弹窗 open 标题="新线索" 项目="锁开" 数据={{users,要下一步:false,企业}} onClose={()=>{}}/>;
    createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}><我Provider value={{id:'u1',name:'我自己'}}><页/></我Provider></BusinessProvider></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"', "process.env.CRM_ENTERPRISE": '"1"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(页: "弹窗" | "整页" | "表单", 设: Record<string, unknown> = {}): Promise<Page> {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } }); page.setDefaultTimeout(5000);
  await page.route("http://npm.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://npm.test");
  await page.addStyleTag({ content: 读全局样式() });
  await page.evaluate((s) => { localStorage.clear(); Object.assign(window, s); }, { ...设, __页: 页 });
  await page.addScriptTag({ content: bundle });
  return page;
}
const 调 = async (page: Page, 名: string) => (await page.evaluate(() => (window as unknown as { __调?: unknown[][] }).__调 ?? [])).filter((x) => x[0] === 名);
const 号 = "13900001438";
async function 填齐(page: Page) {
  await page.getByLabel("客户名称").fill("示例新公司");
  await page.getByLabel("联系人姓名").fill("王总");
  await page.getByLabel("渠道触点", { exact: true }).click();
  await page.locator(".ant-select-dropdown:visible").getByTitle("公司资源", { exact: true }).click();
  await page.getByLabel("项目名称").fill("示例新公司-一期");
  await page.getByLabel("沟通内容").fill("客户要报价");
  await page.getByLabel("业务线", { exact: true }).click();
  await page.locator(".ant-select-dropdown:visible").getByTitle("内贸", { exact: true }).click();
  await page.getByLabel("号码", { exact: true }).fill(号);
  await page.getByLabel("号码", { exact: true }).press("Enter");
}
const 保存 = (page: Page) => page.getByRole("button", { name: /^(保\s*存|建好|新建客户)/ }).last().click();
async function 写理由(page: Page) {
  await page.getByTestId("repeat-no").click();
  await page.getByTestId("repeat-no-submit").click();
  await page.getByText("选「不是」要写清").waitFor();
  await page.getByTestId("repeat-reason").fill("联系人跳槽，是另一家公司");
  await page.getByTestId("repeat-no-submit").click();
  await expect.poll(() => page.getByTestId("repeat-no").isDisabled()).toBe(true);
}

for (const 页 of ["弹窗", "整页"] as const) it(`${页}：本人老客户写明理由另建，填过的字不丢，能保存`, async () => {
  const page = await 开(页);
  try {
    await 填齐(page);
    await page.getByTestId("repeat-confirm-card").waitFor();
    expect(await page.getByRole("button", { name: "打开老客户" }).count()).toBe(1);
    await 写理由(page);
    expect(await page.getByLabel("号码", { exact: true }).inputValue()).toBe(号);
    expect(await page.getByLabel("沟通内容").inputValue()).toBe("客户要报价");
    if (!(await page.getByLabel("项目名称").inputValue())) await page.getByLabel("项目名称").fill("示例新公司-一期");
    await 保存(page);
    await expect.poll(async () => (await 调(page, "建档向导")).length).toBe(1);
  } finally { await page.close(); }
});

it("客户页表单：保存被拒后出本人卡，写明理由后能保存", async () => {
  const page = await 开("表单");
  try {
    await page.locator("input#name").fill("示例新公司");
    await page.locator("input#phone").fill(号);
    await 保存(page);
    await page.getByTestId("repeat-confirm-card").waitFor();
    await 写理由(page);
    await 保存(page);
    await expect.poll(async () => (await 调(page, "保存")).length).toBe(2);
    expect(await page.locator("input#name").inputValue()).toBe("示例新公司");
  } finally { await page.close(); }
});

for (const 页 of ["弹窗", "整页"] as const) it(`${页}：公海照旧，没有另建，点保存不交`, async () => {
  const page = await 开(页, { __公海: true });
  try {
    await 填齐(page);
    await page.getByText(/公海/).first().waitFor();
    expect(await page.getByTestId("repeat-no").count()).toBe(0);
    expect(await page.getByRole("button", { name: /^(保\s*存|建好|新建客户)/ }).last().isDisabled()).toBe(true);
    expect((await 调(page, "建档向导")).length).toBe(0);
  } finally { await page.close(); }
});
