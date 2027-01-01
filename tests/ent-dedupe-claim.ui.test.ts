/**
 * 建档向导撞号面板：市场成员查重撞上公海客户（员工反馈 F-016；客户 11-19：「可以进行该公海项目/客户的领取，但……1.必须写沟通记录；2.只能自动分配」）。
 *   - 服务端说 市场可领：摆「按规则分配」，不摆「去领取」（公海页市场成员领不了）
 *   - 点开是记沟通那几格（沟通方式、时间、内容），没有「指定」「留给自己」；内容空着不能交
 *   - 新建线索项目那条路（用户 11-19「项目来源以每次新建的为主……项目对接人以录入为主」）：这次的渠道必填、不默认带客户来源；
 *     向导 / AI 卡上已选的渠道带进来当默认（仍可改）；向导选的是渠道触点的提示先找销售管理分配
 *     对接人先带出号码撞上的那位（选已有的就挂他，不填名字）；选「新的人」才填名字（必填）、职务
 *   - 框里一行客户名（超长省略号、悬停看全文）；取框数据失败：交的键提示就是失败原因
 *   - 草稿键不带号码；领成了不重查号码（重查是「重复」会记撞号台账、摆挂靠 / 协同），面板只剩「已领取」那句
 *   - 交上去只带号码（类型 + 值）、那条沟通、看到的客户 id、这次的渠道和录的对接人；领成了键收起、就地一行话
 *   - 只领旧项目那条路（框数据说 新建线索项目 = false）：没有渠道、对接人格
 *   - 没有 市场可领（销售等）照旧「去领取」；原负责人是我但服务端说可领（是客户创建人，用户 11-19「仅对创建人豁免」）也摆键、不摆「领不回」
 *   - Windows 1024 / 1280 / 1366、手机 375 / 390：框里不横向溢出，「领取并自动分配」点得中
 *   - 截图 / 录音（员工反馈 F-054）：内容框下有挑选块；挑了才交 要传附件，领成了凭票逐个传；有没传上的写一句、等点「知道了」再关；
 *     建档向导里已挑的附件带进来（仍可删）
 *   - 出口 C 交销售没人接（服务端回 没建）：不当失败——框关、草稿清掉、键收起，键后一行普通样式（不是红字）；框里沟通内容下提醒别写客户名和联系方式
 *   - Windows 1024 / 1280 / 1366：框里不横向溢出，「领取并自动分配」点得中
 *   - 撞号面板「在推项目 N 个」（客户 11-22 方案，只给市场成员、含 0）：服务端带 在推个数 才写那一句（向导面板、首页查重框都是），不带就没有；
 * 服务端规则见 ent-dedupe-claim.test.ts
 */
import { 选到 } from "./helpers/pick-option";
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";
import { 时间线动作桩 } from "./helpers/timeline-actions";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "ent-dedupe-claim", setup(b) { 时间线动作桩(b);
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){}});export const usePathname=()=>'/customers';");
  stub(/^next\/link$/, "export default function L({href,children,prefetch,...p}){return <a href={href} {...p}>{children}</a>}");
  stub(/follow-method-actions$/, 补全动作桩("src/actions/follow-method-actions.ts", "export const 沟通方式选项=async()=>null;export const 发起主体选项=async()=>null;export const 我常用的沟通方式=async()=>null;export const 沟通判定须知=async()=>window.__判定??null;", "async()=>null"));
  stub(/board-fill-action$|\/project-actions$|project-create-actions$|project-followup-actions$|^\.\.\/actions$/, "export const 建档向导=async(x)=>(window.__建档=x,{ok:true,customerId:'c1',projectId:'p1'});export const 建档只建客户=async()=>({ok:true,customerId:'c2',projectId:null});export const 补填项目底价=async()=>({ok:true});export const 项目沟通须知=async()=>({ok:false});");
  stub(/customer-check-actions$|customers\/actions$/, "export const checkDuplicate=async()=>null;export const 推荐人候选=async()=>[];");
  // 查号码：撞上公海里的「星河电子」；市场可领 / 原负责人是我 由用例设
  stub(/(^|\/)number-actions$/, 补全动作桩("src/actions/number-actions.ts", "export const 向导查号码=(...a)=>查号码(...a);export const 向导查客户名=(...a)=>查客户名(...a);export const 查号码=async(t,v)=>(await window.__查等,window.__查次=(window.__查次??0)+1,{ok:true,状态:'公海待捞',提示:'这个号码的客户在公海，本次录入已拦截，可去公海领取',值:v,撞:{id:'c7',name:'星河电子',school:null,salesOwnerName:'无负责人',createdAt:null,...(window.__编号?{customerNo:window.__编号}:{})},归属地:null,...(window.__可领?{市场可领:true}:{}),...(window.__我退的?{原负责人是我:true}:{}),...(window.__无效?{提示:'这个号码的客户已标无效，本次录入已拦截，要先恢复才能领取或分配',已标无效:true,...(window.__可恢复?{可恢复:true}:{})}:{}),...(window.__重复?{状态:'重复',提示:'销售甲某已有该客户信息',撞:{id:'c8',name:'星河电子',school:null,salesOwnerName:'销售甲某',createdAt:null},出口C:{负责人名:'销售甲某'},...(window.__挂靠?{挂靠:{撞号id:'z1',键类型:'手机号',客户状态:'沉睡',负责人:{姓名:'销售甲某'},...(window.__免填?{联系人免填:true}:{})}}:{})}:{}),...(window.__看不到?{撞:{id:null,name:null,school:null,salesOwnerName:'销售甲某',createdAt:null}}:{}),...(window.__在推!=null?{在推个数:window.__在推}:{})});export const 查客户名=async()=>({ok:true,撞:null});export const 确认重复咨询=async()=>({ok:true,提示:'已记下'});export const 申请恢复无效号码的客户=async(t,v)=>(window.__申请参数=[t,v],{ok:true,提示:'已通知系统管理员，恢复后会告诉你'});export const 恢复无效并重查=async(t,v)=>(window.__恢复参数=[t,v],window.__恢复回?window.__恢复回(v):{ok:true,提示:'已恢复成有效客户，可以照常领取或分配',查:{ok:true,状态:'公海待捞',提示:'这个号码的客户在公海，本次录入已拦截，可去公海领取',值:v,撞:{id:'c7',name:'星河电子',school:null,salesOwnerName:'无负责人',createdAt:null},归属地:null}});"));
  // 出口 C（重复咨询第一步）：框数据给负责人、渠道、撞上的联系人；交的时候记下参数（__C框 补框数据、__C回 换交的结果，由用例设）
  stub(/repeat-inquiry-actions$/, 补全动作桩("src/actions/repeat-inquiry-actions.ts", "export const 出口C框数据=async()=>({ok:true,负责人名:'销售甲某',渠道们:[{id:'ch1',name:'小红书|笔记',attr:null,platform:'小红书',active:true}],有撞上的联系人:true,...(window.__C框??{})});export const 出口C建线索=async(t,v,f,n)=>{window.__建=[t,v,f,n];window.__建次=(window.__建次??0)+1;return window.__C回??{ok:true,提示:'已转给该客户负责人 销售甲某 跟进（在其名下新建了一条线索），这次的沟通已记在上面；你在项目列表里能看到进度',负责人:'销售甲某'}};"));
  stub(/pool-claim-actions$|dedupe-claim-actions$|(^|\/)pool-actions$/, 补全动作桩("src/app/(app)/customers/pool-actions.ts", "export const 查重领取复制上一条=async(t,v,内容)=>{(window.__问||(window.__问=[])).push([t,v,内容]);return {ok:true,复制:!!window.__上一条&&内容.trim()===window.__上一条}};export const 查重领取框数据=async()=>window.__框??{ok:true,新建线索项目:true,客户名:'星河电子',渠道们:[{id:'ch1',name:'小红书|笔记',attr:null,platform:'小红书',active:true}],联系人们:[{id:'k1',name:'王经理',position:'采购'},{id:'k2',name:'李工',position:null}],默认对接人:'k1'};export const 查重领取=async(t,v,f,id,n,att,...给)=>{window.__领次=(window.__领次??0)+1;window.__领=[t,v,f,id,n,att,...给];return window.__回??{ok:true,提示:'已领取并自动分配给 销售甲某，沟通已记在项目「星河电子-咨询」上',接手人:'销售甲某',项目:'星河电子-咨询',为什么:''}};"));
  stub(/(^|\/)customer-pick$/, "export const 搜客户=async()=>[];");
  stub(/customer-project-actions$|customers\/\[id\]\/board-fill-action$|\/project-actions$/, 补全动作桩("src/actions/customer-project-actions.ts", "export const 新项目分配数据=async()=>({分配方式们:[],默认分配方式:0,是销售:false,客户业务线:'内贸',客户区域线:null,客户有地址:false});export const 建项目带走的项目=async()=>({项目数:0,项目:[]});"));
  stub(/same-number-actions$/, "export const 同号协同录入=async()=>({ok:true});");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

