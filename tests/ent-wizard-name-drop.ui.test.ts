/**
 * 1217r 向导客户名偶尔少开头 2 个字：号码查重（失焦触发）在等服务端时，人 / 脚本已经在客户名里打字；
 * 查重回来用「发起时的旧稿」整份覆盖 state，把等待期间打的字抹掉，后面的字再接着打 = 少开头几个字。
 * 期望：查重回来不动客户名（以输入框当前值为准）。
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";
import { 时间线动作桩 } from "./helpers/timeline-actions";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "ent-wizard-name-drop", setup(b) { 时间线动作桩(b);
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(u){(window.__跳=window.__跳??[]).push(u)},replace(){}});export const usePathname=()=>'/customers';");
  stub(/^next\/link$/, "export default function L({href,children,prefetch,...p}){return <a href={href} {...p}>{children}</a>}");
  stub(/follow-method-actions$/, 补全动作桩("src/actions/follow-method-actions.ts", "export const 沟通方式选项=async()=>null;export const 发起主体选项=async()=>null;export const 我常用的沟通方式=async()=>null;", "async()=>null"));
  stub(/board-fill-action$|\/project-actions$|project-create-actions$|project-followup-actions$|^\.\.\/actions$/, "export const 建档向导=async(x)=>{(window.__调||=[]).push(['建档向导',x]);return {ok:true,customerId:'c1',projectId:'p1'}};export const 建档只建客户=async(x)=>{(window.__调||=[]).push(['建档只建客户',x]);return {ok:true,customerId:'c2',projectId:null}};export const 补填项目底价=async()=>({ok:true});export const 项目沟通须知=async()=>({ok:false});");
  stub(/customer-check-actions$|customers\/actions$/, "export const checkDuplicate=async()=>{await new Promise(r=>setTimeout(r,window.__首等??800));return null};export const 推荐人候选=async()=>[];");
  stub(/(^|\/)number-actions$/, "export const 确认重复咨询=async()=>({ok:true,提示:'已记下'});export const 向导查号码=async(t,v)=>{while(window.__扣住)await new Promise(r=>setTimeout(r,50));await new Promise(r=>setTimeout(r,(window.__查次=(window.__查次||0)+1)===1?(window.__首等??800):(window.__后等??800)));return {ok:true,状态:'首次录入',提示:'首次录入',值:v,归属地:null}};export const 向导查客户名=async(名)=>{(window.__查名||=[]).push(名);await new Promise(r=>setTimeout(r,window.__名等??0));return {ok:true,撞:null}};export const 查号码=向导查号码;export const 查客户名=向导查客户名;export const 申请挂靠=async()=>({ok:true});export const 从回收站捞回=async()=>({ok:true});export const 申请恢复无效号码的客户=async()=>({ok:true,提示:''});export const 恢复无效并重查=async()=>({ok:true,提示:'',查:{}});");
  stub(/customer\/RepeatInquiryKey$/, "export default function R(){return null}");
  stub(/(^|\/)DedupeClaimKey$/, "export default function D(){return null}");
  stub(/(^|\/)SalesClaimKey$/, "export default function S(){return null}");
  stub(/(^|\/)customer-pick$/, "export const 搜客户=async()=>[{id:'c9',name:'华东展具',附注:null}];");
  stub(/customer-project-actions$|customers\/\[id\]\/board-fill-action$|\/project-actions$/, 补全动作桩("src/actions/customer-project-actions.ts", "export const 给客户建项目=async(x)=>{(window.__调||=[]).push(['给客户建项目',x]);return {ok:true,projectId:'np9'}};export const 新项目分配数据=async()=>({分配方式们:[],默认分配方式:0,是销售:false,客户业务线:'外贸',客户区域线:null,客户有地址:false,客户电话线:null,客户渠道:'ch1'});export const 建项目带走的项目=async()=>({项目数:0,项目:[]});export const 一键建培育项目=async()=>({ok:true});export const 能一键建培育=async()=>({能:false});"));
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {建档弹窗} from '@/app/(app)/projects/new/ProjectWizard';import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';import {我Provider} from '@/lib/me-client';
    const 渠道们=[{id:'ch1',name:'示例展会',attr:null,platform:'示例展会',active:true},{id:'ch2',name:'示例阿里国际站',attr:null,platform:'示例阿里国际站',active:true}];
    const 企业数据={渠道们,节点们:['潜客培育','线索验证'],分配方式们:[{i:0,名:'指定分配'},{i:1,名:'自动分配'}],默认分配方式:0,是销售:!window.__市场,按区域:!!window.__市场,本人线:window.__本人线??null,客户只给自己:false};const 数据={users:[{id:'u1',name:'我自己',email:'a'}],要下一步:false,...(window.__团队?{}:{企业:企业数据})};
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

it("号码查重等服务端的这一阵打的客户名不被旧稿盖掉（不少开头的字）", async () => {
  const page = await 开(1280, { __开关: "锁开", __标题: "新线索", __市场: true, __本人线: "内贸" });
  try {
    const 框 = page.getByRole("dialog");
    await 框.getByLabel("号码", { exact: true }).fill("13900000066");
    await 框.getByLabel("号码", { exact: true }).blur(); // 失焦 → 查号开始，服务端 800ms 后才回
    const 名 = 框.getByLabel("客户名称");
    await 名.click();
    await 名.pressSequentially("示例杭州公司", { delay: 200 });
    await page.waitForTimeout(1500); // 查重回来之后
    expect(await 名.inputValue()).toBe("示例杭州公司");
    expect(await 框.getByLabel("联系人电话").inputValue()).toBe("13900000066"); // 查重回来联系人电话带上号码
  } finally { await page.close(); }
});

it("等查重这一阵改了号码：过期的查重结果不把旧号码带进联系人", async () => {
  const page = await 开(1280, { __开关: "锁开", __标题: "新线索", __市场: true, __本人线: "内贸", __后等: 60000 });
  try {
    const 框 = page.getByRole("dialog");
    await 框.getByLabel("号码", { exact: true }).fill("13900000066");
    await 框.getByLabel("号码", { exact: true }).blur(); // 第一次查：800ms 后回
    await 框.getByLabel("号码", { exact: true }).fill("13900000077"); // 等待期间改号码（不失焦，不再发新查）
    await page.waitForTimeout(1500);
    expect(await 框.getByLabel("联系人电话").inputValue()).toBe("");
    expect(await 框.getByLabel("号码", { exact: true }).inputValue()).toBe("13900000077");
  } finally { await page.close(); }
});

async function 填齐到建好(page: Page) {
  const 框 = page.getByRole("dialog");
  await 框.getByLabel("项目名称").fill("示例项目");
  await 框.getByLabel("沟通内容").fill("示例沟通");
  await 框.getByLabel("联系人姓名").fill("示例联系人");
  await 框.getByLabel("客户名称").fill("示例");
  for (const [标签, 项] of [["渠道", "示例展会"], ["业务线", "内贸"]]) {
    await 框.getByLabel(标签, { exact: true }).click();
    await page.locator(".ant-select-dropdown:visible").getByTitle(项, { exact: true }).click();
  }
  return 框;
}

it("点建好时查号等服务端：这期间打的客户名完整进提交", async () => {
  const page = await 开(1280, { __开关: "锁开", __标题: "新线索", __市场: true, __本人线: "内贸", __首等: 100, __扣住: true });
  try {
    const 框 = await 填齐到建好(page);
    await 框.getByLabel("号码", { exact: true }).fill("13900000066"); // 不失焦：号码还没查过
    await 框.getByRole("button", { name: /^(保\s?存|新建客户)$/ }).click(); // 点保存 → 先查号（1000ms）
    const 名 = 框.getByLabel("客户名称");
    await 名.click();
    await 名.press("End");
    await 名.pressSequentially("杭州公司", { delay: 100 });
    // 字打完才放查号回来：不拿固定秒数赌机器快慢
    expect(await page.evaluate(() => (window as unknown as { __调?: unknown[] }).__调?.length ?? 0)).toBe(0);
    await page.evaluate(() => { (window as unknown as { __扣住: boolean }).__扣住 = false; });
    await page.waitForFunction(() => (window as unknown as { __调?: unknown[] }).__调?.length, null, { timeout: 15000 });
    const 调 = await page.evaluate(() => (window as unknown as { __调: [string, { 客户: { name: string }; 联系人: { phone: string } }][] }).__调[0]);
    expect(调[1].客户.name).toBe("示例杭州公司");
    expect(调[1].联系人.phone).toBe("13900000066");
  } finally { await page.close(); }
});

it("点建好后查客户名还在等服务端：这期间打的字也进提交，查过的名字是最后这一版", async () => {
  const page = await 开(1280, { __开关: "锁开", __标题: "新线索", __市场: true, __本人线: "内贸", __首等: 100, __名等: 3000 });
  try {
    const 框 = await 填齐到建好(page);
    await 框.getByLabel("号码", { exact: true }).fill("13900000066");
    await 框.getByRole("button", { name: /^(保\s?存|新建客户)$/ }).click(); // 查号 100ms → 查名 3000ms
    await page.waitForFunction(() => (window as unknown as { __查名?: string[] }).__查名?.length, null, { timeout: 8000 });
    const 名 = 框.getByLabel("客户名称");
    await 名.click();
    await 名.press("End");
    await 名.pressSequentially("杭州公司", { delay: 50 });
    await page.waitForFunction(() => (window as unknown as { __调?: unknown[] }).__调?.length, null, { timeout: 12000 });
    const 得 = await page.evaluate(() => { const w = window as unknown as { __调: [string, { 客户: { name: string }; 联系人: { phone: string } }][]; __查名: string[] }; return { 提交: w.__调[0][1], 末查: w.__查名[w.__查名.length - 1] }; });
    expect(得.提交.客户.name).toBe("示例杭州公司");
    expect(得.提交.联系人.phone).toBe("13900000066");
    expect(得.末查).toBe("示例杭州公司");
  } finally { await page.close(); }
});

it("查名等待期间清空联系人职务，提交不该带回旧字", async () => {
  const page = await 开(1280, { __开关: "锁开", __标题: "新线索", __市场: true, __本人线: "内贸", __首等: 100, __后等: 100, __名等: 3000 });
  try {
    const 框 = await 填齐到建好(page);
    await 框.getByLabel("联系人姓名").fill("示例旧名");
    await 框.getByLabel("联系人电话").fill("13900000099");
    await 框.getByLabel("号码", { exact: true }).fill("13900000066");
    await 框.getByRole("button", { name: /^(保\s?存|新建客户)$/ }).click();
    await page.waitForFunction(() => (window as unknown as { __查名?: string[] }).__查名?.length === 2, null, { timeout: 8000 }); // 第 1 次是离开客户名格那下；第 2 次开始时查号已回来
    await page.waitForTimeout(300);
    await 框.getByLabel("联系人电话").fill("");
    await page.waitForFunction(() => (window as unknown as { __调?: unknown[] }).__调?.length, null, { timeout: 12000 });
    const x = await page.evaluate(() => (window as unknown as { __调: [string, { 联系人: { phone: string } }][] }).__调[0][1]);
    expect(await 框.getByLabel("联系人电话").inputValue().catch(() => "框已关")).not.toBe("13900000099");
    expect(x.联系人.phone).toBe("");
  } finally { await page.close(); }
});

it("等查名这一阵把沟通内容删空：不提交、那一格标红；补上再连点两下只建一位", async () => {
  const page = await 开(1280, { __开关: "锁开", __标题: "新线索", __市场: true, __本人线: "内贸", __首等: 100, __名等: 2000 });
  try {
    const 框 = await 填齐到建好(page);
    await 框.getByLabel("号码", { exact: true }).fill("13900000066");
    const 保存 = 框.getByRole("button", { name: /^(保\s?存|新建客户)$/ });
    await 保存.click();
    await page.waitForFunction(() => (window as unknown as { __查名?: string[] }).__查名?.length, null, { timeout: 8000 });
    await 框.getByLabel("沟通内容").fill("");
    await page.waitForTimeout(3500); // 查名回来之后
    expect(await page.evaluate(() => (window as unknown as { __调?: unknown[] }).__调?.length ?? 0)).toBe(0);
    expect(await 框.getByText("请填写这次沟通的内容").count()).toBe(1);
    expect(await 框.getByLabel("沟通内容").evaluate((e) => e === document.activeElement)).toBe(true);
    await 框.getByLabel("沟通内容").fill("示例沟通");
    await 保存.dblclick();
    await page.waitForFunction(() => (window as unknown as { __调?: unknown[] }).__调?.length, null, { timeout: 8000 });
    await page.waitForTimeout(2500);
    expect(await page.evaluate(() => (window as unknown as { __调: unknown[] }).__调.length)).toBe(1);
  } finally { await page.close(); }
});

it("先查过旧号，改成新号直接点保存，联系人电话该是新号", async () => {
  const page = await 开(1280, { __开关: "锁开", __标题: "新线索", __市场: true, __本人线: "内贸", __首等: 50, __后等: 600 });
  try {
    const 框 = await 填齐到建好(page);
    const 号 = 框.getByLabel("号码", { exact: true });
    await 号.fill("13900000066"); await 号.blur();
    await page.waitForTimeout(800);
    expect(await 框.getByLabel("联系人电话").inputValue()).toBe("13900000066");
    await 号.fill("13900000077");
    await 框.getByRole("button", { name: /^(保\s?存|新建客户)$/ }).click();
    await page.waitForFunction(() => (window as unknown as { __调?: unknown[] }).__调?.length, null, { timeout: 8000 });
    const x = await page.evaluate(() => (window as unknown as { __调: [string, { 客户: { phone: string }; 联系人: { phone: string } }][] }).__调[0][1]);
    expect([x.客户.phone, x.联系人.phone]).toEqual(["13900000077", "13900000077"]);
  } finally { await page.close(); }
});

it("非企业版：查重等服务端这一阵打的客户名不被旧稿盖掉，号码改了不串号", async () => {
  const page = await 开(1280, { __开关: "锁开", __标题: "新线索", __团队: true, __首等: 800 });
  try {
    const 框 = page.getByRole("dialog");
    await 框.getByLabel("客户电话").fill("13900000066");
    await 框.getByLabel("客户电话").blur();
    const 名 = 框.getByLabel("客户名称");
    await 名.click();
    await 名.pressSequentially("示例杭州公司", { delay: 100 });
    await page.waitForTimeout(500);
    expect(await 名.inputValue()).toBe("示例杭州公司");
    expect(await 框.getByLabel("联系人电话").inputValue()).toBe("13900000066");
  } finally { await page.close(); }
});

it("非企业版：等查重这一阵改了号码，旧号码不串进联系人电话", async () => {
  const page = await 开(1280, { __开关: "锁开", __标题: "新线索", __团队: true, __首等: 800 });
  try {
    const 框 = page.getByRole("dialog");
    await 框.getByLabel("客户电话").fill("13900000066");
    await 框.getByLabel("客户电话").blur();
    await 框.getByLabel("客户电话").fill("13900000077"); // 等待期间改号码，不失焦
    await page.waitForTimeout(1500);
    expect(await 框.getByLabel("联系人电话").inputValue()).toBe("");
  } finally { await page.close(); }
});
