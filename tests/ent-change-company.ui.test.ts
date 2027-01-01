/**
 * T-1335 界面：首页建档认出本人名下老客户时点「TA 换公司了」。号码全是编造的。壳照 ent-t1438-own-dupe.ui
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
const plugin: Plugin = { name: "ent-change-company", setup(b) { 时间线动作桩(b);
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  const 空 = "async()=>({ok:true})";
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){},prefetch(){}});export const usePathname=()=>'/customers';export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({href,children,prefetch,...p}){return <a href={href} {...p}>{children}</a>}");
  stub(/follow-method-actions$/, 补全动作桩("src/actions/follow-method-actions.ts", "export const 沟通方式选项=async()=>null;export const 发起主体选项=async()=>null;export const 我常用的沟通方式=async()=>null;", "async()=>null"));
  stub(/form-data-action$|line-lock-actions$/, 补全动作桩("src/app/(app)/customers/form-data-action.ts", "export const 取客户页表单料=async()=>({channels:[],建档:null});", "async()=>null"));
  stub(/channels\/actions$|^@\/packs\/channels\/ui\/actions$/, `export const saveChannel=${空};`);
  // 向导（../actions = 建档向导）和客户页表单（./actions、../actions = 保存）共用一份
  stub(/board-fill-action$|\/project-actions$|project-create-actions$|customer-actions$|customer-check-actions$|project-followup-actions$|^(\.\/|\.\.\/)actions$|customers\/actions$/, `const 记=(n,x)=>(window.__调||=[]).push([n,x]);
    export const 建档向导=async(x)=>{记('建档向导',x);return {ok:true,customerId:'c1',projectId:'p1'}};export const 建档只建客户=async(x)=>{记('建档只建客户',x);return {ok:true,customerId:'c1'}};export const 补填项目底价=async()=>({ok:true});export const 项目沟通须知=async()=>({ok:false});
    export const saveCustomer=async(x)=>{记('保存',x);return window.__放行?{ok:true,id:'new'}:{ok:false,error:'这个号码在你名下的客户上',撞号:{撞:((v)=>(${本人查}).挂靠)('')}}};
    export const checkDuplicate=async()=>null,推荐人候选=async()=>[],供应商候选=async()=>[];`);
  stub(/(^|\/)number-actions$/, `export const 确认重复咨询=async(...a)=>{(window.__调||=[]).push(['确认',a]);window.__放行=true;return {ok:true,提示:'已记下「不是同一客户」的理由，可以继续新建',可新建:true}};
    const 查=async(t,v)=>(v==='13800000002'?{ok:true,状态:'首次录入',提示:'',值:v,归属地:null,撞:null,挂靠:null}:${本人查});export const 查号码=查,向导查号码=查;export const 向导查客户名=async()=>({ok:true,撞:null}),查客户名=向导查客户名;export const 申请挂靠=${空},从回收站捞回=${空},申请恢复无效号码的客户=${空},恢复无效并重查=${空};`);
  stub(/customer\/RepeatInquiryKey$/, "export default function R(){return null}");
  stub(/(^|\/)DedupeClaimKey$/, "export default function D(){return null}");
  stub(/(^|\/)SalesClaimKey$/, "export default function S(){return null}");
  stub(/(^|\/)customer-pick$/, "export const 搜客户=async()=>[];");
  stub(/customer-project-actions$|customers\/\[id\]\/board-fill-action$|\/project-actions$/, 补全动作桩("src/actions/customer-project-actions.ts", "export const 新项目分配数据=async()=>({分配方式们:[],默认分配方式:0,是销售:false,项目:[]});export const 建项目带走的项目=async()=>({项目数:0,项目:[]});export const 能一键建培育=async()=>({能:false});"));
  stub(/same-number-actions$/, `export const 同号协同录入=${空};`);
  stub(/change-company-actions$/, `export const 查能换公司=async(...a)=>{(window.__调||=[]).push(['查换',a]);return window.__换||{ok:true,联系人:{id:'ct1',name:'张三',position:'总监'},原客户名:window.__长名||'示例老客户'}};`);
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
      :<建档弹窗 open 标题="新线索" 项目={window.__项目||'锁开'} 数据={{users,要下一步:false,企业:window.__团队?null:企业}} onClose={()=>{}}/>;
    createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}><我Provider value={{id:'u1',name:'我自己'}}><页/></我Provider></BusinessProvider></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"', "process.env.CRM_ENTERPRISE": '"1"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(设: Record<string, unknown> = {}, width = 1280): Promise<Page> {
  const page = await browser.newPage({ viewport: { width, height: 800 } }); page.setDefaultTimeout(5000);
  await page.clock.setFixedTime(new Date(1_700_020_000_000));
  await page.route("http://npm.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://npm.test");
  await page.addStyleTag({ content: 读全局样式() });
  await page.evaluate((s) => { localStorage.clear(); Object.assign(window, s); }, { ...设, __页: "弹窗" });
  await page.addScriptTag({ content: bundle });
  return page;
}
const 调 = async (page: Page, 名: string) => (await page.evaluate(() => (window as unknown as { __调?: unknown[][] }).__调 ?? [])).filter((x) => x[0] === 名);
const 号 = "13800000001", 另号 = "13800000002";
const 号格 = (page: Page) => page.getByLabel("号码", { exact: true });
const 姓名格 = (page: Page) => page.getByLabel("联系人姓名");
const 条 = (page: Page) => page.getByTestId("change-company-bar");
const 钮 = (page: Page) => page.getByTestId("change-company");
async function 填号(page: Page, 值 = 号) { await 号格(page).fill(值); await 号格(page).press("Enter"); }
async function 认出(page: Page) { await 填号(page); await 钮(page).waitFor(); }
async function 带上(page: Page) { await 钮(page).click(); await 条(page).waitFor(); }
async function 选(page: Page, 格: string, 值: string) {
  await page.getByLabel(格, { exact: true }).click();
  await page.locator(".ant-select-dropdown:visible").getByTitle(值, { exact: true }).click();
}
/** 号码以外的必填格 */
async function 填其余(page: Page, 带项目: boolean) {
  await page.getByLabel("客户名称").fill("示例新公司");
  await 选(page, "渠道触点", "公司资源");
  if (带项目) await page.getByLabel("项目名称").fill("示例新公司-一期");
  await page.getByLabel("沟通内容").fill("换了东家，约下周再聊");
  await 选(page, "业务线", "内贸");
}
const 保存 = (page: Page) => page.getByRole("button", { name: /^(保\s*存|建好|新建客户)/ }).last().click();
async function 交的(page: Page, 名: string) {
  await expect.poll(async () => (await 调(page, 名)).length).toBe(1);
  return (await 调(page, 名))[0][1] as { 换公司?: unknown; 联系人: { name: string; position?: string } };
}