const 长名 = "某某超长国际贸易进出口集团股份有限公司华东区域分公司".repeat(3);

beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {建档弹窗} from '@/app/(app)/projects/new/ProjectWizard';import DedupeClaimKey from '@/components/customer/DedupeClaimKey';import DedupeKey from '@/app/(app)/dashboard/DedupeKey';import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';import {我Provider} from '@/lib/me-client';import {自动分配关Provider} from '@/lib/auto-assign-client';
    const 数据={users:[{id:'u1',name:'渠运某',email:'a'}],要下一步:false,企业:{渠道们:[{id:'ch1',name:'小红书|笔记',attr:null,platform:'小红书',active:true}],节点们:['潜客培育','线索验证','线索推进'],分配方式们:[{i:0,名:'指定分配'},{i:1,名:'自动分配'}],默认分配方式:1,是销售:false,按区域:true,本人线:null,客户只给自己:false}};
    const 单独=window.__单独;
    createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}><自动分配关Provider value={!!window.__自动关}><我Provider value={{id:'u1',name:'渠运某'}}>{window.__查重框?<div style={{padding:'200px 20px 0'}}><DedupeKey 宽/></div>:单独?<div><DedupeClaimKey 类型="手机号" 值="13905712266" 渠道={单独.渠道} 触点={单独.触点}/></div>:<建档弹窗 open 标题="新建线索" 项目="锁开" 数据={数据} onClose={()=>{}}/>}</我Provider></自动分配关Provider></BusinessProvider></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"', "process.env.CRM_ENTERPRISE": '"1"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 选渠道(page: Page) {
  const 格 = page.getByRole("combobox", { name: "这次的渠道" });
  // 领取框打开的动画放完再点：动画里弹层对不准位置、点不中
  await expect.poll(() => page.locator(".ant-zoom-appear, .ant-zoom-enter, .ant-zoom-leave").count()).toBe(0);
  await 格.click();
  await 格.fill("笔记");
  const 项 = page.locator(".chan-picker-pop .ant-cascader-menu-item").filter({ hasText: "笔记" }).first();
  await 项.waitFor();
  await 项.click();
}

const 领键 = (page: Page) => page.getByRole("dialog").first().getByRole("button", { name: "分配并保存", exact: true });
const 为什么灰 = (键: import("playwright").Locator) => 键.locator("xpath=..").getAttribute("aria-description");
/** 本表单的渠道（T-1214：市场领取、重复咨询不再弹框，渠道、沟通取本表单） */
async function 选表单渠道(page: Page) {
  const 格 = page.getByRole("dialog").first().getByRole("combobox", { name: "渠道", exact: true });
  await expect.poll(() => page.locator(".ant-zoom-appear, .ant-zoom-enter, .ant-zoom-leave").count()).toBe(0);
  await 格.click();
  await 格.fill("笔记");
  const 项 = page.locator(".chan-picker-pop .ant-cascader-menu-item").filter({ hasText: "笔记" }).first();
  await 项.waitFor();
  await 项.click();
}
/** 向导里点「按规则分配」选中领取，返回判定行下面那几格 */
async function 选领取(page: Page) {
  await page.getByRole("dialog").first().getByTestId("dedupe-claim").click();
  const 表 = page.getByTestId("dedupe-claim-form");
  await 表.locator(".dc-claim-grid").waitFor({ state: "attached" }); // 框数据取回来了才有
  return 表;
}

async function 开(w: number, 设: Record<string, unknown> = {}): Promise<Page> {
  const page = await browser.newPage({ viewport: { width: w, height: typeof 设.__高 === "number" ? 设.__高 : 800 } }); page.setDefaultTimeout(5000);
  await page.route("http://dc.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://dc.test");
  await page.addStyleTag({ content: 读全局样式() });
  await page.evaluate((s) => { localStorage.clear(); Object.assign(window, s); }, 设);
  await page.addScriptTag({ content: bundle });
  if (设.__单独) { await page.getByTestId("dedupe-claim").waitFor(); return page; }
  if (设.__查重框) {
    await page.getByRole("button", { name: "查重" }).click();
    await page.getByLabel("要查的号码").fill("13905712266");
    await page.getByLabel("要查的号码").press("Enter");
    await page.locator(".home-dedupe .ant-alert").waitFor();
    return page;
  }
  const 框 = page.getByRole("dialog").first();
  await 框.getByLabel("号码", { exact: true }).fill("13905712266");
  await 框.getByLabel("号码", { exact: true }).press("Enter");
  if (设.__重复) { await 框.getByTestId("repeat-inquiry").waitFor(); return page; }
  await 框.getByText("星河电子").first().waitFor();
  return page;
}

it("市场可领：摆「按规则分配」不摆「去领取」；内容空着交不了；交上去只带号码 + 沟通 + 看到的客户 id，领成了键收起、就地一行话", async () => {
  const page = await 开(1280, { __可领: true });
  try {
    const 向导 = page.getByRole("dialog").first();
    expect(await 向导.getByRole("button", { name: "去领取" }).count()).toBe(0);
    expect([await 领键(page).isDisabled(), await 为什么灰(领键(page))]).toEqual([true, "先点上面的「按规则分配」"]);
    const 表 = await 选领取(page);
    expect(await page.getByRole("dialog").count()).toBe(1); // 不另弹框
    await 向导.getByTestId("market-recorded").locator(".sc-info").first().hover();
    await page.getByRole("tooltip").filter({ hasText: "只能自动分配" }).waitFor();
    // 没有指定 / 留给自己的选项
    expect(await 表.getByText(/指定|留给自己|负责人/).count()).toBe(0);
    expect(await 领键(page).isDisabled()).toBe(true);
    // 客户名写在判定行；对接人先带出号码撞上的王经理
    expect(await 向导.getByTestId("number-verdict").innerText()).toContain("星河电子");
    await expect.poll(() => 表.getByText("王经理（采购）", { exact: true }).count()).toBe(1);
    expect(await 表.getByTestId("dedupe-claim-contact-hint").innerText()).toContain("挂客户原有的这位联系人");
    // 渠道不默认带客户来源：没选还交不了，键上说缺什么
    await expect.poll(() => 为什么灰(领键(page))).toBe("请选这次的渠道");
    await 选表单渠道(page);
    await expect.poll(() => 为什么灰(领键(page))).toBe("请填写沟通内容：领取时必须写一条沟通记录");
    await 向导.getByLabel("沟通内容").fill("客户来电咨询报价");
    await expect.poll(() => 领键(page).isDisabled()).toBe(false);
    // 存草稿（本表单那份）键名不带号码
    expect(await page.evaluate(() => Object.keys(localStorage).some((k) => k.includes("13905712266")))).toBe(false);
    await 领键(page).click();
    await 向导.getByRole("status").filter({ hasText: "已领取并自动分配给 销售甲某" }).first().waitFor();
    const 领 = await page.evaluate(() => (window as unknown as { __领: unknown[] }).__领);
    expect(领[0]).toBe("手机号");
    expect(领[1]).toBe("13905712266");
    expect(领[2]).toMatchObject({ content: "客户来电咨询报价" });
    expect(领[3]).toBe("c7");
    expect(领[4]).toEqual({ 渠道: "ch1", 对接人: { 原id: "k1" } });
    // 没挑附件：不交 要传附件
    expect(领[5]).toBeUndefined();
    expect(领.length).toBe(6); // 自动分配开着：不带指定的人
    // 不重查号码；面板收成只剩「已领取」那句：没有领取键、去领取、打开它、挂靠 / 协同入口
    expect(await page.evaluate(() => (window as unknown as { __查次: number }).__查次)).toBe(1);
    expect(await 向导.getByTestId("dedupe-claim-done").innerText()).toBe("已领取并自动分配给 销售甲某，沟通已记在项目「星河电子-咨询」上");
    expect(await 向导.getByText("星河电子", { exact: true }).count()).toBe(0);
    for (const 键 of ["打开它", "去领取", "按规则分配", "申请挂靠", "分配并保存"]) expect(await 向导.getByRole("button", { name: 键 }).count(), 键).toBe(0);
    expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => (localStorage.getItem(k) ?? "").includes("客户来电咨询报价")).length)).toBe(0);
    // 改号码就清掉，按新号码再查；上一个号选过的领取不留
    await 向导.getByLabel("号码", { exact: true }).fill("13905712267");
    await 向导.getByLabel("号码", { exact: true }).press("Enter");
    await 向导.getByTestId("dedupe-claim").waitFor();
    expect(await 向导.getByTestId("dedupe-claim-done").count()).toBe(0);
    expect(await page.getByTestId("dedupe-claim-form").count()).toBe(0);
    expect(await 向导.getByTestId("dedupe-claim").getAttribute("aria-pressed")).toBe("false");
  } finally { await page.close(); }
});

it("状态条（E-843）：输入停下问服务端布尔，和上一条一字不差就说「和同客户上一条一字不差（复制），不算」；换一句就不说", async () => {
  const page = await 开(1280, { __可领: true, __上一条: "电话确认了方案时间下周再约", __判定: { 拦: true, 占位词: ["跟进"], 敷衍词: ["好的", "收到"], 门槛: { 字: 10, 词: 5 } } });
  try {
    await 选领取(page);
    const 向导 = page.getByRole("dialog").first();
    await 向导.getByLabel("沟通内容").fill("电话确认了方案时间下周再约");
    await expect.poll(() => 向导.getByTestId("follow-meaning").innerText()).toContain("和同客户上一条一字不差（复制），不算");
    expect(await page.evaluate(() => (window as unknown as { __问: unknown[][] }).__问)).toEqual([["手机号", "13905712266", "电话确认了方案时间下周再约"]]);
    await 向导.getByLabel("沟通内容").fill("电话确认了方案时间下周再约，对方说周三");
    await expect.poll(() => 向导.getByTestId("follow-meaning").count()).toBe(0);
  } finally { await page.close(); }
});

it("对接人换人：选李工就挂李工；选「新的人」用表单里的联系人姓名、职务另填，名字空着交不了", async () => {
  const page = await 开(1280, { __可领: true });
  try {
    const 向导 = page.getByRole("dialog").first();
    const 表 = await 选领取(page);
    await 选表单渠道(page);
    await 向导.getByLabel("沟通内容").fill("客户来电");
    const 选 = async (名: string) => {
      await 选到(page, 表.getByRole("combobox", { name: "对接人" }), 名);
    };
    await 选("李工");
    expect(await 表.getByLabel("对接人职务").count()).toBe(0);
    await expect.poll(() => 领键(page).isDisabled()).toBe(false);
    await 选("新的人");
    expect(await 表.getByTestId("dedupe-claim-contact-hint").innerText()).toContain("新建一位联系人");
    await expect.poll(() => 为什么灰(领键(page))).toBe("请填写新对接人的名字");
    await 向导.getByLabel("联系人姓名").fill("赵总");
    await 领键(page).click();
    await page.getByRole("status").filter({ hasText: "已领取" }).first().waitFor();
    const 领 = await page.evaluate(() => (window as unknown as { __领: unknown[] }).__领);
    expect(领[4]).toEqual({ 渠道: "ch1", 对接人: { 原id: null, 名字: "赵总", 职务: null } });
  } finally { await page.close(); }
});

it("AI 卡带进来的渠道名认得出就当默认（仍可改）；向导选的是渠道触点的给一句先找销售管理；取框数据失败交的键说原因", async () => {
  let page = await 开(1280, { __单独: { 渠道: { 名: "小红书|笔记" } } });
  try {
    await page.getByTestId("dedupe-claim").click();
    const 表 = page.getByTestId("dedupe-claim-form");
    await 表.getByLabel("沟通内容").fill("客户来电");
    const 交 = 表.getByRole("button", { name: "领取并自动分配" });
    await expect.poll(() => 交.isDisabled()).toBe(false);
    expect(await 表.getByTestId("dedupe-claim-touchpoint").count()).toBe(0);
    await 交.click();
    await page.getByRole("status").filter({ hasText: "已领取" }).waitFor();
    expect(await page.evaluate(() => (window as unknown as { __领: unknown[] }).__领[4])).toMatchObject({ 渠道: "ch1" });
  } finally { await page.close(); }
  page = await 开(1280, { __单独: { 渠道: { id: null }, 触点: "客户介绍" } });
  try {
    await page.getByTestId("dedupe-claim").click();
    const 表 = page.getByTestId("dedupe-claim-form");
    expect(await 表.getByTestId("dedupe-claim-touchpoint").innerText()).toContain("先找销售管理分配");
  } finally { await page.close(); }
  page = await 开(1280, { __单独: {}, __框: { ok: false, error: "「自动分配」已停用，查重领取只能自动分配；请找系统管理员" } });
  try {
    await page.getByTestId("dedupe-claim").click();
    const 表 = page.getByTestId("dedupe-claim-form");
    await 表.getByLabel("沟通内容").fill("客户来电");
    const 交 = 表.getByRole("button", { name: "领取并自动分配" });
    await expect.poll(() => 交.locator("xpath=..").getAttribute("aria-description")).toBe("「自动分配」已停用，查重领取只能自动分配；请找系统管理员");
    expect(await 交.isDisabled()).toBe(true);
  } finally { await page.close(); }
});

it("只领旧项目那条路（框数据说不新建）：没有对接人格、不要渠道，写了沟通就能交，不带新项目那几样", async () => {
  const page = await 开(1280, { __可领: true, __框: { ok: true, 新建线索项目: false, 客户名: "星河电子", 渠道们: [], 联系人们: [], 默认对接人: null } });
  try {
    const 表 = await 选领取(page);
    await page.getByRole("dialog").first().getByLabel("沟通内容").fill("客户来电");
    await expect.poll(() => 领键(page).isDisabled()).toBe(false);
    expect(await 表.getByRole("combobox", { name: "对接人" }).count()).toBe(0);
    await 领键(page).click();
    await page.getByRole("status").filter({ hasText: "已领取" }).first().waitFor();
    const 领 = await page.evaluate(() => (window as unknown as { __领: unknown[] }).__领);
    expect(领[4]).toBeUndefined();
  } finally { await page.close(); }
});

it("没领成（挑不到人、客户被别人领走）：就地红字说原因，填的字都在、键还在；改好再点能交上", async () => {
  const page = await 开(1280, { __可领: true, __回: { ok: false, error: "没有自动分出去：能接的销售都暂停或禁止了自动分配。这次没领，客户还在公海，沟通也没记；请找销售管理处理" } });
  try {
    const 向导 = page.getByRole("dialog").first();
    await 选领取(page);
    await 选表单渠道(page);
    await 向导.getByLabel("沟通内容").fill("客户来电");
    await 领键(page).click();
    await 向导.getByRole("alert").filter({ hasText: "这次没领" }).waitFor();
    expect(await 向导.getByLabel("沟通内容").inputValue()).toBe("客户来电");
    expect(await 向导.getByLabel("号码", { exact: true }).isDisabled()).toBe(false);
    await page.evaluate(() => { delete (window as unknown as { __回?: unknown }).__回; });
    // 收掉的转圈节点在桩页里会一直挂着（宽 0、透明），读屏名多一截 loading，按结尾认
    const 再点 = 向导.getByRole("button", { name: /分配并保存$/ });
    await expect.poll(() => 再点.isEnabled(), { timeout: 15_000 }).toBe(true);
    await expect.poll(() => 再点.locator(".ant-btn-loading-icon:not(.ant-btn-loading-icon-motion-leave)").count()).toBe(0);
    await 再点.click();
    await 向导.getByTestId("dedupe-claim-done").waitFor();
    expect(await 向导.getByRole("alert").filter({ hasText: "这次没领" }).count()).toBe(0);
    expect(await page.evaluate(() => (window as unknown as { __领次: number }).__领次)).toBe(2);
  } finally { await page.close(); }
});

it("连点两下只领一次；交着号码格锁住，领成了不能再点", async () => {
  const page = await 开(1280, { __可领: true });
  try {
    await page.evaluate(() => { const w = window as unknown as { __回: unknown; __放: (v: unknown) => void }; w.__回 = new Promise((r) => { w.__放 = r; }); });
    const 向导 = page.getByRole("dialog").first();
    await 选领取(page);
    await 选表单渠道(page);
    await 向导.getByLabel("沟通内容").fill("客户来电");
    await expect.poll(() => 领键(page).isDisabled()).toBe(false);
    await 领键(page).evaluate((b: HTMLElement) => { b.click(); b.click(); });
    await expect.poll(() => 向导.getByLabel("号码", { exact: true }).isDisabled()).toBe(true);
    // 和销售领取同一套：查重键、附件一起锁
    expect(await 向导.getByRole("button", { name: "查重" }).isDisabled()).toBe(true);
    expect(await 向导.getByTestId("wizard-attachments").locator("input[type=file]").isDisabled()).toBe(true);
    await page.evaluate(() => (window as unknown as { __放: (v: unknown) => void }).__放({ ok: true, 提示: "已领取并自动分配给 销售甲某", 接手人: "销售甲某", 项目: "p", 为什么: "" }));
    await 向导.getByTestId("dedupe-claim-done").waitFor();
    expect(await page.evaluate(() => (window as unknown as { __领次: number }).__领次)).toBe(1);
    expect(await 向导.getByLabel("号码", { exact: true }).isDisabled()).toBe(false);
  } finally { await page.close(); }
});

it("没有 市场可领（销售等）：照旧「去领取」，不摆按规则分配", async () => {
  const page = await 开(1280);
  try {
    const 向导 = page.getByRole("dialog").first();
    await 向导.getByRole("button", { name: "去领取" }).waitFor();
    expect(await 向导.getByTestId("dedupe-claim").count()).toBe(0);
  } finally { await page.close(); }
});