for (const [项目, 动作] of [["锁开", "建档向导"], ["关", "建档只建客户"]] as const) it(`${动作}：点了带过来，姓名职位带进来，提交参数里有 换公司`, async () => {
  const page = await 开({ __项目: 项目 });
  try {
    await 认出(page);
    await 带上(page);
    expect(await 姓名格(page).inputValue()).toBe("张三");
    expect((await 调(page, "查换"))[0][1]).toEqual(["c9", { 类型: "手机号", 值: 号 }]);
    await 填其余(page, 项目 !== "关");
    await 保存(page);
    const x = await 交的(page, 动作);
    expect(x.换公司).toEqual({ 原客户id: "c9" });
    expect(x.联系人).toMatchObject({ name: "张三", position: "总监" });
  } finally { await page.close(); }
});

it("换了号码：带人撤掉、带进来的姓名清空，提交没有 换公司", async () => {
  const page = await 开();
  try {
    await 认出(page);
    await 带上(page);
    await 填号(page, 另号);
    await expect.poll(() => 条(page).count()).toBe(0);
    await expect.poll(() => 姓名格(page).inputValue()).toBe("");
    await 填其余(page, true);
    await 姓名格(page).fill("李四");
    await 保存(page);
    expect((await 交的(page, "建档向导")).换公司).toBeUndefined();
  } finally { await page.close(); }
});

it("点「不带了」：那一行没了、姓名清空，回到认出老客户，按钮还在", async () => {
  const page = await 开();
  try {
    await 认出(page);
    await 带上(page);
    await page.getByRole("button", { name: "不带了" }).click();
    await 钮(page).waitFor();
    expect(await 条(page).count()).toBe(0);
    expect(await page.getByTestId("repeat-confirm-card").count()).toBe(1);
    if (await 姓名格(page).count()) expect(await 姓名格(page).inputValue()).toBe("");
    // 认出老客户时号码那一段是收起的，点「换号码」换个新号照常建，不带 换公司
    await page.getByRole("button", { name: "换号码" }).click();
    await 填号(page, 另号);
    await 填其余(page, true);
    await 姓名格(page).fill("李四");
    await 保存(page);
    expect((await 交的(page, "建档向导")).换公司).toBeUndefined();
  } finally { await page.close(); }
});

it("点「不带了」：点按钮之前本人填的姓名还原回来", async () => {
  const page = await 开();
  try {
    // 认出老客户时下面的格子是收起的：先填个新号、填姓名，再改回老客户的号
    await 填号(page, 另号);
    await 姓名格(page).fill("王五");
    await page.getByRole("button", { name: "换号码" }).or(号格(page)).first().waitFor();
    if (!(await 号格(page).isVisible())) await page.getByRole("button", { name: "换号码" }).click();
    await 认出(page);
    await 带上(page);
    expect(await 姓名格(page).inputValue()).toBe("张三");
    await page.getByRole("button", { name: "不带了" }).click();
    await 钮(page).waitFor();
    await page.getByRole("button", { name: "换号码" }).click();
    await 填号(page, 另号);
    await 填其余(page, true);
    expect(await 姓名格(page).inputValue()).toBe("王五");
    await 保存(page);
    const x = await 交的(page, "建档向导");
    expect(x.换公司).toBeUndefined();
    expect(x.联系人.name).toBe("王五");
    expect(x.联系人.position || "").toBe("");
  } finally { await page.close(); }
});