it("原负责人是我、服务端说可领（是客户创建人）：摆键，不摆「领不回」那句", async () => {
  const page = await 开(1280, { __可领: true, __我退的: true });
  try {
    const 向导 = page.getByRole("dialog").first();
    await 向导.getByTestId("dedupe-claim").waitFor();
    expect(await 向导.getByText("是你退回公海的").count()).toBe(0);
  } finally { await page.close(); }
});

it("首页查重小框：原负责人是我（自己退回公海的）给提示、不给打不开的客户链接；没标的别人照旧是链接（电脑 1280、手机 375 / 390）", async () => {
  for (const w of [1280, 375, 390]) {
    const 我退 = await 开(w, { __查重框: true, __我退的: true });
    try {
      const 框 = 我退.locator(".home-dedupe .ant-alert");
      const 字 = await 框.innerText();
      expect(字).toContain("星河电子");
      expect(字).toContain("是你退回公海的，还在冷却期，原负责人暂时不能领回");
      expect(字).not.toContain("可去公海领取");
      expect(await 框.locator("a").count()).toBe(0);
      expect(await 框.getByTestId("dedupe-claim").count()).toBe(0);
      for (const 键 of ["去领取", "领取并记沟通"]) expect(await 框.getByRole("button", { name: 键 }).count(), 键).toBe(0);
      expect(await 我退.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    } finally { await 我退.close(); }
    const 别人 = await 开(w, { __查重框: true });
    try {
      const 框 = 别人.locator(".home-dedupe .ant-alert");
      expect(await 框.innerText()).toContain("可去公海领取");
      expect(await 框.innerText()).not.toContain("是你退回公海的");
      expect(await 框.locator("a[href='/customers/c7']").count()).toBe(1);
    } finally { await 别人.close(); }
  }
});

it("Windows 1024 / 1280 / 1366（768 高）、手机 375 / 390：领取那几格不横向溢出，「分配并保存」点得中", async () => {
  for (const [w, h] of [[1024, 768], [1280, 768], [1366, 768], [375, 812], [390, 844]]) {
    const page = await 开(w, { __可领: true, __高: h, __框: { ok: true, 新建线索项目: true, 客户名: 长名, 渠道们: [{ id: "ch1", name: "小红书|笔记", attr: null, platform: "小红书", active: true }], 联系人们: [{ id: "k1", name: "王经理", position: "采购" }], 默认对接人: null } });
    try {
      const 向导 = page.getByRole("dialog").first();
      const 表 = await 选领取(page);
      await 选表单渠道(page);
      await 向导.getByLabel("沟通内容").fill(长名);
      // 默认对接人认不出：停在「新的人」
      await 向导.getByLabel("联系人姓名").fill(长名.slice(0, 40));
      await 表.getByLabel("对接人职务").fill(长名.slice(0, 100));
      await expect.poll(() => 领键(page).isDisabled()).toBe(false);
      const 量 = await 领键(page).evaluate((键) => {
        const f = document.querySelector("[data-testid=dedupe-claim-form]") as HTMLElement;
        键.scrollIntoView({ block: "center" });
        const r = 键.getBoundingClientRect();
        const 点 = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return { 页: document.documentElement.scrollWidth <= window.innerWidth, 框: f.scrollWidth <= f.clientWidth + 1, 点得中: !!点 && 键.contains(点) };
      });
      expect(量, `宽 ${w}`).toEqual({ 页: true, 框: true, 点得中: true });
    } finally { await page.close(); }
  }
});

it("自动分配关着（T-0811）：行里的键是「领取并指定分配」，不选人交不了，交上去带选的人；没人可选说清找谁；电脑和手机都不横向溢出", async () => {
  const 框 = (选项: unknown[], 说明 = "按分配方向（内贸）只能指定给内贸事业部的销售、销售管理") => ({ ok: true, 新建线索项目: true, 客户名: 长名, 渠道们: [{ id: "ch1", name: "小红书|笔记", attr: null, platform: "小红书", active: true }], 联系人们: [{ id: "k1", name: "王经理", position: "采购" }], 默认对接人: "k1", 指定: { 选项, 说明 } });
  for (const [w, h] of [[1280, 768], [1366, 768], [375, 812], [390, 844]]) {
    const page = await 开(w, { __自动关: true, __可领: true, __高: h, __框: 框([{ value: "s1", label: "销售甲某" }, { value: "s2", label: "销售乙某（暂停接收）", disabled: true }]) });
    try {
      const 向导 = page.getByRole("dialog").first();
      expect(await page.getByTestId("dedupe-claim").innerText()).toBe("领取并指定分配");
      expect(await page.getByTestId("dedupe-claim-tip").innerText()).not.toContain("自动分配");
      const 表 = await 选领取(page);
      await 选表单渠道(page);
      await 向导.getByLabel("沟通内容").fill("客户来电咨询报价");
      await expect.poll(async () => [await 领键(page).isDisabled(), await 为什么灰(领键(page))]).toEqual([true, "请选分给哪位销售"]);
      expect(await 表.innerText()).not.toContain("自动分配");
      await 表.getByRole("combobox", { name: "分给谁" }).click();
      await page.locator(".ant-select-item-option-disabled").filter({ hasText: "销售乙某（暂停接收）" }).waitFor();
      await 选到(page, 表.getByRole("combobox", { name: "分给谁" }), "销售甲某");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `宽 ${w}`).toBe(true);
      await 领键(page).click();
      await expect.poll(() => page.evaluate(() => (window as unknown as { __领?: unknown[] }).__领?.[6])).toBe("s1");
    } finally { await page.close(); }
  }
  const page = await 开(1280, { __自动关: true, __可领: true, __框: 框([], "没有内贸线的可选同事，请找销售管理或总管理员从公海分配") });
  try {
    await 选领取(page);
    await page.getByTestId("dedupe-claim-designate-hint").filter({ hasText: "请找销售管理" }).waitFor();
    expect(await 领键(page).isDisabled()).toBe(true);
  } finally { await page.close(); }
});

/** 接住上传：按次序回（ok = 200 带附件，不然 403 带那句话）；记下每次的票头和文件名 */
async function 接上传(page: Page, 回们: boolean[]) {
  const 收: { 票: string | null; 名: string | null }[] = [];
  await page.route("http://dc.test/api/attachments**", (r) => {
    const u = new URL(r.request().url());
    收.push({ 票: r.request().headers()["x-first-follow-ticket"] ?? null, 名: u.searchParams.get("name") });
    const ok = 回们[收.length - 1] ?? true;
    return ok
      ? r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ 附件: { id: `a${收.length}`, name: u.searchParams.get("name"), mime: "image/png", size: 10 } }) })
      : r.fulfill({ status: 403, contentType: "application/json", body: JSON.stringify({ error: "只有负责人或记这条沟通的人能传附件" }) });
  });
  return 收;
}
const 一张图 = (名: string) => ({ name: 名, mimeType: "image/png", buffer: Buffer.from(`\x89PNG ${名}`) });
const 领成带票 = { ok: true, 提示: "已领取并自动分配给 销售甲某，沟通已记在项目「星河电子-咨询」上", 接手人: "销售甲某", 项目: "星河电子-咨询", 为什么: "", 首条附件票: { followUpId: "f9", 票: "tk-jia" } };

it("截图 / 录音（F-054）：表单里挑的带上；交 要传附件、凭票逐个传；有没传上的写一句，领只领一次", async () => {
  const page = await 开(1280, { __可领: true, __回: 领成带票 });
  try {
    const 收 = await 接上传(page, [true, false]);
    const 向导 = page.getByRole("dialog").first();
    await 向导.getByTestId("wizard-attachments").locator("input[type=file]").setInputFiles([一张图("一.png"), 一张图("二.png")]);
    await 向导.getByTestId("wizard-attachments").getByText("二.png").waitFor();
    await 选领取(page);
    await 选表单渠道(page);
    await 向导.getByLabel("沟通内容").fill("客户来电，发了需求截图");
    await 领键(page).click();
    const 话 = 向导.getByTestId("dedupe-claim-done");
    await 话.waitFor();
    expect(await 话.innerText()).toBe("已领取并自动分配给 销售甲某，沟通已记在项目「星河电子-咨询」上；领好了，2 个截图 / 录音传上 1 个，1 个没传上（只有负责人或记这条沟通的人能传附件），请让负责人 销售甲某 在这条沟通上补传");
    const 领 = await page.evaluate(() => (window as unknown as { __领: unknown[] }).__领);
    expect(领[5]).toBe(true);
    expect(收).toEqual([{ 票: "tk-jia", 名: "一.png" }, { 票: "tk-jia", 名: "二.png" }]);
    // 已经领成：没有第二次领取的键
    expect(await 向导.getByRole("button", { name: "分配并保存" }).count()).toBe(0);
    expect(await 向导.getByTestId("dedupe-claim").count()).toBe(0);
    expect(await page.evaluate(() => (window as unknown as { __领次: number }).__领次)).toBe(1);
  } finally { await page.close(); }
});

it("截图 / 录音全传上：框直接关、那句带上挂了几个；带进来的可以删掉不传；没回票的写一句没拿到上传凭据，右上角关掉也按领成了收", async () => {
  let page = await 开(1280, { __单独: { 渠道: { 名: "小红书|笔记" } }, __回: 领成带票 });
  try {
    const 收 = await 接上传(page, [true]);
    await page.getByTestId("dedupe-claim").click();
    const 表 = page.getByTestId("dedupe-claim-form");
    const 格 = 表.getByTestId("dedupe-claim-attachments");
    await 格.locator("input[type=file]").setInputFiles([一张图("一.png"), 一张图("二.png")]);
    // 一次选两个两个都挑上（原来逐个 on改 只剩最后一个）；删掉一个不传
    await 格.getByText("一.png").waitFor();
    await 格.getByRole("button", { name: "不传 二.png" }).click();
    await 表.getByLabel("沟通内容").fill("客户来电");
    const 交 = 表.getByRole("button", { name: "领取并自动分配" });
    await expect.poll(() => 交.isDisabled()).toBe(false);
    await 交.click();
    await page.getByRole("status").filter({ hasText: "1 个截图 / 录音已挂上" }).waitFor();
    expect(收).toEqual([{ 票: "tk-jia", 名: "一.png" }]);
    await expect.poll(() => page.getByTestId("dedupe-claim-form").count()).toBe(0);
    expect(await page.getByTestId("dedupe-claim").count()).toBe(0);
  } finally { await page.close(); }
  page = await 开(1280, { __单独: { 渠道: { 名: "小红书|笔记" } }, __回: { ...领成带票, 首条附件票: undefined } });
  try {
    const 收 = await 接上传(page, []);
    await page.getByTestId("dedupe-claim").click();
    const 表 = page.getByTestId("dedupe-claim-form");
    await 表.getByTestId("dedupe-claim-attachments").locator("input[type=file]").setInputFiles([一张图("一.png")]);
    await 表.getByLabel("沟通内容").fill("客户来电");
    const 交 = 表.getByRole("button", { name: "领取并自动分配" });
    await expect.poll(() => 交.isDisabled()).toBe(false);
    await 交.click();
    await 表.getByTestId("dedupe-claim-att-failed").filter({ hasText: "没拿到上传凭据，请让负责人 销售甲某 在这条沟通上补传" }).waitFor();
    expect(收).toEqual([]);
    await page.locator(".ant-modal-close").click();
    await page.getByRole("status").filter({ hasText: "已领取并自动分配给 销售甲某" }).waitFor();
    expect(await page.getByTestId("dedupe-claim").count()).toBe(0);
  } finally { await page.close(); }
});

it("交着（查重领取还没回）：挑选块灰掉、粘贴不收；右上角关闭键不在、Esc 关不掉", async () => {
  const page = await 开(1280, { __单独: { 渠道: { 名: "小红书|笔记" } } });
  try {
    // 让 查重领取 挂起不返回：一直停在交着
    await page.evaluate(() => { (window as unknown as { __回: unknown }).__回 = new Promise(() => {}); });
    await page.getByTestId("dedupe-claim").click();
    const 表 = page.getByTestId("dedupe-claim-form");
    const 格 = 表.getByTestId("dedupe-claim-attachments");
    await 格.locator("input[type=file]").setInputFiles([一张图("一.png")]);
    await 格.getByText("一.png").waitFor();
    await 表.getByLabel("沟通内容").fill("客户来电");
    const 交 = 表.getByRole("button", { name: "领取并自动分配" });
    await expect.poll(() => 交.isDisabled()).toBe(false);
    await 交.click();
    await expect.poll(() => 格.getByRole("button", { name: "加截图 / 录音" }).isDisabled()).toBe(true);
    expect(await 格.getByRole("button", { name: "不传 一.png" }).isDisabled()).toBe(true);
    expect(await 格.locator("input[type=file]").isDisabled()).toBe(true);
    expect(await 格.locator("[data-paste-upload]").count()).toBe(0);
    expect(await page.locator(".ant-modal-close").count()).toBe(0);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(400);
    expect(await page.getByTestId("dedupe-claim-form").count()).toBe(1);
    expect(await 格.getByText("一.png").count()).toBe(1);
  } finally { await page.close(); }
});

it("出口 C（重复咨询第一步）：撞上同事名下的客户、服务端给了 出口C，摆「在 X 名下新建线索」；不弹框、不列联系人名字，表单里渠道、沟通齐了才能交，交上去只带号码 + 沟通 + 渠道 / 对接人 / 看到的负责人；建成了键收起", async () => {
  const page = await 开(1024, { __重复: true });
  try {
    const 向导 = page.getByRole("dialog").first();
    const 键 = 向导.getByTestId("repeat-inquiry");
    expect(await 键.innerText()).toBe("在销售甲某名下新建线索");
    const 判定行 = await 向导.getByTestId("number-verdict").innerText();
    expect(判定行).toContain("负责人是销售甲某");
    expect(判定行).not.toContain("本次不能录入");
    const 表 = page.getByTestId("repeat-inquiry-form");
    await 表.locator(".dc-claim-grid").waitFor();
    await 向导.getByTestId("repeat-inquiry-explain").hover();
    await page.getByRole("tooltip").filter({ hasText: "老客户重复咨询" }).waitFor();
    expect(await 表.getByText("王经理").count()).toBe(0);
    expect(await 表.getByTestId("repeat-inquiry-contact-hint").innerText()).toContain("号码对应的那位联系人");
    expect(await page.getByRole("dialog").count()).toBe(1);
    expect(await 键.isDisabled()).toBe(true);
    await 向导.getByLabel("沟通内容").fill("老客户来电问新一期报价");
    await expect.poll(() => 为什么灰(键)).toBe("请选这次的渠道");
    await 选表单渠道(page);
    await expect.poll(() => 键.isDisabled()).toBe(false);
    await 键.evaluate((b: HTMLElement) => { b.click(); b.click(); });
    await 向导.getByRole("status").filter({ hasText: "已转给该客户负责人 销售甲某 跟进" }).first().waitFor();
    expect(await page.evaluate(() => (window as unknown as { __建次: number }).__建次)).toBe(1); // 连点只建一条线索
    const 建 = await page.evaluate(() => (window as unknown as { __建: unknown[] }).__建);
    expect(建.slice(0, 2)).toEqual(["手机号", "13905712266"]);
    expect(建[2]).toMatchObject({ content: "老客户来电问新一期报价" });
    expect(建[3]).toEqual({ 渠道: "ch1", 对接人: { 撞上的: true }, 负责人名: "销售甲某" });
    expect(await 向导.getByTestId("repeat-inquiry").count()).toBe(0);
    // 1024 宽：框不出横向滚动
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  } finally { await page.close(); }
});

it("出口 C 交销售没人接：框里先说清、沟通内容下提醒别写客户名和联系方式，键写「提交并通知」；交了服务端回没建（记了台账、发了通知）= 不当失败：框关、草稿清掉、键收起，一行普通样式的话", async () => {
  const 预告 = "客户负责人现在接不了新线索：交了不会直接建线索，会通知直属上级手动指定跟进的人";
  const 话 = "客户负责人现在接不了新线索，这次没建；已通知直属上级手动指定";
  const page = await 开(1024, { __重复: true, __C框: { 交销售: true, 没人接: 预告 }, __C回: { ok: true, 没建: true, 提示: 话 } });
  try {
    const 向导 = page.getByRole("dialog").first();
    const 表 = page.getByTestId("repeat-inquiry-form");
    expect(await 表.getByTestId("repeat-inquiry-no-taker").innerText()).toBe(预告);
    expect(await 表.getByTestId("repeat-inquiry-content-hint").innerText()).toBe("这段会给直属上级 / 系统管理员看，别写客户名和联系方式");
    await 向导.getByLabel("沟通内容").fill("老客户来电问新一期报价");
    await 选表单渠道(page);
    const 草稿们 = () => page.evaluate(() => Object.keys(localStorage).filter((k) => (localStorage.getItem(k) ?? "").includes("老客户来电问新一期报价")).length);
    await expect.poll(草稿们).toBe(1);
    await 向导.getByRole("button", { name: "提交并通知" }).click();
    const 行 = 向导.getByRole("status").filter({ hasText: 话 });
    await 行.first().waitFor();
    expect(await 行.first().getAttribute("class")).not.toContain("cu-said-err");
    // 不是红字（撞号面板整块是 antd 的错误提示框，键和这行话都摆在里面；看的是这行话自己的样式）
    expect(await page.locator(".cu-said-err").filter({ hasText: "这次没建" }).count()).toBe(0);
    await expect.poll(() => page.getByTestId("repeat-inquiry-form").count()).toBe(0);
    expect(await 向导.getByTestId("repeat-inquiry").count()).toBe(0);
    expect(await 草稿们()).toBe(0);
  } finally { await page.close(); }
});