it("点了带又存成草稿再打开：草稿里没有 换公司", async () => {
  const page = await 开();
  const 草稿们 = () => page.evaluate(() => Object.values({ ...localStorage }).join("\n"));
  try {
    await 认出(page);
    await 带上(page);
    await expect.poll(草稿们).toContain("张三");
    await page.reload();
    await page.addStyleTag({ content: 读全局样式() });
    await page.evaluate(() => Object.assign(window, { __页: "弹窗" }));
    await page.addScriptTag({ content: bundle });
    await page.getByLabel("客户名称").or(钮(page)).first().waitFor();
    expect(await 草稿们()).toContain("张三");
    expect(await 草稿们()).not.toMatch(/换公司|原客户/);
    expect(await 条(page).count()).toBe(0);
  } finally { await page.close(); }
});

it("服务端说不能：原处显示那句话，「不是」那条路还能点", async () => {
  const 话 = "号码只记在客户本身、没有对应联系人，先到客户页给联系人记上";
  const page = await 开({ __换: { ok: false, error: 话 } });
  try {
    await 认出(page);
    await 钮(page).click();
    await page.getByRole("alert").filter({ hasText: 话 }).waitFor();
    expect(await 条(page).count()).toBe(0);
    await page.getByTestId("repeat-no").click();
    await page.getByTestId("repeat-reason").fill("联系人跳槽，是另一家公司");
    await page.getByTestId("repeat-no-submit").click();
    await expect.poll(() => page.getByTestId("repeat-no").isDisabled()).toBe(true);
  } finally { await page.close(); }
});

it("390 宽：按钮和带人那一行在屏内、不横滚", async () => {
  const page = await 开({ __长名: "示例很长很长的老客户名称用来看折行是否撑宽页面科技发展有限公司ABCDEFGHIJKLMNOPQRSTUVWXYZ" }, 390);
  try {
    const 不横滚 = () => page.evaluate(() => [document.documentElement, ...document.querySelectorAll(".ant-modal-body")].every((e) => e.scrollWidth <= e.clientWidth));
    const 在屏内 = async (x: ReturnType<typeof 钮>) => { const r = (await x.boundingBox())!; return r.x >= 0 && r.x + r.width <= 390; };
    await 认出(page);
    expect(await 在屏内(钮(page))).toBe(true);
    expect(await 不横滚()).toBe(true);
    await 带上(page);
    expect(await 在屏内(条(page))).toBe(true);
    expect(await 不横滚()).toBe(true);
  } finally { await page.close(); }
});

it("不是企业版：没有这个按钮", async () => {
  const page = await 开({ __团队: true });
  try {
    await page.getByLabel("客户电话").fill(号);
    await page.getByLabel("客户电话").press("Enter");
    await page.getByLabel("客户名称").waitFor();
    expect(await 钮(page).count()).toBe(0);
  } finally { await page.close(); }
});

for (const 再点 of [true, false]) it(`离开再回来${再点 ? "，再带一次再点不带了" : "，不再点带"}，换新号保存`, async () => {
  const page = await 开();
  try {
    await 认出(page);
    await 带上(page);
    await expect.poll(() => page.evaluate(() => Object.values({ ...localStorage }).join("\n"))).toContain("张三");
    await page.reload();
    await page.addStyleTag({ content: 读全局样式() });
    await page.evaluate(() => Object.assign(window, { __页: "弹窗" }));
    await page.addScriptTag({ content: bundle });
    await 认出(page); // 回来要重新查一次号
    if (再点) {
      await 带上(page);
      await page.getByRole("button", { name: "不带了" }).click();
      await 钮(page).waitFor();
    }
    await page.getByRole("button", { name: "换号码" }).click();
    await 填号(page, 另号);
    await 填其余(page, true);
    const 见 = await 姓名格(page).inputValue();
    await 姓名格(page).fill("李四");
    await 保存(page);
    const x = await 交的(page, "建档向导");
    expect({ 见, 职位: x.联系人.position || "" }).toEqual({ 见: "", 职位: "" });
  } finally { await page.close(); }
});

it("先填了王五再带人，离开再回来：姓名还是王五，不是带进来的张三", async () => {
  const page = await 开();
  try {
    await 填号(page, 另号);
    await 姓名格(page).fill("王五");
    await page.getByRole("button", { name: "换号码" }).or(号格(page)).first().waitFor();
    if (!(await 号格(page).isVisible())) await page.getByRole("button", { name: "换号码" }).click();
    await 认出(page);
    await 带上(page);
    await page.reload();
    await page.addStyleTag({ content: 读全局样式() });
    await page.evaluate(() => Object.assign(window, { __页: "弹窗" }));
    await page.addScriptTag({ content: bundle });
    await 认出(page);
    await page.getByRole("button", { name: "换号码" }).click();
    await 填号(page, 另号);
    expect(await 姓名格(page).inputValue()).toBe("王五");
  } finally { await page.close(); }
});