it("撞号面板「在推项目 N 个」：服务端带了在推个数（市场成员）才写，含 0；不带（不是市场成员）没有这一句；只有个数", async () => {
  // 建档向导（新建线索）撞上同事客户
  for (const [在推, 该有] of [[0, "在推项目 0 个"], [3, "在推项目 3 个"], [null, null]] as const) {
    const page = await 开(1024, { __重复: true, ...(在推 != null ? { __在推: 在推 } : {}) });
    try {
      const 面板 = page.getByRole("dialog").first().getByTestId("number-verdict").filter({ hasText: "星河电子" }).first();
      const 字 = await 面板.innerText();
      if (该有) expect(字).toContain(`负责人是销售甲某 · ${该有}`);
      else expect(字).not.toContain("在推项目");
    } finally { await page.close(); }
  }
  // 撞上公海客户（市场可领）：向导面板同样写
  const 公海 = await 开(1024, { __可领: true, __在推: 0 });
  try {
    expect(await 公海.getByRole("dialog").first().getByTestId("number-verdict").filter({ hasText: "星河电子" }).first().innerText()).toContain("在公海 · 在推项目 0 个");
  } finally { await 公海.close(); }
});

it("首页查重框（电脑 1280、手机 375）：撞上看不到的同事客户也写「在推项目 N 个」，不带客户名；公海可领那一格写在领取键上面；不带个数时没有这一句", async () => {
  for (const w of [1280, 375]) {
    const page = await 开(w, { __查重框: true, __重复: true, __看不到: true, __在推: 0 });
    try {
      const 框 = page.locator(".home-dedupe .ant-alert");
      const 字 = await 框.innerText();
      expect(字).toContain("在推项目 0 个");
      expect(字).not.toContain("星河电子");
      await 框.getByTestId("repeat-inquiry").waitFor();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    } finally { await page.close(); }
  }
  const 看得到 = await 开(1280, { __查重框: true, __重复: true, __在推: 2 });
  try {
    expect(await 看得到.locator(".home-dedupe .ant-alert").innerText()).toContain("星河电子 · 在 销售甲某 名下 · 在推项目 2 个");
  } finally { await 看得到.close(); }
  const 公海 = await 开(1280, { __查重框: true, __可领: true, __在推: 1 });
  try {
    const 框 = 公海.locator(".home-dedupe .ant-alert");
    expect(await 框.innerText()).toContain("在推项目 1 个");
    await 框.getByTestId("dedupe-claim").waitFor();
  } finally { await 公海.close(); }
  const 不带 = await 开(1280, { __查重框: true, __重复: true });
  try {
    expect(await 不带.locator(".home-dedupe .ant-alert").innerText()).not.toContain("在推项目");
  } finally { await 不带.close(); }
});

it("已标无效（X-137）：向导、首页查重框都提示「已标无效」、不摆领取；有权限的摆「恢复有效」，点了恢复、面板回普通公海；没权限的只说找谁", async () => {
  // 建档向导：有权限
  const 有 = await 开(1280, { __无效: true, __可恢复: true });
  try {
    const 向导 = 有.getByRole("dialog").first();
    expect(await 向导.innerText()).toContain("已标无效");
    for (const 键 of ["去领取", "按规则分配"]) expect(await 向导.getByRole("button", { name: 键 }).count(), 键).toBe(0);
    await 向导.getByTestId("restore-invalid").click();
    await 有.locator(".inlc-yes").click();
    // 按新结论摆：回到普通公海待捞，有「去领取」，不再是已标无效（键跟着卸掉，同「从回收站捞回」）
    await 向导.getByRole("button", { name: "去领取" }).waitFor();
    expect(await 有.evaluate(() => (window as unknown as { __恢复参数: string[] }).__恢复参数)).toEqual(["手机号", "13905712266"]);
    expect(await 向导.getByTestId("restore-invalid").count()).toBe(0);
  } finally { await 有.close(); }
  // 建档向导：没权限
  const 无 = await 开(1280, { __无效: true });
  try {
    const 向导 = 无.getByRole("dialog").first();
    expect(await 向导.innerText()).toContain("请找系统管理员恢复");
    expect(await 向导.getByTestId("restore-invalid").count()).toBe(0);
    expect(await 向导.getByRole("button", { name: "去领取" }).count()).toBe(0);
    // E-593 第六件：没权限的摆「申请恢复这个客户」，点了只带号码（类型 + 值）
    await 向导.getByTestId("request-restore").click();
    await 向导.getByText("已通知系统管理员，恢复后会告诉你").waitFor();
    expect(await 无.evaluate(() => (window as unknown as { __申请参数: string[] }).__申请参数)).toEqual(["手机号", "13905712266"]);
  } finally { await 无.close(); }
  // 有权限的不摆申请键（他自己就能恢复）
  const 有2 = await 开(1280, { __无效: true, __可恢复: true });
  try { expect(await 有2.getByRole("dialog").first().getByTestId("request-restore").count()).toBe(0); } finally { await 有2.close(); }
  // 首页「+」查重框
  const 框有 = await 开(1280, { __查重框: true, __无效: true, __可恢复: true });
  try {
    expect(await 框有.locator(".home-dedupe").innerText()).toContain("已标无效");
    expect(await 框有.locator(".home-dedupe").innerText()).not.toContain("本次录入已拦截");
    await 框有.getByTestId("restore-invalid").waitFor();
  } finally { await 框有.close(); }
  // 390 宽：恢复键 + 恢复后的提示能换行、不撑破面板（Z6 r3）
  const 窄 = await 开(390, { __查重框: true, __无效: true, __可恢复: true });
  try {
    await 窄.getByTestId("restore-invalid").waitFor();
    expect(await 窄.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(await 窄.evaluate(() => { const 框 = document.querySelector(".home-dedupe .ant-alert")!.getBoundingClientRect(); const 键 = document.querySelector('[data-testid="restore-invalid"]')!.getBoundingClientRect(); return 键.right <= 框.right + 1; })).toBe(true);
  } finally { await 窄.close(); }
  // 390 宽：申请键 + 提示不撑破面板
  const 窄无 = await 开(390, { __查重框: true, __无效: true });
  try {
    await 窄无.getByTestId("request-restore").click();
    await 窄无.getByText("已通知系统管理员，恢复后会告诉你").waitFor();
    expect(await 窄无.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(await 窄无.evaluate(() => { const 框 = document.querySelector(".home-dedupe .ant-alert")!.getBoundingClientRect(); const 键 = document.querySelector('[data-testid="request-restore"]')!.getBoundingClientRect(); return 键.right <= 框.right + 1; })).toBe(true);
  } finally { await 窄无.close(); }
  const 框无 = await 开(1280, { __查重框: true, __无效: true });
  try {
    expect(await 框无.locator(".home-dedupe").innerText()).toContain("请找系统管理员恢复");
    expect(await 框无.getByTestId("restore-invalid").count()).toBe(0);
    await 框无.getByTestId("request-restore").click();
    await 框无.getByText("已通知系统管理员，恢复后会告诉你").waitFor();
    expect(await 框无.evaluate(() => (window as unknown as { __申请参数: string[] }).__申请参数)).toEqual(["手机号", "13905712266"]);
  } finally { await 框无.close(); }
});

it("已标无效、点恢复时别人已先恢复（Z6 r6）：向导和首页查重框都显示服务端那句（向导去开头图标），改号码重查后不再显示", async () => {
  const 回 = `(v)=>({ok:true,已不在:true,提示:'⚠️ 已被别人恢复，现在是公海待捞',查:{ok:true,状态:'公海待捞',提示:'这个号码的客户在公海，本次录入已拦截，可去公海领取',值:v,撞:{id:'c7',name:'星河电子',school:null,salesOwnerName:'无负责人',createdAt:null},归属地:null}})`;
  const 点恢复 = async (page: Page, 面: import("playwright").Locator) => {
    await 面.getByTestId("restore-invalid").click();
    await page.locator(".inlc-yes").click();
  };
  const 向导页 = await 开(1280, { __无效: true, __可恢复: true });
  try {
    await 向导页.evaluate((f) => { (window as unknown as { __恢复回: unknown }).__恢复回 = eval(f); }, 回);
    const 向导 = 向导页.getByRole("dialog").first();
    await 点恢复(向导页, 向导);
    await 向导.getByRole("button", { name: "去领取" }).waitFor();
    const 标题 = 向导.locator(".nv-text").first();
    expect((await 标题.innerText()).trim()).toBe("已被别人恢复，现在是公海待捞");
    // 改号码重查：结果换了对象，不再挂那句
    await 向导.getByLabel("号码", { exact: true }).fill("13905712277");
    await 向导.getByLabel("号码", { exact: true }).press("Enter");
    await 向导.getByText("已标无效").first().waitFor();
    expect(await 向导.innerText()).not.toContain("已被别人恢复，现在是公海待捞");
  } finally { await 向导页.close(); }
  const 框页 = await 开(1280, { __查重框: true, __无效: true, __可恢复: true });
  try {
    await 框页.evaluate((f) => { (window as unknown as { __恢复回: unknown }).__恢复回 = eval(f); }, 回);
    const 框 = 框页.locator(".home-dedupe");
    await 点恢复(框页, 框);
    await 框.getByText("已被别人恢复，现在是公海待捞").first().waitFor();
    await 框页.getByLabel("要查的号码").fill("13905712277");
    await 框页.getByLabel("要查的号码").press("Enter");
    await 框.getByText("已标无效").first().waitFor();
    expect(await 框.innerText()).not.toContain("已被别人恢复，现在是公海待捞");
  } finally { await 框页.close(); }
});

// 733：各处写沟通内容的框，「不足 4 字不算有效沟通」那行灰字和项目页 / 客户页记沟通一致（FollowMeaningLine；只提示，服务端不加拦）
const 灰字 = "无效沟通\n还差 1 个字，暂不算"; // E-843：建档向导等不拦的入口说结果，只出实时状态条（首条状态of 的话）

it("733 建档向导首条沟通：3 个字出灰字，写够不出", async () => {
  const page = await 开(1280);
  try {
    const 内容 = page.getByRole("dialog").first().getByLabel("沟通内容");
    await 内容.fill("开店了");
    await expect.poll(() => page.getByRole("dialog").first().getByTestId("follow-meaning").innerText()).toBe(灰字);
    expect(await page.getByRole("dialog").first().getByTestId("follow-meaning").innerText()).not.toContain("不能保存"); // 开关开着，这 4 个入口服务端不拦，不许说假话
    await 内容.fill("开店了的事");
    await expect.poll(() => page.getByTestId("follow-meaning").count()).toBe(0);
  } finally { await page.close(); }
});

it("733 按规则分配：3 个字出灰字，写够不出", async () => {
  const page = await 开(1280, { __可领: true });
  try {
    await 选领取(page);
    const 向导 = page.getByRole("dialog").first();
    const 内容 = 向导.getByLabel("沟通内容");
    await 内容.fill("开店了");
    await expect.poll(() => 向导.getByTestId("follow-meaning").innerText()).toBe(灰字);
    await 内容.fill("开店了的事");
    await expect.poll(() => 向导.getByTestId("follow-meaning").count()).toBe(0);
  } finally { await page.close(); }
});

it("733 重复咨询新建线索：3 个字出灰字，写够不出；出错的话照样就地写、字还在", async () => {
  const page = await 开(1280, { __重复: true, __C回: { ok: false, error: "这位客户的负责人刚换了，这次没建，请重新查一次" } });
  try {
    const 向导 = page.getByRole("dialog").first();
    const 内容 = 向导.getByLabel("沟通内容");
    await 内容.fill("开店了");
    await expect.poll(() => 向导.getByTestId("follow-meaning").innerText()).toBe(灰字);
    expect(await 向导.getByTestId("follow-meaning").innerText()).not.toContain("不能保存"); // 开关开着，这几个入口服务端不拦，不许说假话
    await 内容.fill("开店了的事");
    await expect.poll(() => 向导.getByTestId("follow-meaning").count()).toBe(0);
    await 选表单渠道(page);
    await expect.poll(() => 向导.getByTestId("repeat-inquiry").isDisabled()).toBe(false);
    await 向导.getByTestId("repeat-inquiry").click();
    await 向导.getByRole("alert").filter({ hasText: "刚换了" }).waitFor();
    expect(await 内容.inputValue()).toBe("开店了的事");
    expect(await 向导.getByTestId("repeat-inquiry").count()).toBe(1);
  } finally { await page.close(); }
});

it("首页查重框撞上普通公海待捞：写「在公海」并摆带关键词的「去领取」直达链接（优先客户编号，无编号兜底姓名）；原负责人是我时不摆并提示", async () => {
  const 有号 = await 开(1280, { __查重框: true, __编号: 12 });
  try {
    const 框 = 有号.locator(".home-dedupe .ant-alert");
    const 链 = 框.locator('a[href="/pool?keyword=NO.00012&hist=1"]');
    expect(await 链.count()).toBe(1);
    expect(await 链.innerText()).toContain("去领取");
  } finally { await 有号.close(); }

  const page = await 开(1280, { __查重框: true });
  try {
    const 框 = page.locator(".home-dedupe .ant-alert");
    const 字 = await 框.innerText();
    expect(字).toContain("在公海");
    expect(字).not.toContain("在 无负责人 名下");
    const 链 = 框.locator('a[href="/pool?keyword=%E6%98%9F%E6%B2%B3%E7%94%B5%E5%AD%90&hist=1"]');
    expect(await 链.count()).toBe(1);
    expect(await 链.innerText()).toContain("去领取");
  } finally { await page.close(); }

  const 退 = await 开(1280, { __查重框: true, __我退的: true });
  try {
    const 框 = 退.locator(".home-dedupe .ant-alert");
    expect(await 框.innerText()).toContain("还在冷却期，原负责人暂时不能领回");
    expect(await 框.locator('a[href^="/pool"]').count()).toBe(0);
  } finally { await 退.close(); }
});

// T-1214 接手：收起不写库的格子、点名、草稿、参数取格
const 窗 = <T,>(page: Page, k: string) => page.evaluate((k) => (window as unknown as Record<string, unknown>)[k], k) as Promise<T>;
const 向导的 = (page: Page) => page.getByRole("dialog").first();
const 草稿文 = (page: Page) => page.evaluate(() => Object.keys(localStorage).filter((k) => k.includes("草稿")).map((k) => localStorage.getItem(k)).join(""));
/** 先清掉号码（格子全回来）填几样不会记的，再把号码填回去 */
async function 填了再查(page: Page, 号 = "13905712266") {
  const 向导 = 向导的(page);
  const 号格 = 向导.getByLabel("号码", { exact: true });
  await 号格.fill("");
  await 向导.getByLabel("客户名称").fill("编造的甲公司");
  // 项目名会跟着客户名走：等它跟上再填，不然机器慢时两段字接在一起
  await expect.poll(() => 向导.getByLabel("项目名称").inputValue()).toBe("编造的甲公司");
  // 填的那一下正好碰上重画，选中会丢、字接在后面：填完核一遍，不对就重填
  await expect.poll(async () => { await 向导.getByLabel("项目名称").fill("编造的项目"); return 向导.getByLabel("项目名称").inputValue(); }).toBe("编造的项目");
  // 手机上非必填格收在「更多信息」里（T-1457），先点开
  const 更多 = 向导.getByRole("button", { name: "更多信息" });
  if (await 更多.isVisible()) await 更多.click();
  await 向导.getByTestId("wizard-next-step").fill("编造的下一步");
  await 号格.fill(号);
  await 号格.press("Enter");
}

it("市场领取：不会记的格子整段收起、填过的点名；换号码清空判定后格子和字原样回来（电脑 1440、手机 390）", async () => {
  for (const w of [1440, 390]) {
    const page = await 开(w, { __可领: true });
    try {
      const 向导 = 向导的(page);
      const 项目段 = 向导.locator('section[aria-label="项目"]');
      await expect.poll(() => 项目段.isVisible()).toBe(false);
      for (const 名 of ["客户名称", "联系人电话", "渠道触点"]) expect(await 向导.getByLabel(名, { exact: true }).isVisible(), 名).toBe(false);
      for (const 名 of ["渠道", "联系人姓名", "沟通内容"]) expect(await 向导.getByLabel(名, { exact: true }).isVisible(), 名).toBe(true);
      expect(await 向导.getByTestId("wizard-next-step").isVisible()).toBe(false);
      expect(await 向导.getByTestId("market-recorded").innerText()).toContain("这次只记渠道、对接人、这条沟通");
      expect(await 向导.getByTestId("market-unrecorded").count()).toBe(0);
      await 填了再查(page);
      await expect.poll(() => 向导.getByTestId("market-unrecorded").innerText()).toBe("已填的 客户名称、项目、下一步 不会记到这位客户上");
      await 向导.getByLabel("号码", { exact: true }).fill("");
      await expect.poll(() => 项目段.isVisible()).toBe(true);
      expect(await 向导.getByTestId("market-recorded").count()).toBe(0);
      expect([await 向导.getByLabel("客户名称").inputValue(), await 向导.getByLabel("项目名称").inputValue(), await 向导.getByTestId("wizard-next-step").inputValue()])
        .toEqual(["编造的甲公司", "编造的项目", "编造的下一步"]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    } finally { await page.close(); }
  }
});

it("市场领取办完：没记的几样留在草稿里、记了的清掉；关掉再进来还在，领取没替人选上", async () => {
  const page = await 开(1280, { __可领: true });
  try {
    const 向导 = 向导的(page);
    await 填了再查(page);
    const 表 = await 选领取(page);
    await 选表单渠道(page);
    await 向导.getByLabel("沟通内容").fill("编造的来电内容");
    await 领键(page).click();
    await 向导.getByTestId("dedupe-claim-done").waitFor();
    void 表;
    await expect.poll(() => 草稿文(page)).toContain("编造的项目");
    const 稿 = await 草稿文(page);
    for (const 有 of ["编造的甲公司", "编造的下一步"]) expect(稿).toContain(有);
    for (const 无 of ["编造的来电内容", "13905712266", "\"渠道\":\"ch1\""]) expect(稿).not.toContain(无);
    await page.reload();
    await page.addStyleTag({ content: 读全局样式() });
    await page.evaluate(() => Object.assign(window, { __可领: true }));
    await page.addScriptTag({ content: bundle });
    await expect.poll(() => 向导.getByLabel("项目名称").inputValue()).toBe("编造的项目");
    expect(await 向导.getByLabel("客户名称").inputValue()).toBe("编造的甲公司");
    expect(await 向导.getByLabel("沟通内容").inputValue()).toBe("");
    expect(await 向导.getByLabel("号码", { exact: true }).inputValue()).toBe("");
  } finally { await page.close(); }
});

it("参数取格：渠道取「客户来源」那一格、对接人取「联系人姓名」、职务另填（领取、重复咨询各一遍）", async () => {
  for (const 重复 of [false, true]) {
    const page = await 开(1280, 重复 ? { __重复: true } : { __可领: true });
    try {
      const 向导 = 向导的(page);
      const 表 = 重复 ? page.getByTestId("repeat-inquiry-form") : await 选领取(page);
      await 选表单渠道(page);
      await 向导.getByLabel("联系人姓名").fill("编造赵");
      await 选到(page, 表.getByRole("combobox", { name: "对接人" }), "新的人");
      await 表.getByLabel("对接人职务").fill("编造职务");
      await 向导.getByLabel("沟通内容").fill("编造来电");
      const 键 = 重复 ? 向导.getByTestId("repeat-inquiry") : 领键(page);
      await expect.poll(() => 键.isDisabled()).toBe(false);
      await 键.click();
      await 向导.getByRole("status").filter({ hasText: 重复 ? "已转给" : "已领取" }).first().waitFor();
      if (重复) expect((await 窗<unknown[]>(page, "__建"))[3]).toEqual({ 渠道: "ch1", 对接人: { 名字: "编造赵", 职务: "编造职务" }, 负责人名: "销售甲某" });
      else expect((await 窗<unknown[]>(page, "__领"))[4]).toEqual({ 渠道: "ch1", 对接人: { 原id: null, 名字: "编造赵", 职务: "编造职务" } });
    } finally { await page.close(); }
  }
});

it("市场成员撞上同事的客户、点「不是」写了理由放行后：客户名称和项目展开，重复咨询键收起，填齐能建成", async () => {
  const page = await 开(1280, { __重复: true, __挂靠: true });
  try {
    const 向导 = 向导的(page);
    expect(await 向导.getByTestId("repeat-confirm-card").innerText()).toContain("收回公海重新分配");
    expect(await 向导.getByLabel("客户名称").isVisible()).toBe(false);
    await 向导.getByTestId("repeat-no").click();
    await 向导.getByTestId("repeat-reason").fill("编造的理由");
    await 向导.getByTestId("repeat-no-submit").click();
    await 向导.getByLabel("客户名称").waitFor();
    await 向导.getByLabel("项目名称").waitFor();
    expect(await 向导.getByTestId("repeat-inquiry").count()).toBe(0);
    await 向导.getByLabel("客户名称").fill("编造的乙公司");
    await 向导.getByLabel("联系人姓名").fill("编造钱");
    await 向导.getByLabel("项目名称").fill("编造的项目");
    await 选表单渠道(page);
    await 向导.getByLabel("沟通内容").fill("编造的来电内容");
    await 向导.locator(".cr-foot .ant-btn-primary").click();
    await expect.poll(() => 窗(page, "__建档")).toBeTruthy();
    expect([await 窗(page, "__建次"), await 窗(page, "__领次")]).toEqual([undefined, undefined]);
  } finally { await page.close(); }
});

it("确认卡点「是」：确认卡写明会带走联系人姓名，红字只说新建线索那颗键；服务端给了 联系人免填 不填姓名也能点成，没给照旧拦（T-1266）", async () => {
  for (const 免填 of [false, true]) {
    const page = await 开(1280, { __重复: true, __挂靠: true, __免填: 免填 });
    try {
      const 向导 = 向导的(page);
      await 选表单渠道(page);
      await 向导.getByLabel("沟通内容").fill("编造的来电内容");
      const 卡 = 向导.getByTestId("repeat-confirm-card");
      await expect.poll(() => 卡.innerText()).toContain("点「是」会带上渠道、沟通内容，其余格子不带");
      await 向导.getByTestId("repeat-yes").click();
      if (免填) await 卡.getByRole("status").filter({ hasText: "已记下" }).waitFor();
      else expect(await 卡.getByRole("alert").innerText()).toContain("先把联系人填上");
      await 向导.getByLabel("联系人姓名").fill("编造钱");
      await expect.poll(() => 向导.getByLabel("联系人姓名").inputValue()).toBe("编造钱");
      await expect.poll(() => 向导.getByTestId("market-unrecorded").innerText()).toBe("点「在销售甲某名下新建线索」不会带上已填的 联系人姓名");
      if (!免填) await expect.poll(() => 卡.innerText()).toContain("会带上渠道、联系人姓名、沟通内容，其余格子不带");
    } finally { await page.close(); }
  }
});

it("只有新建线索那颗键（没有撞号卡）：红字照旧提示没带走的联系人姓名（T-1266）", async () => {
  const page = await 开(1280, { __重复: true });
  try {
    const 向导 = 向导的(page);
    expect(await 向导.getByTestId("repeat-confirm-card").count()).toBe(0);
    await 向导.getByLabel("联系人姓名").fill("编造钱");
    await expect.poll(() => 向导.getByTestId("market-unrecorded").innerText()).toBe("点「在销售甲某名下新建线索」不会带上已填的 联系人姓名");
    expect(await 向导.getByTestId("market-recorded").innerText()).toContain("点「在销售甲某名下新建线索」只记渠道、对接人、这条沟通");
  } finally { await page.close(); }
});

it("草稿里带着客户备注：确认卡写明点「是」会带上备注，红字说新建线索那颗键不带（T-1266）", async () => {
  const page = await 开(1280, { __重复: true, __挂靠: true });
  try {
    const 向导 = 向导的(page);
    await 向导.getByLabel("沟通内容").fill("编造的来电内容");
    await expect.poll(() => 草稿文(page)).toContain("编造的来电内容");
    // 企业版向导不摆备注格，备注只会从草稿带回来
    await page.evaluate(() => { for (const k of Object.keys(localStorage).filter((k) => k.includes("草稿"))) localStorage.setItem(k, localStorage.getItem(k)!.replace('"remark":""', '"remark":"编造的备注"')); });
    await page.reload();
    await page.addStyleTag({ content: 读全局样式() });
    await page.evaluate(() => Object.assign(window, { __重复: true, __挂靠: true }));
    await page.addScriptTag({ content: bundle });
    await 向导.getByLabel("号码", { exact: true }).fill("13905712266");
    await 向导.getByLabel("号码", { exact: true }).press("Enter");
    await expect.poll(() => 向导.getByTestId("repeat-confirm-card").innerText()).toContain("会带上渠道、沟通内容、客户备注，其余格子不带");
    expect(await 向导.getByTestId("market-unrecorded").innerText()).toContain("点「在销售甲某名下新建线索」不会带上已填的 客户备注");
  } finally { await page.close(); }
});

it("查重没回来就点保存：不建档、不领取；结果回来后还要人自己选领取", async () => {
  const page = await 开(1280, { __可领: true });
  try {
    const 向导 = 向导的(page);
    const 号格 = 向导.getByLabel("号码", { exact: true });
    await 号格.fill("");
    await page.evaluate(() => { const w = window as unknown as { __查等: unknown; __放: () => void }; w.__查等 = new Promise<void>((r) => { w.__放 = r; }); });
    await 号格.fill("13905712267");
    await 号格.press("Enter");
    await 向导.locator(".cr-foot .ant-btn-primary").click({ force: true });
    await page.evaluate(() => (window as unknown as { __放: () => void }).__放());
    await 向导.getByTestId("dedupe-claim").waitFor();
    expect(await 向导.getByTestId("dedupe-claim").getAttribute("aria-pressed")).toBe("false");
    expect([await 窗(page, "__领次"), await 窗(page, "__建次")]).toEqual([undefined, undefined]);
    expect(await 领键(page).isDisabled()).toBe(true);
  } finally { await page.close(); }
});
