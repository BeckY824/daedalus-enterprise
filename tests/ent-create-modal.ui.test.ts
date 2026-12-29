/**
 * 新建弹窗（P-界面-36，11-15 用户：「之前是填入手机号客户名……不用分5步」「该选的，只不过我们会默认一个值」「没有开项目，就只能算客户沟通」）。
 *
 *   一个表单分三段（客户 / 项目 / 首条沟通），没有「下一步」；项目是开关：客户页「新建客户」默认关，新线索开着并锁住
 *   默认值：项目负责人 = 我（P-界面-33）；下一步时间 = 3 天后（P-界面-34）
 *   号码、客户名离开输入框自动查重；按钮不变灰，点了就地标红缺的格、写「还差 N 项」
 *   没开项目：走「只建客户」（客户业务线），不交项目；企业版首条沟通记在新客户自带的潜客培育项目上（11-17）
 *   销售选自动分配：就地黄条 + 按钮「建好并分出去」，不叠确认框
 *   Windows 1024 / 1280 / 1366 + 超长客户名：弹窗里不横向溢出，「建好」在可视区点得中
 *   市场成员选自动分配（P-转-26，用户 11-17）：业务线那格换成只读「按客户区域自动定」，不交业务线；三档宽度不溢出
 *   首条沟通的方式按个人习惯默认（11-18）；带回了草稿的以草稿为准
 *   首条沟通下选填「截图 / 附件」（11-18）：选文件、粘贴截图都行；建档交 要传附件，建好凭回来的票逐个传、挂在首条沟通上（票走请求头）；
 *   没开项目（只建客户）同样摆挑选：首条沟通挂在潜客培育项目上，附件挂同一条沟通（只建客户也交 要传附件、凭票传）
 *   项目开关关着也摆「指定回复时间」，填了就自动打开「有项目」（字段挂在项目上）；「分配时间」照旧只在指定 / 自动分配时出现（11-18）
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";
import { 时间线动作桩 } from "./helpers/timeline-actions";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "ent-create-modal", setup(b) { 时间线动作桩(b);
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){window.__刷新=(window.__刷新??0)+1},push(u){(window.__跳=window.__跳??[]).push(u)},replace(){}});export const usePathname=()=>'/customers';");
  stub(/^next\/link$/, "export default function L({href,children,prefetch,...p}){return <a href={href} {...p}>{children}</a>}");
  stub(/follow-method-actions$/, 补全动作桩("src/app/(app)/follow-method-actions.ts", "export const 沟通方式选项=async()=>null;export const 发起主体选项=async()=>null;export const 我常用的沟通方式=async()=>window.__习惯??null;", "async()=>null"));
  // 建档两个 server action：记下交了什么，回成功
  stub(/^\.\.\/actions$/, "export const 建档向导=async(x)=>{(window.__调||=[]).push(['建档向导',x]);return window.__回??{ok:true,customerId:'c1',projectId:'p1'}};export const 记项目沟通Action=async(...a)=>{(window.__调||=[]).push(['记项目沟通',a]);return {ok:true,followUpId:'f9'}};export const 项目沟通须知=async()=>({ok:true,能记:true,phase:'线索',要下一步:false,...window.__须知补});export const 编辑项目=async(...a)=>{(window.__调||=[]).push(['编辑项目',a]);return window.__改回??{ok:true}};export const 建档只建客户=async(x)=>{(window.__调||=[]).push(['建档只建客户',x]);return window.__回只客户??{ok:true,customerId:'c2',projectId:null}};export const 补填项目底价=async()=>({ok:true});");
  stub(/customers\/actions$/, "export const checkDuplicate=async()=>null;export const 推荐人候选=async()=>[];");
  stub(/(^|\/)number-actions$/, "export const 确认重复咨询=async()=>({ok:true,提示:'已记下'});export const 向导查号码=(...a)=>查号码(...a);export const 向导查客户名=(...a)=>查客户名(...a);export const 查号码=async(t,v)=>{(window.__调||=[]).push(['查号码',t,v]);if(window.__查号错)throw new Error('没查成');if(window.__查号慢)await new Promise(r=>setTimeout(r,400));if(window.__查回&&v===window.__查回.值)return window.__查回;return {ok:true,状态:'首次录入',提示:'首次录入',值:v,归属地:null}};export const 查客户名=async(n)=>{(window.__调||=[]).push(['查客户名',n]);return window.__名撞??{ok:true,撞:null}};export const 申请挂靠=async()=>({ok:true});export const 从回收站捞回=async()=>({ok:true});export const 申请恢复无效号码的客户=async()=>({ok:true,提示:''});export const 恢复无效并重查=async()=>({ok:true,提示:'',查:{}});");
  stub(/customers\/RepeatInquiryKey$/, "export default function R(){return null}");
  stub(/customers\/DedupeClaimKey$/, "export default function D(){return null}");
  stub(/(^|\/)SalesClaimKey$/, "export default function S(){return null}");
  // 老客户新增项目（cr.old）：搜得到一位老客户；给客户建项目记下交了什么
  stub(/customers\/\[id\]\/pick$/, "export const 搜客户=async(w)=>{(window.__调||=[]).push(['搜客户',w]);return window.__候选||[{id:'c9',name:'华东展具',附注:'138****5678'}]};");
  stub(/customers\/\[id\]\/project-actions$/, 补全动作桩("src/app/(app)/customers/[id]/project-actions.ts", "export const 记项目沟通一次=async(号,...a)=>{(window.__调||=[]).push(['记项目沟通',a]);return window.__记回??{ok:true,followUpId:'f9'}};export const 给客户建项目=async(x)=>{(window.__调||=[]).push(['给客户建项目',x]);if(window.__同名&&!x.照建)return {ok:false,同名项目:true,error:'已有同名项目：'+x.项目.name+'（我自己负责，线索 · 潜客培育）。还要建就再点一次'};return {ok:true,projectId:'np9',...window.__建回}};export const 新项目分配数据=async()=>({分配方式们:[],默认分配方式:0,是销售:false,客户业务线:'外贸',客户区域线:window.__区域线??null,客户有地址:!!window.__区域线,...(window.__资料?{资料:window.__资料}:{})});export const 建项目带走的项目=async()=>({项目数:0,项目:[]});export const 一键建培育项目=async()=>({ok:true});export const 能一键建培育=async()=>({能:false});"));
  stub(/same-number-actions$/, "export const 同号协同录入=async()=>({ok:true});");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {建档弹窗} from '@/app/(app)/projects/new/ProjectWizard';import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';import {我Provider} from '@/lib/me-client';
    const 数据={users:[{id:'u1',name:'我自己',email:'a'},{id:'u2',name:'同事乙',email:'b'},...(window.__多一位?[{id:'u3',name:'暂停的丙',email:'c'}]:[])],要下一步:false,企业:{渠道们:window.__渠道们??[],节点们:['潜客培育','线索验证','线索推进'],分配方式们:[{i:0,名:'指定分配'},{i:1,名:'自动分配'}],默认分配方式:0,是销售:!window.__市场,按区域:!!window.__市场,本人线:window.__本人线??null,客户只给自己:false,可指定:window.__可指定}};
    function 页(){const [开,set开]=React.useState(true);return <建档弹窗 open={开} 标题={window.__标题||'新增客户'} 项目={window.__开关||'关'} 数据={数据} onClose={()=>set开(false)}/>;}
    createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}><我Provider value={{id:'u1',name:'我自己'}}><页/></我Provider></BusinessProvider></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"', "process.env.CRM_ENTERPRISE": '"1"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(w: number, 设: Record<string, unknown> = {}, 预存: Record<string, string> = {}): Promise<Page> {
  const page = await browser.newPage({ viewport: { width: w, height: 800 } }); page.setDefaultTimeout(5000);
  await page.route("http://npm.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://npm.test");
  await page.addStyleTag({ content: 读全局样式() });
  await page.evaluate(([s, 存]) => { localStorage.clear(); for (const [k, v] of Object.entries(存)) localStorage.setItem(k, v); Object.assign(window, s); }, [设, 预存] as const);
  await page.addScriptTag({ content: bundle });
  await page.getByRole("dialog").getByText("首条沟通").first().waitFor();
  return page;
}
const 调 = (page: Page) => page.evaluate(() => (window as unknown as { __调?: unknown[][] }).__调 ?? []);
const 选 = async (page: Page, 标签: string, 项: string) => {
  await page.getByRole("dialog").getByLabel(标签, { exact: true }).click();
  await page.locator(".ant-select-dropdown:visible").getByTitle(项, { exact: true }).click();
};
const 三天后 = () => { const d = new Date(Date.now() + 3 * 864e5); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

it("新建客户：一个表单、没有「下一步」；项目开关默认关、没有项目那几格；首条沟通标明记在潜客培育项目上；下一步时间默认 3 天后", async () => {
  const page = await 开(1280);
  try {
    const 框 = page.getByRole("dialog");
    expect(await 框.getByRole("button", { name: "下一步" }).count()).toBe(0);
    const 开关 = 框.getByRole("switch", { name: "有项目" });
    expect(await 开关.getAttribute("aria-checked")).toBe("false");
    expect(await 开关.isDisabled()).toBe(false);
    expect(await 框.getByLabel("项目名称").count()).toBe(0);
    // 企业版沟通必须挂项目（11-17）：没开项目时首条沟通记在新客户自带的潜客培育项目上（M-公海-14）
    expect(await 框.getByTestId("wizard-follow-where").innerText()).toBe("没开项目，记在自动建的「潜客培育」项目上");
    expect(await 框.getByLabel("下一步时间").inputValue()).toBe(`${三天后()} 08:30`); // F-062：默认 3 天后 08:30
    // 打开开关：项目那几格就地展开；项目负责人默认我（P-界面-33）
    await 开关.click();
    await 框.getByLabel("项目名称").waitFor();
    expect(await 框.locator("[data-ge='负责人']").innerText()).toContain("我自己");
  } finally { await page.close(); }
});

it("指定分配的项目负责人下拉只列能被指定的（参与正常）+ 我自己，暂停 / 禁止的不列（审核追加；1024 / 1280 / 1366）", async () => {
  for (const w of [1024, 1280, 1366]) {
    const page = await 开(w, { __多一位: true, __可指定: ["u2"] });
    try {
      const 框 = page.getByRole("dialog");
      await 框.getByRole("switch", { name: "有项目" }).click();
      await 框.getByLabel("项目名称").waitFor();
      await 框.getByLabel("项目负责人", { exact: true }).click();
      const 下拉 = page.locator(".ant-select-dropdown:visible");
      await 下拉.getByTitle("同事乙", { exact: true }).waitFor();
      // 可指定名单随「新建分配方式数据」异步到，下拉会重排一次：等稳定后再数
      await expect.poll(() => 下拉.locator(".ant-select-item-option").allInnerTexts(), { timeout: 5000 }).toEqual(expect.arrayContaining(["我自己", "同事乙"]));
      expect(await 下拉.getByTitle("暂停的丙", { exact: true }).count()).toBe(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    } finally { await page.close(); }
  }
});

it("按钮不变灰：空着点「建好」就地标红、写「还差 N 项」，不交；填好一格那格的红字立刻消失", async () => {
  const page = await 开(1280);
  try {
    const 框 = page.getByRole("dialog");
    const 建好 = 框.getByRole("button", { name: /^(保\s*存|新建客户)$/ });
    expect(await 建好.isDisabled()).toBe(false);
    await 建好.click();
    await 框.getByRole("status").filter({ hasText: /还差 \d+ 项/ }).waitFor();
    // 客户名称必填（E-1033，12-08）：摆红星、空着点保存在格子下报红
    expect(await 框.locator("[data-ge='客户名'] .cr-req").count()).toBe(1);
    expect(await 框.locator("[data-ge='客户名'] [role=alert]").innerText()).toContain("请填写客户名称");
    expect(await 框.locator("[data-ge='号码'] [role=alert]").innerText()).toContain("请填号码");
    // 灰字（PR-7 摘来）：空着不摆灰字（报红说话）；像人名只提醒、不拦（P-抬头-13）；写成单位名灰字就没了
    expect(await 框.locator("[data-ge='客户名'] [data-testid=fullname-hint]").count()).toBe(0);
    await 框.getByLabel("客户名称").fill("张伟");
    expect(await 框.locator("[data-ge='客户名'] [data-testid=fullname-hint]").innerText()).toContain("像联系人姓名");
    expect(await 框.locator("[data-ge='客户名'] [role=alert]").count()).toBe(0);
    await 框.getByLabel("客户名称").fill("华东展具");
    expect(await 框.locator("[data-ge='客户名'] [data-testid=fullname-hint]").count()).toBe(0);
    // 零宽字符名同样算没填：报红、红字灰字同显（E-1033 审后）
    await 框.getByLabel("客户名称").fill("\u200b\u200b");
    await 建好.click();
    expect(await 框.locator("[data-ge='客户名'] [role=alert]").innerText()).toContain("请填写客户名称");
    expect(await 框.locator("[data-ge='客户名'] [data-testid=name-unit-hint]").count()).toBe(1);
    await 框.getByLabel("客户名称").fill("");
    expect((await 调(page)).filter((x) => String(x[0]).startsWith("建档")).length).toBe(0);
    await 框.getByLabel("号码", { exact: true }).fill("13905712266");
    expect(await 框.locator("[data-ge='号码'] [role=alert]").count()).toBe(0);
  } finally { await page.close(); }
});

it("空着点「保存」：焦点跳到第一处缺项「号码」（类型框不红就不落在类型上，E1 · D03，3703 实操 r63）；补一格再点，焦点跟到下一处缺项：渠道（级联）→ 业务线（下拉）（1280 / 390）", async () => {
  for (const w of [1280, 390]) {
    const page = await 开(w, { __渠道们: [{ id: "ch1", name: "广交会", attr: null, platform: "展会", active: true }] });
    try {
      const 框 = page.getByRole("dialog");
      const 保存 = 框.getByRole("button", { name: /^(保\s*存|新建客户)$/ });
      const 焦点格 = () => page.evaluate(() => document.activeElement?.closest("[data-ge]")?.getAttribute("data-ge") ?? null);
      await 保存.click();
      await 框.getByRole("status").filter({ hasText: /还差 \d+ 项/ }).waitFor();
      await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? null)).toBe("号码");
      // 填了号码（联系人那条跟着过了）：下一处是渠道（antd 6 级联里的 input）
      await 框.getByLabel("号码", { exact: true }).fill("13905712266");
      await 保存.click();
      // 客户名称必填（E-1033）：排在来源前面，下一处先是客户名
      await expect.poll(焦点格).toBe("客户名");
      await 框.getByLabel("客户名称").fill("华东展具");
      await 保存.click();
      await expect.poll(焦点格).toBe("来源");
      // 选了触点、渠道不卡了：下一处是业务线（antd 6 下拉没有 .ant-select-selector，落在它的 input 上）
      await 选(page, "渠道触点", "公司资源");
      await 保存.click();
      await expect.poll(焦点格).toBe("业务线");
      expect(await page.evaluate(() => document.activeElement?.matches("input.ant-select-input") ?? false)).toBe(true);
      expect((await 调(page)).filter((x) => String(x[0]).startsWith("建档")).length).toBe(0);
    } finally { await page.close(); }
  }
});

it("客户名称必填（E-1033，12-08 取代 11-19 选填）：名称空着点保存不交、格子下报红、焦点落在客户名；填了名称照建；1024 / 1280 / 1366 和手机 390 不横向溢出", async () => {
  for (const w of [1024, 1280, 1366, 390]) {
    const page = await 开(w);
    try {
      const 框 = page.getByRole("dialog");
      expect(await 框.getByLabel("客户名称").getAttribute("placeholder")).toMatch(/^单位名称，必填/);
      await 框.getByLabel("号码", { exact: true }).fill("13905712266");
      await 框.getByLabel("联系人姓名").click();
      await 框.getByText("首次录入").waitFor();
      // 查号结果改成淡字后，读屏仍要念出来
      await 框.locator('[role="status"]', { hasText: "首次录入" }).waitFor();
      await 框.getByLabel("联系人姓名").fill("王总");
      await 选(page, "渠道触点", "公司资源");
      await 选(page, "业务线", "内贸");
      await 框.getByLabel("沟通内容").fill("客户要 3 套方案报价");
      const 保存 = 框.getByRole("button", { name: /^(保\s*存|新建客户)$/ });
      await 保存.click();
      // 名称空着：不交、报红「请填写客户名称」一行、焦点落客户名；窄屏不撑出横向滚动
      const 红字 = 框.locator("[data-ge='客户名'] [role=alert]");
      await 红字.waitFor();
      expect(await 红字.innerText()).toContain("请填写客户名称");
      expect(await page.evaluate(() => document.activeElement?.closest("[data-ge]")?.getAttribute("data-ge") ?? null)).toBe("客户名");
      expect((await 调(page)).some((x) => String(x[0]).startsWith("建档"))).toBe(false);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await 框.getByLabel("客户名称").fill("华东展具");
      await 保存.click();
      await expect.poll(async () => (await 调(page)).find((x) => x[0] === "建档只建客户")).toBeTruthy();
      const 交 = (await 调(page)).find((x) => x[0] === "建档只建客户")![1] as { 客户: Record<string, unknown> };
      expect(交.客户.name).toBe("华东展具");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    } finally { await page.close(); }
  }
});

it("客户名框下常驻一行灰字「客户名写单位，不要写联系人姓名」（E-1035）：空着、填了都在，不挡保存；1280 和手机 390 不横向溢出", async () => {
  for (const w of [1280, 390]) {
    const page = await 开(w);
    try {
      const 框 = page.getByRole("dialog");
      const 灰字 = 框.locator("[data-ge='客户名'] [data-testid=name-unit-hint]");
      expect(await 灰字.innerText()).toBe("客户名写单位，不要写联系人姓名");
      await 框.getByLabel("客户名称").fill("华东展具");
      expect(await 灰字.count()).toBe(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    } finally { await page.close(); }
  }
});

it("没开项目：号码、客户名离开输入框自动查重；建好走「只建客户」，带客户业务线、下一步时间，不带项目；落到新客户页", async () => {
  const page = await 开(1280);
  try {
    const 框 = page.getByRole("dialog");
    await 框.getByLabel("号码", { exact: true }).fill("13905712266");
    await 框.getByLabel("客户名称").click();
    await expect.poll(async () => (await 调(page)).some((x) => x[0] === "查号码")).toBe(true);
    await 框.getByText("首次录入").waitFor();
    await 框.getByLabel("客户名称").fill("华东展具");
    await 框.getByLabel("联系人姓名").click();
    await expect.poll(async () => (await 调(page)).some((x) => x[0] === "查客户名" && x[1] === "华东展具")).toBe(true);
    await 框.getByLabel("联系人姓名").fill("王总");
    await 选(page, "渠道触点", "公司资源");
    await 选(page, "业务线", "内贸");
    await 框.getByLabel("沟通内容").fill("客户要 3 套方案报价");
    await 框.getByRole("button", { name: /^(保\s*存|新建客户)$/ }).click();
    await expect.poll(async () => (await 调(page)).find((x) => x[0] === "建档只建客户")).toBeTruthy();
    const 交 = (await 调(page)).find((x) => x[0] === "建档只建客户")![1] as { 客户: Record<string, unknown>; 跟进: Record<string, unknown>; 项目?: unknown };
    expect(交.项目).toBeUndefined();
    expect(交.客户).toMatchObject({ name: "华东展具", touchpoint: "公司资源", salesOwnerId: "u1", 企业资料: { bizLine: "内贸" } });
    expect(交.跟进).toMatchObject({ content: "客户要 3 套方案报价", 下一步时间: `${三天后()} 08:30` });
    expect(交.跟进.节点).toBeUndefined();
    expect((await 调(page)).some((x) => x[0] === "建档向导")).toBe(false);
    await expect.poll(() => page.evaluate(() => (window as unknown as { __跳?: string[] }).__跳 ?? [])).toEqual(["/customers/c2"]);
  } finally { await page.close(); }
});

it("新线索进来：项目开关开着并锁住；销售选自动分配就地黄条、按钮写明「建好并分出去」，不叠确认框", async () => {
  const page = await 开(1280, { __开关: "锁开", __标题: "新线索" });
  try {
    const 框 = page.getByRole("dialog");
    const 开关 = 框.getByRole("switch", { name: "有项目" });
    expect(await 开关.getAttribute("aria-checked")).toBe("true");
    expect(await 开关.isDisabled()).toBe(true);
    await 框.getByLabel("项目名称").waitFor();
    await 选(page, "分配方式", "自动分配");
    await 框.getByTestId("wizard-auto-warn").waitFor();
    expect(await 框.getByTestId("wizard-auto-warn").innerText()).toContain("分出去后你将看不到这个项目");
    // T-1214：还没号码时键不写「分出去」（还是「新建客户」）；填了号码才写
    await 框.getByRole("button", { name: "新建客户", exact: true }).waitFor();
    await 框.getByLabel("号码", { exact: true }).fill("13800000001");
    await 框.getByLabel("号码", { exact: true }).blur();
    await 框.getByRole("button", { name: "保存并分出去" }).waitFor();
    expect(await page.getByRole("dialog").count()).toBe(1);
  } finally { await page.close(); }
});

it("老客户新增项目（cr.old）：客户名直接搜到老客户，挑中后客户段收成一行、项目开关开着锁住；建好走「给客户建项目」，不新建客户，落到这位客户停在新项目", async () => {
  const page = await 开(1280, { __开关: "开", __标题: "新增项目" });
  try {
    const 框 = page.getByRole("dialog");
    await 框.getByLabel("客户名称").fill("华东");
    const 项 = page.locator(".ant-select-dropdown:visible").getByText("华东展具", { exact: false }).first();
    await 项.waitFor();
    await page.locator(".ant-select-dropdown:visible").getByText(/新客户「华东」/).waitFor();
    await 项.click();
    const 一行 = 框.getByTestId("wizard-old-customer");
    await 一行.waitFor();
    expect(await 一行.innerText()).toContain("已有客户");
    expect(await 框.getByLabel("号码", { exact: true }).count()).toBe(0);
    expect(await 框.getByLabel("联系人姓名").count()).toBe(0);
    const 开关 = 框.getByRole("switch", { name: "有项目" });
    expect(await 开关.getAttribute("aria-checked")).toBe("true");
    expect(await 开关.isDisabled()).toBe(true);
    // 业务线默认带这位客户的
    await expect.poll(() => 框.locator("[data-ge='业务线']").innerText()).toContain("外贸");
    await 框.getByLabel("项目名称").fill("华东展具-二期");
    await 框.getByLabel("沟通内容").fill("老客户要加一套");
    await 框.getByRole("button", { name: /^(保\s*存|新建客户)$/ }).click();
    await expect.poll(async () => (await 调(page)).find((x) => x[0] === "给客户建项目")).toBeTruthy();
    const 交 = (await 调(page)).find((x) => x[0] === "给客户建项目")![1] as { customerId: string; 项目: Record<string, unknown>; 跟进: Record<string, unknown> };
    expect(交).toMatchObject({ customerId: "c9", 项目: { name: "华东展具-二期", ownerId: "u1", 业务线: "外贸" }, 跟进: { content: "老客户要加一套", 节点: "潜客培育" } });
    expect((await 调(page)).some((x) => x[0] === "建档向导" || x[0] === "建档只建客户" || x[0] === "查号码")).toBe(false);
    await expect.poll(() => page.evaluate(() => (window as unknown as { __跳?: string[] }).__跳 ?? [])).toEqual(["/customers/c9?project=np9"]);
  } finally { await page.close(); }
});

it.each([1280, 390])("名字撞上自己名下的客户（12-15 第三批 E 件，%ipx）：提示里有「记到这位客户上」和「打开它」；点了客户段收成这一位、项目开关打开锁住、项目名带客户名；建好走「给客户建项目」，不新建客户", async (w) => {
  const page = await 开(w, { __开关: "关", __名撞: { ok: true, 撞: { 我名下: { 客户名: "示例精工科技", 客户id: "c7", 按: "客户名" } }, 提示: "你名下已有同名客户「示例精工科技」，请勿重复录入" } });
  try {
    const 框 = page.getByRole("dialog");
    await 框.getByLabel("客户名称").fill("示例精工科技");
    await 框.getByLabel("联系人姓名").click();
    const 撞 = 框.getByTestId("wizard-name-dupe");
    await 撞.waitFor();
    await 撞.getByRole("button", { name: "打开它" }).waitFor();
    const 记到 = 撞.getByRole("button", { name: "记到这位客户上" });
    // 窄屏两颗键 + 一句灰字折行，不横向溢出
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await 记到.click();
    const 一行 = 框.getByTestId("wizard-old-customer");
    await 一行.waitFor();
    expect(await 一行.innerText()).toContain("示例精工科技");
    expect(await 框.getByTestId("wizard-name-dupe").count()).toBe(0);
    const 开关 = 框.getByRole("switch", { name: "有项目" });
    expect(await 开关.getAttribute("aria-checked")).toBe("true");
    expect(await 开关.isDisabled()).toBe(true);
    expect(await 框.getByLabel("项目名称").inputValue()).toBe("示例精工科技");
    await 框.getByLabel("沟通内容").fill("老客户又来问一套");
    await 框.getByRole("button", { name: /^(保\s*存|新建客户)$/ }).click();
    await expect.poll(async () => (await 调(page)).find((x) => x[0] === "给客户建项目")).toBeTruthy();
    const 交 = (await 调(page)).find((x) => x[0] === "给客户建项目")![1] as { customerId: string; 项目: Record<string, unknown>; 跟进: Record<string, unknown> };
    expect(交).toMatchObject({ customerId: "c7", 项目: { name: "示例精工科技" }, 跟进: { content: "老客户又来问一套" } });
    expect((await 调(page)).some((x) => x[0] === "建档向导" || x[0] === "建档只建客户")).toBe(false);
    await expect.poll(() => page.evaluate(() => (window as unknown as { __跳?: string[] }).__跳 ?? [])).toEqual(["/customers/c7?project=np9"]);
  } finally { await page.close(); }
});

it.each([1440, 390])("自己名下同名的有三位（%ipx）：一位一行带号码让人选，不指到最早那位；没带回的写还有几位；点第二位就记到第二位", async (w) => {
  const 名 = "示例精工科技";
  const page = await 开(w, {
    __开关: "关",
    __名撞: { ok: true, 撞: { 我名下: { 客户名: 名, 客户id: "c7", 按: "客户名", 同名们: { 们: [{ id: "c7", name: 名, 附注: "138****0007" }, { id: "c8", name: 名, 附注: "139****0008" }], 共: 3 } } }, 提示: `你名下已有 3 位同名客户「${名}」，请勿重复录入` },
  });
  try {
    const 框 = page.getByRole("dialog");
    await 框.getByLabel("客户名称").fill(名);
    await 框.getByLabel("联系人姓名").click();
    const 几位 = 框.getByTestId("attach-mine-many");
    await 几位.getByText("139****0008").waitFor();
    expect(await 几位.getByRole("button", { name: "记到这位" }).count()).toBe(2);
    expect(await 几位.innerText()).toContain("还有 1 位没列出来");
    expect(await 框.getByRole("button", { name: "记到这位客户上" }).count()).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await 几位.getByRole("button", { name: "记到这位" }).nth(1).click();
    await 框.getByTestId("wizard-old-customer").waitFor();
    await 框.getByLabel("沟通内容").fill("又来问一套");
    await 框.getByRole("button", { name: /^(保\s*存|新建客户)$/ }).click();
    await expect.poll(async () => ((await 调(page)).find((x) => x[0] === "给客户建项目")?.[1] as { customerId?: string } | undefined)?.customerId, { timeout: 10_000 }).toBe("c8");
  } finally { await page.close(); }
});

it("填过号码又清掉：带进联系人电话的一起清，主键变回「存为草稿」；人自己填的电话不动", async () => {
  const page = await 开(1440, { __开关: "关", __查名: { 撞: null } });
  try {
    const 框 = page.getByRole("dialog"), 号 = 框.getByLabel("号码", { exact: true }), 电话 = 框.getByLabel("联系人电话");
    await 号.fill("13800138000");
    await 框.getByLabel("客户名称").fill("编的新客户");
    await expect.poll(() => 电话.inputValue(), { timeout: 10_000 }).toBe("13800138000");
    await 框.getByLabel("联系人姓名").click();
    await 号.fill("");
    await 框.getByLabel("联系人姓名").click();
    expect(await 电话.inputValue()).toBe("");
    await 框.getByRole("button", { name: "存为草稿" }).waitFor({ timeout: 10_000 });
    await 号.fill("13800138000");
    await 框.getByLabel("联系人姓名").click();
    await expect.poll(() => 电话.inputValue(), { timeout: 10_000 }).toBe("13800138000");
    await 电话.fill("13900139000");
    await 号.fill("");
    expect(await 电话.inputValue()).toBe("13900139000");
  } finally { await page.close(); }
});

it("T-1268 清掉号码再填别的：上一个号「带过」的记录一起清，人自己填回的电话不再被当带进来的清掉", async () => {
  const page = await 开(1440, { __开关: "关", __查名: { 撞: null } });
  try {
    const 框 = page.getByRole("dialog"), 号 = 框.getByLabel("号码", { exact: true }), 电话 = 框.getByLabel("联系人电话");
    await 号.fill("13900000001");
    await 框.getByLabel("联系人姓名").click();
    await expect.poll(() => 电话.inputValue(), { timeout: 10_000 }).toBe("13900000001");
    await 号.fill("");
    await 电话.fill("13900000001");
    await 号.fill("139");
    await 号.fill("");
    expect(await 电话.inputValue()).toBe("13900000001");
  } finally { await page.close(); }
});

it("挑了老客户点「换」：回到新客户那几格，开关照入口恢复可点", async () => {
  const page = await 开(1280, { __开关: "关" });
  try {
    const 框 = page.getByRole("dialog");
    await 框.getByLabel("客户名称").fill("华东");
    await page.locator(".ant-select-dropdown:visible").getByText("华东展具", { exact: false }).first().click();
    await 框.getByTestId("wizard-old-customer").waitFor();
    await 框.getByRole("button", { name: "换" }).click();
    await 框.getByLabel("号码", { exact: true }).waitFor();
    expect(await 框.getByRole("switch", { name: "有项目" }).isDisabled()).toBe(false);
  } finally { await page.close(); }
});

it.each([1024, 1280, 1366])("Windows %ipx + 超长客户名：弹窗里不横向溢出，「建好」在可视区、点得中", async (w) => {
  const page = await 开(w, { __开关: "开" });
  try {
    const 框 = page.getByRole("dialog");
    const 长 = "某某超长名字的智能制造装备与工业自动化系统集成有限公司华东区域采购中心第二分部";
    await 框.getByLabel("客户名称").fill(长);
    await 框.getByLabel("项目名称").fill(长.slice(0, 60));
    // T-1214：只有名字没号码时主键是「存为草稿」；这条量的是保存那一下的版面，给个联系人电话
    await 框.getByLabel("联系人电话").fill("13800000001");
    await 框.getByRole("button", { name: /^(保\s*存|新建客户)$/ }).click();
    const 量 = await page.evaluate(() => {
      const s = document.querySelector(".cr-sheet") as HTMLElement;
      const body = document.querySelector(".ant-modal-body") as HTMLElement;
      const btn = [...document.querySelectorAll(".cr-foot button")].pop() as HTMLElement;
      btn.scrollIntoView({ block: "nearest" });
      const r = btn.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return { 表: (() => { const f = s.querySelector<HTMLElement>(".cr-foot"); if (f) { f.style.marginInline = "0"; f.style.paddingInline = "0"; } /* 底栏有意铺到弹窗两边（UI-1226），量里面的字格时先收回来；弹窗、整页不横滚另有断言 */ const 多 = s.scrollWidth - s.clientWidth; f?.removeAttribute("style"); return 多; })(), 体: body.scrollWidth - body.clientWidth, 页: document.documentElement.scrollWidth - window.innerWidth, 点得中: !!hit && btn.contains(hit), 右: r.right <= window.innerWidth };
    });
    expect(量).toEqual({ 表: 0, 体: 0, 页: 0, 点得中: true, 右: true });
  } finally { await page.close(); }
});

// 多个号码（员工反馈「客户会留多个电话或者微信号，需要可以新增多个添加框」）：第一行下面「加一个号码」，类型 + 号码 + 去掉；
// 新行类型默认跟第一行（类型表同 AI 新线索卡，号码类型字典八种）；连第一行最多 20 行；交的时候空行丢掉、跟着主要联系人交（联系人.号码们），第一行照旧是 企业号码
it("多个号码：加一行类型默认跟第一行、能改类型、能去掉；空行不交；只填第一行不带 号码们", async () => {
  const page = await 开(1280);
  try {
    const 框 = page.getByRole("dialog");
    await 框.getByLabel("号码", { exact: true }).fill("13905712266");
    const 第一行类型 = await 框.locator("[data-ge='号码'] .ant-select").first().innerText();
    const 加 = 框.getByRole("button", { name: "加一个号码" });
    // 刚填完第一行号码会再渲染一次（查重提示），紧跟着的一下点击可能落空：点到第 2 行出来为止
    await expect.poll(async () => {
      if ((await 框.getByLabel("第 2 个号码", { exact: true }).count()) === 0) await 加.click();
      return 框.getByLabel("第 2 个号码", { exact: true }).count();
    }).toBe(1);
    // 多加的行用号码类型字典的叫法（同 AI 新线索卡）：第一行「手机号」→ 新行「手机」
    expect(await 框.locator("[data-testid='wizard-more-numbers'] .ant-select").first().innerText()).toBe("手机");
    await 框.getByLabel("第 2 个号码", { exact: true }).fill("13905712267");
    await 加.click();
    await 选(page, "第 3 个号码类型", "微信");
    await 框.getByLabel("第 3 个号码", { exact: true }).fill("wx_buyer01");
    await 加.click();
    await 加.click();
    // 第 5 行填了再去掉，第 4 行空着
    await 框.getByLabel("第 5 个号码", { exact: true }).fill("要去掉的");
    await 框.getByRole("button", { name: "去掉第 5 个号码" }).click();
    expect(await 框.getByLabel("第 5 个号码", { exact: true }).count()).toBe(0);
    await 框.getByLabel("客户名称").fill("华东展具");
    await 框.getByLabel("联系人姓名").fill("王总");
    await 选(page, "渠道触点", "公司资源");
    await 选(page, "业务线", "内贸");
    await 框.getByLabel("沟通内容").fill("客户留了两个手机一个微信");
    await 框.getByRole("button", { name: /^(保\s*存|新建客户)$/ }).click();
    await expect.poll(async () => (await 调(page)).find((x) => x[0] === "建档只建客户")).toBeTruthy();
    const 交 = (await 调(page)).find((x) => x[0] === "建档只建客户")![1] as { 客户: Record<string, unknown>; 联系人: Record<string, unknown> };
    // 第一行照旧是 企业号码（默认手机号）；多加的跟着联系人交，空行、去掉的不在里面
    expect(第一行类型).toBe("手机号");
    expect(交.客户.企业号码).toEqual({ 类型: "手机号", 值: "13905712266" });
    expect(交.联系人.号码们).toEqual([{ kind: "phone", value: "13905712267" }, { kind: "wechat", value: "wx_buyer01" }]);
  } finally { await page.close(); }
});

it("多个号码：只填第一行时不带 号码们；连第一行 20 行后「加一个号码」不再摆", async () => {
  const page = await 开(1280);
  try {
    const 框 = page.getByRole("dialog");
    const 加 = 框.getByRole("button", { name: "加一个号码" });
    for (let i = 0; i < 19; i++) await 加.click();
    expect(await 框.getByLabel("第 20 个号码", { exact: true }).count()).toBe(1);
    expect(await 加.count()).toBe(0);
    await 框.getByRole("button", { name: "去掉第 20 个号码" }).click();
    await 加.waitFor();
    // 空行全不交：只填第一行的照旧没有 号码们
    await 框.getByLabel("号码", { exact: true }).fill("13905712266");
    await 框.getByLabel("客户名称").fill("华东展具");
    await 框.getByLabel("联系人姓名").fill("王总");
    await 选(page, "渠道触点", "公司资源");
    await 选(page, "业务线", "内贸");
    await 框.getByLabel("沟通内容").fill("只留了一个号");
    await 框.getByRole("button", { name: /^(保\s*存|新建客户)$/ }).click();
    await expect.poll(async () => (await 调(page)).find((x) => x[0] === "建档只建客户")).toBeTruthy();
    const 交 = (await 调(page)).find((x) => x[0] === "建档只建客户")![1] as { 联系人: Record<string, unknown> };
    expect("号码们" in 交.联系人).toBe(false);
  } finally { await page.close(); }
});

it.each([1024, 1280, 1366])("Windows %ipx + 多个超长号码：弹窗里不横向溢出，每行类型、号码、去掉都在框里", async (w) => {
  const page = await 开(w, { __开关: "开" });
  try {
    const 框 = page.getByRole("dialog");
    const 加 = 框.getByRole("button", { name: "加一个号码" });
    for (let i = 0; i < 3; i++) await 加.click();
    for (let i = 2; i <= 4; i++) await 框.getByLabel(`第 ${i} 个号码`, { exact: true }).fill("very.long.purchasing.mailbox.name@example-supplier-company-with-long-name.com");
    const 量 = await page.evaluate(() => {
      const s = document.querySelector(".cr-sheet") as HTMLElement;
      const body = document.querySelector(".ant-modal-body") as HTMLElement;
      const 块 = document.querySelector("[data-testid='wizard-more-numbers']") as HTMLElement;
      const 块框 = 块.getBoundingClientRect();
      const 出格 = [...块.querySelectorAll(".ant-space-compact > *")].filter((e) => { const r = e.getBoundingClientRect(); return r.right > 块框.right + 0.5 || r.left < 块框.left - 0.5; }).length;
      return { 表: (() => { const f = s.querySelector<HTMLElement>(".cr-foot"); if (f) { f.style.marginInline = "0"; f.style.paddingInline = "0"; } /* 底栏有意铺到弹窗两边（UI-1226），量里面的字格时先收回来；弹窗、整页不横滚另有断言 */ const 多 = s.scrollWidth - s.clientWidth; f?.removeAttribute("style"); return 多; })(), 体: body.scrollWidth - body.clientWidth, 页: document.documentElement.scrollWidth - window.innerWidth, 出格 };
    });
    expect(量, `${w}`).toEqual({ 表: 0, 体: 0, 页: 0, 出格: 0 });
  } finally { await page.close(); }
});

it.each([1024, 1280, 1366])("Windows %ipx 市场成员选自动分配：业务线换成可改的「分配方向」，默认来源写明（区域空 → 电话），不溢出", async (w) => {
  const page = await 开(w, { __开关: "锁开", __标题: "新线索", __市场: true });
  try {
    const 框 = page.getByRole("dialog");
    expect(await 框.getByTestId("wizard-bizline").count()).toBe(1);
    await 选(page, "分配方式", "自动分配");
    const 为什么 = 框.getByTestId("wizard-direction-why");
    await 为什么.waitFor();
    expect(await 为什么.innerText()).toContain("客户没填区域，按全部销售分配，建议补区域");
    expect(await 框.getByTestId("wizard-bizline").count()).toBe(0);
    // 填了大陆手机号：默认跟着变成「按电话（大陆手机号）：内贸」，下拉显示内贸
    await 框.getByLabel("号码", { exact: true }).fill("13905712266");
    await expect.poll(() => 为什么.innerText()).toContain("按电话（大陆手机号）：内贸");
    expect(await 框.getByTestId("wizard-direction").innerText()).toContain("内贸");
    // 市场不是销售：没有「分出去后看不到」黄条
    expect(await 框.getByTestId("wizard-auto-warn").count()).toBe(0);
    await 框.getByLabel("客户名称").fill("某某超长名字的智能制造装备与工业自动化系统集成有限公司华东区域采购中心第二分部");
    const 量 = await page.evaluate(() => {
      const s = document.querySelector(".cr-sheet") as HTMLElement;
      const body = document.querySelector(".ant-modal-body") as HTMLElement;
      const 格 = document.querySelector("[data-testid='wizard-direction']") as HTMLElement;
      return { 表: (() => { const f = s.querySelector<HTMLElement>(".cr-foot"); if (f) { f.style.marginInline = "0"; f.style.paddingInline = "0"; } /* 底栏有意铺到弹窗两边（UI-1226），量里面的字格时先收回来；弹窗、整页不横滚另有断言 */ const 多 = s.scrollWidth - s.clientWidth; f?.removeAttribute("style"); return 多; })(), 体: body.scrollWidth - body.clientWidth, 页: document.documentElement.scrollWidth - window.innerWidth, 格: 格.scrollWidth - 格.clientWidth };
    });
    expect(量).toEqual({ 表: 0, 体: 0, 页: 0, 格: 0 });
    // 换回指定分配：业务线下拉回来
    await 选(page, "分配方式", "指定分配");
    await 框.getByTestId("wizard-bizline").waitFor();
  } finally { await page.close(); }
});

it("市场成员选自动分配：没改分配方向 = 不交（服务端按默认算）；改成外贸 = 交外贸；没手机按我的事业部", async () => {
  {
    const page = await 开(1280, { __开关: "锁开", __标题: "新线索", __市场: true, __本人线: "外贸" });
    try {
      const 框 = page.getByRole("dialog");
      await 选(page, "分配方式", "自动分配");
      await expect.poll(() => 框.getByTestId("wizard-direction-why").innerText()).toContain("按你所在事业部：外贸");
      await 框.getByLabel("号码", { exact: true }).fill("13905712266");
      await expect.poll(() => 框.getByTestId("wizard-direction-why").innerText()).toContain("按电话（大陆手机号）：内贸");
      await 选(page, "分配方向", "外贸");
      await expect.poll(() => 框.getByTestId("wizard-direction-why").innerText()).toContain("你改成了外贸（默认按电话（大陆手机号）：内贸）");
      await 框.getByLabel("客户名称").fill("华东展具");
      await 框.getByLabel("联系人姓名").fill("王总");
      await 选(page, "渠道触点", "公司资源");
      await 框.getByLabel("项目名称").fill("华东展具-一期");
      await 框.getByLabel("沟通内容").fill("客户要报价");
      await 框.getByRole("button", { name: /^(保\s*存|新建客户)$/ }).click();
      await expect.poll(async () => (await 调(page)).find((x) => x[0] === "建档向导")).toBeTruthy();
      const 交 = (await 调(page)).find((x) => x[0] === "建档向导")![1] as { 项目: Record<string, unknown> };
      expect(交.项目).toMatchObject({ 分配方式: 1, 业务线: null, 分配方向: "外贸" });
    } finally { await page.close(); }
  }
});

it("市场成员选自动分配：没选业务线也能建，交的业务线是 null（服务端按客户区域定）", async () => {
  const page = await 开(1280, { __开关: "锁开", __标题: "新线索", __市场: true });
  try {
    const 框 = page.getByRole("dialog");
    await 框.getByLabel("号码", { exact: true }).fill("13905712266");
    await 框.getByLabel("客户名称").fill("华东展具");
    await 框.getByLabel("联系人姓名").fill("王总");
    await 选(page, "渠道触点", "公司资源");
    await 框.getByLabel("项目名称").fill("华东展具-一期");
    await 选(page, "分配方式", "自动分配");
    await 框.getByLabel("沟通内容").fill("客户要报价");
    await 框.getByRole("button", { name: /^(保\s*存|新建客户)$/ }).click();
    await expect.poll(async () => (await 调(page)).find((x) => x[0] === "建档向导")).toBeTruthy();
    const 交 = (await 调(page)).find((x) => x[0] === "建档向导")![1] as { 项目: Record<string, unknown> };
    expect(交.项目).toMatchObject({ 分配方式: 1, 业务线: null, 分配方向: null });
  } finally { await page.close(); }
});

it("市场成员给有地址的老客户新增项目、选自动分配：只读显示客户区域定的线，交的业务线是 null", async () => {
  const page = await 开(1280, { __开关: "开", __标题: "新增项目", __市场: true, __区域线: "内贸" });
  try {
    const 框 = page.getByRole("dialog");
    await 框.getByLabel("客户名称").fill("华东");
    await page.locator(".ant-select-dropdown:visible").getByText("华东展具", { exact: false }).first().click();
    await 框.getByTestId("wizard-old-customer").waitFor();
    await 选(page, "分配方式", "自动分配");
    await expect.poll(() => 框.getByTestId("wizard-direction-why").innerText()).toContain("按客户区域：内贸");
    await 框.getByLabel("项目名称").fill("华东展具-二期");
    await 框.getByLabel("沟通内容").fill("老客户要加一套");
    await 框.getByRole("button", { name: /^(保\s*存|新建客户)$/ }).click();
    await expect.poll(async () => (await 调(page)).find((x) => x[0] === "给客户建项目")).toBeTruthy();
    const 交 = (await 调(page)).find((x) => x[0] === "给客户建项目")![1] as { 项目: Record<string, unknown> };
    expect(交.项目).toMatchObject({ 分配方式: 1, 业务线: null });
  } finally { await page.close(); }
});

// 联系人姓名企业版选填（11-17「联系人姓名不一定知道」，同服务端 联系人姓名问题）：姓名和联系方式至少一项
it("填了号码不离开输入框直接点「保存」：查重照常触发，缺项按刚填的号码算——联系人那条不报红，焦点落渠道（3703 补点 ad2883cd；1280 / 390）", async () => {
  for (const w of [1280, 390]) {
    const page = await 开(w, { __渠道们: [{ id: "ch1", name: "广交会", attr: null, platform: "展会", active: true }] });
    try {
      const 框 = page.getByRole("dialog");
      // 查重晚回来（真服务端要走一趟网络）：点保存那一下联系人电话还没被号码带上
      await page.evaluate(() => { (window as unknown as { __查号慢: boolean }).__查号慢 = true; });
      await 框.getByLabel("客户名称").fill("华东展具"); // E-1033 名称必填，先填好，免得它排在来源前面抢焦点
      const 号码 = 框.getByLabel("号码", { exact: true });
      await 号码.fill("13905712266");
      expect(await page.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? null)).toBe("号码");
      await 框.getByRole("button", { name: /^(保\s*存|新建客户)$/ }).click();
      await 框.getByRole("status").filter({ hasText: /还差 \d+ 项/ }).waitFor();
      // 这一下：联系人那格不红、焦点在渠道那格
      expect(await 框.locator("[data-ge='联系人'] [role=alert]").count()).toBe(0);
      expect(await 框.getByText("联系人姓名和联系方式至少填一项").count()).toBe(0);
      await expect.poll(() => page.evaluate(() => document.activeElement?.closest("[data-ge]")?.getAttribute("data-ge") ?? null)).toBe("来源");
      // 失焦查重照常发了一次，回来后号码带进联系人电话
      expect((await 调(page)).filter((x) => x[0] === "查号码")).toEqual([["查号码", "手机号", "13905712266"]]);
      await expect.poll(() => 框.getByLabel("联系人电话").inputValue()).toBe("13905712266");
      expect(await 框.locator("[data-ge='联系人'] [role=alert]").count()).toBe(0);
      expect((await 调(page)).filter((x) => String(x[0]).startsWith("建档")).length).toBe(0);
    } finally { await page.close(); }
  }
});

it("企业版联系人姓名选填：空名 + 联系人电话能交（姓名交空串）；姓名和联系人号码全空就地拦「联系人姓名和联系方式至少填一项」", async () => {
  const page = await 开(1280);
  try {
    const 框 = page.getByRole("dialog");
    await 框.getByLabel("号码", { exact: true }).fill("13905712266");
    await 框.getByLabel("客户名称").fill("华东展具");
    await 选(page, "渠道触点", "公司资源");
    await 选(page, "业务线", "内贸");
    await 框.getByLabel("沟通内容").fill("只知道电话");
    // 全空：联系人电话清掉、姓名不填，点建好就地标红那句，不交
    await 框.getByLabel("联系人电话").fill("");
    await 框.getByRole("button", { name: /^(保\s*存|新建客户)$/ }).click();
    await 框.getByText("联系人姓名和联系方式至少填一项").first().waitFor();
    expect((await 调(page)).find((x) => x[0] === "建档只建客户")).toBeUndefined();
    // 填上联系人电话、姓名还空着：能交，姓名是空串
    await 框.getByLabel("联系人电话").fill("13905712266");
    await 框.getByRole("button", { name: /^(保\s*存|新建客户)$/ }).click();
    await expect.poll(async () => (await 调(page)).find((x) => x[0] === "建档只建客户")).toBeTruthy();
    const 交 = (await 调(page)).find((x) => x[0] === "建档只建客户")![1] as { 联系人: Record<string, unknown> };
    expect(交.联系人).toMatchObject({ name: "", phone: "13905712266" });
  } finally { await page.close(); }
});

it("企业版联系人姓名选填：空名 + 只有多加的号码也能交", async () => {
  const page = await 开(1280);
  try {
    const 框 = page.getByRole("dialog");
    await 框.getByLabel("号码", { exact: true }).fill("13905712266");
    await 框.getByLabel("客户名称").fill("华东展具");
    await 选(page, "渠道触点", "公司资源");
    await 选(page, "业务线", "内贸");
    await 框.getByLabel("沟通内容").fill("只留了微信");
    await 框.getByLabel("联系人电话").fill("");
    await 框.getByRole("button", { name: "加一个号码" }).click();
    await 选(page, "第 2 个号码类型", "微信");
    await 框.getByLabel("第 2 个号码", { exact: true }).fill("wx_buyer01");
    await 框.getByRole("button", { name: /^(保\s*存|新建客户)$/ }).click();
    await expect.poll(async () => (await 调(page)).find((x) => x[0] === "建档只建客户")).toBeTruthy();
    const 交 = (await 调(page)).find((x) => x[0] === "建档只建客户")![1] as { 联系人: Record<string, unknown> };
    expect(交.联系人).toMatchObject({ name: "", 号码们: [{ kind: "wechat", value: "wx_buyer01" }] });
  } finally { await page.close(); }
});

it("首条沟通的方式按个人习惯默认（11-18），建好交的就是它；填默认不算打字、不留草稿", async () => {
  const page = await 开(1280, { __习惯: { type: "WECHAT", method: "微信沟通" } });
  try {
    const 框 = page.getByRole("dialog");
    const 方式 = 框.getByLabel("沟通方式", { exact: true }).locator("xpath=ancestor::div[contains(@class,'ant-select')][1]");
    await expect.poll(() => 方式.innerText()).toContain("微信沟通");
    expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.includes("项目建档向导")).length)).toBe(0);
    await 框.getByLabel("号码", { exact: true }).fill("13905712266");
    await 框.getByLabel("客户名称").fill("华东展具");
    await 框.getByLabel("联系人姓名").fill("王总");
    await 选(page, "渠道触点", "公司资源");
    await 选(page, "业务线", "内贸");
    await 框.getByLabel("沟通内容").fill("微信上要了报价");
    await 框.getByRole("button", { name: /^(保\s*存|新建客户)$/ }).click();
    await expect.poll(async () => (await 调(page)).find((x) => x[0] === "建档只建客户")).toBeTruthy();
    const 交 = (await 调(page)).find((x) => x[0] === "建档只建客户")![1] as { 跟进: Record<string, unknown> };
    expect(交.跟进).toMatchObject({ type: "WECHAT", content: "微信上要了报价" });
  } finally { await page.close(); }
});

it("带回了草稿（草稿里选过方式）：以草稿为准，个人习惯不盖它", async () => {
  const 稿 = { 稿: { phone: "", 号码类型: "手机号", 联系人: { name: "", position: "", phone: "", email: "", wechat: "" }, 客户: { name: "上次没建完", school: "", remark: "" }, 项目: { name: "", ownerId: "u1", amount: null, currency: "CNY", remark: "" }, 跟进: { type: "EMAIL", content: "", occurredAt: "2026-11-17 10:00" } } };
  const page = await 开(1280, { __习惯: { type: "WECHAT", method: "微信沟通" } }, { "daedalus:草稿:u1:项目建档向导": JSON.stringify({ at: Date.now(), v: 稿 }) });
  try {
    const 框 = page.getByRole("dialog");
    await expect.poll(() => 框.getByLabel("客户名称").inputValue()).toBe("上次没建完");
    await page.waitForTimeout(300);
    const 方式 = 框.getByLabel("沟通方式", { exact: true }).locator("xpath=ancestor::div[contains(@class,'ant-select')][1]");
    expect(await 方式.innerText()).toContain("邮件沟通");
  } finally { await page.close(); }
});

it.each([1024, 1280, 1366])("Windows %ipx 项目开关关着：也摆「指定回复时间」、不摆「分配时间」；填了自动打开「有项目」，值带过去、建好交在项目上；不溢出", async (w) => {
  const page = await 开(w);
  try {
    const 框 = page.getByRole("dialog");
    const 开关 = 框.getByRole("switch", { name: "有项目" });
    expect(await 开关.getAttribute("aria-checked")).toBe("false");
    expect(await 框.getByLabel("指定回复时间开始").count()).toBe(1);
    expect(await 框.getByLabel("项目名称").count()).toBe(0);
    expect(await 框.locator("[data-ge='分配时间']").count()).toBe(0);
    const 量 = () => page.evaluate(() => {
      const s = document.querySelector(".cr-sheet") as HTMLElement;
      const body = document.querySelector(".ant-modal-body") as HTMLElement;
      return { 表: (() => { const f = s.querySelector<HTMLElement>(".cr-foot"); if (f) { f.style.marginInline = "0"; f.style.paddingInline = "0"; } /* 底栏有意铺到弹窗两边（UI-1226），量里面的字格时先收回来；弹窗、整页不横滚另有断言 */ const 多 = s.scrollWidth - s.clientWidth; f?.removeAttribute("style"); return 多; })(), 体: body.scrollWidth - body.clientWidth, 页: document.documentElement.scrollWidth - window.innerWidth };
    });
    expect(await 量(), `${w} 关着`).toEqual({ 表: 0, 体: 0, 页: 0 });
    const 开始 = 框.getByLabel("指定回复时间开始");
    await 开始.click();
    await 开始.fill("2026-11-20 15:00");
    await 开始.press("Enter");
    await expect.poll(() => 开关.getAttribute("aria-checked")).toBe("true");
    await 框.getByLabel("项目名称").waitFor();
    // 打开以后只剩项目块里那一格，值还在
    expect(await 框.getByLabel("指定回复时间开始").count()).toBe(1);
    expect(await 框.getByLabel("指定回复时间开始").inputValue()).toBe("2026-11-20 15:00");
    // 分配时间：指定分配（默认）才出现，照旧
    expect(await 框.locator("[data-ge='分配时间']").count()).toBe(1);
    expect(await 量(), `${w} 打开后`).toEqual({ 表: 0, 体: 0, 页: 0 });
    if (w !== 1280) return;
    await 框.getByLabel("号码", { exact: true }).fill("13905712266");
    await 框.getByLabel("客户名称").fill("华东展具");
    await 框.getByLabel("联系人姓名").fill("王总");
    await 选(page, "渠道触点", "公司资源");
    await 框.getByLabel("项目名称").fill("展台项目");
    await 选(page, "业务线", "内贸");
    await 框.getByLabel("沟通内容").fill("客户要求周四下午回电");
    await 框.getByRole("button", { name: /^(保\s*存|新建客户)$/ }).click();
    await expect.poll(async () => (await 调(page)).find((x) => x[0] === "建档向导")).toBeTruthy();
    const 交 = (await 调(page)).find((x) => x[0] === "建档向导")![1] as { 项目: Record<string, unknown> };
    expect(交.项目).toMatchObject({ 指定回复开始: "2026-11-20 15:00", 指定回复结束: null });
  } finally { await page.close(); }
});

/** 拦下 /api/attachments 的上传：记下网址和请求头，按 __传回 回 */
async function 接上传(page: Page, 回: (n: number) => { status: number; body: unknown } = () => ({ status: 200, body: { 附件: { id: "a1" } } })) {
  const 收到: { url: string; 票: string | null; 类型: string | null }[] = [];
  await page.route((u) => u.pathname.startsWith("/api/attachments"), async (r) => {
    const 头 = r.request().headers();
    收到.push({ url: r.request().url(), 票: 头["x-first-follow-ticket"] ?? null, 类型: 头["content-type"] ?? null });
    const x = 回(收到.length);
    await r.fulfill({ status: x.status, contentType: "application/json", body: JSON.stringify(x.body) });
  });
  return 收到;
}
const 填好新客户 = async (page: Page, 带项目: boolean) => {
  const 框 = page.getByRole("dialog");
  await 框.getByLabel("号码", { exact: true }).fill("13905712266");
  await 框.getByLabel("客户名称").fill("华东展具");
  await 框.getByLabel("联系人姓名").fill("王总");
  await 选(page, "渠道触点", "公司资源");
  if (带项目) await 框.getByLabel("项目名称").fill("展台项目");
  await 选(page, "业务线", "内贸");
  await 框.getByLabel("沟通内容").fill("客户发来需求截图");
};

it.each([1024, 1280, 1366])("Windows %ipx 首条沟通下「截图 / 附件」：选文件 + 粘贴截图都挑上，长文件名不横撑；建好交 要传附件，凭票逐个传到首条沟通", async (w) => {
  const page = await 开(w, { __开关: "锁开", __标题: "新线索", __回: { ok: true, customerId: "c1", projectId: "p1", 附件票: { followUpId: "f1", 票: "ticket-1" } } });
  try {
    const 收到 = await 接上传(page);
    const 框 = page.getByRole("dialog");
    const 区 = 框.getByTestId("wizard-attachments");
    await 区.waitFor();
    expect(await 区.innerText()).toContain("截图 / 附件");
    const 长名 = `${"客户发来的需求说明截图".repeat(6)}.png`;
    await 区.locator("input[type=file]").setInputFiles({ name: 长名, mimeType: "image/png", buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47]) });
    await 区.getByText(长名).waitFor();
    // Ctrl/⌘V 粘截图：焦点在弹窗里（不在输入框里），剪贴板里只有图
    await 区.click({ position: { x: 2, y: 2 } });
    const 拦了 = await page.evaluate(() => {
      const dt = new DataTransfer();
      dt.items.add(new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], "image.png", { type: "image/png" }));
      const ev = new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true });
      (document.activeElement ?? document.body).dispatchEvent(ev);
      return ev.defaultPrevented;
    });
    expect(拦了).toBe(true);
    await expect.poll(() => 区.locator(".follow-att-file").count()).toBe(2);
    expect(await 区.innerText()).toMatch(/截图-\d{8}-\d{6}\.png/);
    const 量 = await page.evaluate(() => {
      const s = document.querySelector(".cr-sheet") as HTMLElement;
      const body = document.querySelector(".ant-modal-body") as HTMLElement;
      const 区 = document.querySelector("[data-testid='wizard-attachments']") as HTMLElement;
      const 框 = 区.getBoundingClientRect();
      const 出格 = [...区.querySelectorAll(".follow-att-file > *")].filter((e) => { const r = e.getBoundingClientRect(); return r.right > 框.right + 0.5; }).length;
      return { 表: (() => { const f = s.querySelector<HTMLElement>(".cr-foot"); if (f) { f.style.marginInline = "0"; f.style.paddingInline = "0"; } /* 底栏有意铺到弹窗两边（UI-1226），量里面的字格时先收回来；弹窗、整页不横滚另有断言 */ const 多 = s.scrollWidth - s.clientWidth; f?.removeAttribute("style"); return 多; })(), 体: body.scrollWidth - body.clientWidth, 页: document.documentElement.scrollWidth - window.innerWidth, 出格 };
    });
    expect(量, `${w}`).toEqual({ 表: 0, 体: 0, 页: 0, 出格: 0 });
    if (w !== 1280) return;
    await 填好新客户(page, true);
    await 框.getByRole("button", { name: /^(保\s*存|新建客户)$/ }).click();
    await expect.poll(async () => (await 调(page)).find((x) => x[0] === "建档向导")).toBeTruthy();
    const 交 = (await 调(page)).find((x) => x[0] === "建档向导")![1] as { 要传附件?: boolean };
    expect(交.要传附件).toBe(true);
    await expect.poll(() => 收到.length).toBe(2);
    expect(收到.every((x) => x.url.includes("followUpId=f1") && x.票 === "ticket-1")).toBe(true);
    expect(收到.some((x) => x.url.includes("x-first-follow-ticket") || x.url.includes("票"))).toBe(false);
  } finally { await page.close(); }
});

it("截图没传上：建好照旧，底栏写清几个没传上、点「知道了」再走；没挑附件不交 要传附件、不传", async () => {
  const page = await 开(1280, { __开关: "锁开", __标题: "新线索", __回: { ok: true, customerId: "c1", projectId: "p1", 附件票: { followUpId: "f1", 票: "ticket-1" } } });
  try {
    await 接上传(page, () => ({ status: 403, body: { error: "只有项目负责人能传附件，项目组成员只能看" } }));
    const 框 = page.getByRole("dialog");
    await 框.getByTestId("wizard-attachments").locator("input[type=file]").setInputFiles({ name: "需求.png", mimeType: "image/png", buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47]) });
    await 填好新客户(page, true);
    await 框.getByRole("button", { name: /^(保\s*存|新建客户)$/ }).click();
    // 先出「正在传」再变失败提示；等最终那句，负载高时不会读到中间态
    const 话 = 框.getByRole("status").filter({ hasText: /只有项目负责人能传附件/ });
    await 话.waitFor();
    expect(await 话.innerText()).toContain("截图");
    await 框.getByRole("button", { name: "知道了" }).waitFor();
  } finally { await page.close(); }
  const 二 = await 开(1280, { __开关: "锁开", __标题: "新线索" });
  try {
    const 收到 = await 接上传(二);
    await 填好新客户(二, true);
    await 二.getByRole("dialog").getByRole("button", { name: /^(保\s*存|新建客户)$/ }).click();
    await expect.poll(async () => (await 调(二)).find((x) => x[0] === "建档向导")).toBeTruthy();
    expect(((await 调(二)).find((x) => x[0] === "建档向导")![1] as { 要传附件?: boolean }).要传附件).toBeFalsy();
    await 二.waitForTimeout(300);
    expect(收到.length).toBe(0);
  } finally { await 二.close(); }
});

it.each([1024, 1280, 1366])("Windows %ipx 没开项目（只建客户）：照样摆「截图 / 附件」，长文件名不横撑；建好交 要传附件，凭票传到首条沟通", async (w) => {
  const page = await 开(w, { __回只客户: { ok: true, customerId: "c2", projectId: null, 附件票: { followUpId: "f2", 票: "ticket-2" } } });
  try {
    const 收到 = await 接上传(page);
    const 框 = page.getByRole("dialog");
    const 区 = 框.getByTestId("wizard-attachments");
    await 区.waitFor();
    expect(await 区.innerText()).not.toContain("才能加");
    const 长名 = `${"只建客户时客户发来的需求截图".repeat(6)}.png`;
    await 区.locator("input[type=file]").setInputFiles({ name: 长名, mimeType: "image/png", buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47]) });
    await 区.getByText(长名).waitFor();
    const 量 = await page.evaluate(() => {
      const s = document.querySelector(".cr-sheet") as HTMLElement;
      const body = document.querySelector(".ant-modal-body") as HTMLElement;
      const 区 = document.querySelector("[data-testid='wizard-attachments']") as HTMLElement;
      const 框 = 区.getBoundingClientRect();
      const 出格 = [...区.querySelectorAll(".follow-att-file > *")].filter((e) => { const r = e.getBoundingClientRect(); return r.right > 框.right + 0.5; }).length;
      return { 表: (() => { const f = s.querySelector<HTMLElement>(".cr-foot"); if (f) { f.style.marginInline = "0"; f.style.paddingInline = "0"; } /* 底栏有意铺到弹窗两边（UI-1226），量里面的字格时先收回来；弹窗、整页不横滚另有断言 */ const 多 = s.scrollWidth - s.clientWidth; f?.removeAttribute("style"); return 多; })(), 体: body.scrollWidth - body.clientWidth, 页: document.documentElement.scrollWidth - window.innerWidth, 出格 };
    });
    expect(量, `${w}`).toEqual({ 表: 0, 体: 0, 页: 0, 出格: 0 });
    if (w !== 1280) return;
    await 填好新客户(page, false);
    await 框.getByRole("button", { name: /^(保\s*存|新建客户)$/ }).click();
    await expect.poll(async () => (await 调(page)).find((x) => x[0] === "建档只建客户")).toBeTruthy();
    expect(((await 调(page)).find((x) => x[0] === "建档只建客户")![1] as { 要传附件?: boolean }).要传附件).toBe(true);
    await expect.poll(() => 收到.length).toBe(1);
    expect(收到.every((x) => x.url.includes("followUpId=f2") && x.票 === "ticket-2")).toBe(true);
  } finally { await page.close(); }
});

/** 1213A fix70b R2：服务端回错（外贸被拦这类）时，错误条要落进可视区、读屏读得到（role=alert）；桌面本来看得见时不跳动 */
const 错条在视口 = (page: Page) => page.evaluate(() => {
  const e = document.querySelector(".cr-sheet [role=alert].csq-err, [role=alert].csq-err") as HTMLElement | null;
  if (!e) return null;
  const r = e.getBoundingClientRect();
  return { 上: r.top, 下: r.bottom, 视高: window.innerHeight, 页滚: window.scrollY };
});
it.each([[390, 844], [1280, 800]])("服务端回错（只建客户被拦）：%i×%i 错误条在可视区内、role=alert；页面本身不被带着滚", async (w, h) => {
  const 回错 = "你是内贸，不能新建外贸客户。请让外贸的同事建好后，邀请你加入项目组";
  const page = await 开(w, { __回只客户: { ok: false, error: 回错 } });
  try {
    await page.setViewportSize({ width: w, height: h });
    const 框 = page.getByRole("dialog");
    await 填好新客户(page, false);
    await 框.getByRole("button", { name: /^(保\s*存|新建客户)$/ }).click();
    const 条 = page.getByRole("alert").filter({ hasText: 回错 });
    await 条.waitFor();
    await expect.poll(async () => { const m = await 错条在视口(page); return !!m && m.上 >= 0 && m.下 <= m.视高; }, { message: "错误条要落在可视区内" }).toBe(true);
    expect((await 错条在视口(page))!.页滚).toBe(0);
  } finally { await page.close(); }
});

// T-1214：查号的结果直接决定这张表接下来能办什么
const 填号 = async (page: Page, v: string) => {
  const 框 = page.getByRole("dialog").first();
  await 框.getByLabel("号码类型").click();
  await page.locator(".ant-select-dropdown:visible .ant-select-item-option").first().click();
  await 框.getByLabel("号码", { exact: true }).fill(v);
  await 框.getByLabel("号码", { exact: true }).press("Enter");
  return 框;
};
const 撞回 = (状态: string, 撞: object) => ({ __查回: { ok: true, 状态, 提示: 状态, 值: "13800000009", 归属地: null, 撞: { school: null, createdAt: null, ...撞 } } });

const 自己的 = { ...撞回("我的通讯录已有", { id: "c9", name: "示例科技公司", salesOwnerName: "我自己" }), __资料: { 级别: "A", 联系人: "赵虚构", 最近沟通: { 时间: "2000-03-07T02:00:00.000Z", 内容: "约了看样" }, 项目们: [{ id: "p1", name: "一期扩产" }, { id: "p2", name: "二期改造" }] } };
const 认出 = async (page: Page) => { const 框 = await 填号(page, "13800000009"); await 框.getByTestId("wizard-own-info").waitFor(); return 框; };
const 交过 = async (page: Page, 名: string) => (await 调(page)).filter((x) => x[0] === 名).map((x) => x[1]);
const 草稿们 = (page: Page) => page.evaluate(() => Object.fromEntries(Object.keys(localStorage).filter((k) => k.startsWith("daedalus:草稿:")).map((k) => [k, localStorage.getItem(k)!])));

it("号码查出是自己的老客户：客户资料只读摆出带客户页链接、键写「给老客户加项目」、走给客户建项目；换号码回到新建", async () => {
  const page = await 开(1280, 自己的);
  try {
    const 框 = await 认出(page);
    expect(await 框.getByTestId("wizard-own-number").innerText()).toContain("示例科技公司");
    const 资料 = await 框.getByTestId("wizard-own-info").innerText();
    for (const 字 of ["A 重点", "赵虚构", "约了看样"]) expect(资料).toContain(字);
    expect(await 框.getByRole("link", { name: "打开客户页" }).getAttribute("href")).toBe("/customers/c9");
    expect(await 框.getByLabel("项目名称").inputValue()).toBe("示例科技公司");
    expect(await 框.getByRole("button", { name: "给老客户加项目" }).count()).toBe(1);
    await 框.getByRole("button", { name: "换号码" }).click();
    expect(await 框.getByLabel("号码", { exact: true }).inputValue()).toBe("");
    expect(await 框.getByTestId("wizard-own-number").count()).toBe(0);
  } finally { await page.close(); }
});

it("T-1268 点「换号码」：带进联系人电话的号一起清", async () => {
  const page = await 开(1280, 自己的);
  try {
    const 先 = await 填号(page, "13900000001");
    await expect.poll(() => 先.getByLabel("联系人电话").inputValue(), { timeout: 10_000 }).toBe("13900000001");
    const 框 = await 认出(page);
    await 框.getByRole("button", { name: "换号码" }).click();
    expect(await 框.getByLabel("联系人电话").inputValue()).toBe("");
  } finally { await page.close(); }
});

it("T-1268 换号码类型：上一个类型的已查结果清掉，回到手机号重新查", async () => {
  const page = await 开(1280, { __开关: "关", __查名: { 撞: null } });
  try {
    const 框 = await 填号(page, "13900000001");
    const 次 = async () => (await 调(page)).filter((x) => x[0] === "查号码").length;
    const 置错 = (v: boolean) => page.evaluate((x) => { Object.assign(window, { __查号错: x }); }, v);
    await expect.poll(次).toBe(1);
    await 置错(true);
    await 选(page, "号码类型", "微信");
    await 选(page, "号码类型", "手机号");
    await expect.poll(次).toBe(3);
    await 置错(false);
    await 框.getByLabel("号码", { exact: true }).click();
    await 框.getByLabel("联系人姓名").click();
    await expect.poll(次).toBe(4);
  } finally { await page.close(); }
});

it("T-1279 号码撞到自己名下两位：不预选、一位一行；点第二行记到第二位；换号码再填原号还列两位", async () => {
  const 名下 = [{ id: "c9", name: "示例科技公司", 附注: "示例科技公司" }, { id: "c10", name: "样例贸易", 附注: "样例贸易" }];
  const page = await 开(1280, { ...自己的, ...撞回("我的通讯录已有", { id: "c9", name: "示例科技公司", salesOwnerName: "我自己", 名下 }) });
  try {
    const 框 = await 填号(page, "13800000009");
    const 列 = 框.getByTestId("attach-mine-many");
    await 列.waitFor();
    expect(await 框.getByTestId("number-verdict").innerText()).toContain("请选一位");
    expect(await 框.getByTestId("wizard-own-info").count()).toBe(0);
    expect(await 列.getByRole("button", { name: "记到这位" }).count()).toBe(2);
    expect(await 框.getByRole("link", { name: "打开它" }).count()).toBe(0);
    await 列.getByRole("button", { name: "记到这位" }).nth(1).click();
    await 框.getByTestId("wizard-own-info").waitFor();
    await 框.getByRole("button", { name: "换号码" }).click();
    await 填号(page, "13800000009");
    await 列.waitFor();
    expect(await 列.getByRole("button", { name: "记到这位" }).count()).toBe(2);
    await 列.getByRole("button", { name: "记到这位" }).nth(1).click();
    await 框.getByTestId("wizard-own-info").waitFor();
    expect(await 框.getByRole("link", { name: "打开客户页" }).getAttribute("href")).toBe("/customers/c10");
    await 框.getByLabel("沟通内容").fill("要加一套");
    await 框.getByRole("button", { name: "给老客户加项目" }).click();
    await expect.poll(async () => (await 交过(page, "给客户建项目")).length).toBe(1);
    expect((await 交过(page, "给客户建项目"))[0]).toMatchObject({ customerId: "c10", 项目: { name: "样例贸易" } });
    for (const 名 of ["建档向导", "建档只建客户"]) expect(await 交过(page, 名)).toHaveLength(0);
  } finally { await page.close(); }
});

it("老客户加项目：首条沟通必填（缺了在那一格说）；同名项目提示一次，再点才建，换了名字重新提示；建成清草稿", async () => {
  const page = await 开(1280, { ...自己的, __同名: true });
  try {
    const 框 = await 认出(page);
    const 键 = 框.getByRole("button", { name: "给老客户加项目" });
    await 键.click();
    await 框.locator('[data-ge="内容"]').getByText("请填写这次沟通的内容").waitFor();
    expect(await 交过(page, "给客户建项目")).toHaveLength(0);
    await 框.getByLabel("沟通内容").fill("聊了扩产需求");
    await 键.click();
    await 框.getByRole("alert").filter({ hasText: "已有同名项目" }).waitFor();
    await 框.getByLabel("项目名称").fill("换个名字");
    expect(await 框.getByRole("alert").filter({ hasText: "已有同名项目" }).count()).toBe(0);
    await 键.click();
    await 框.getByRole("alert").filter({ hasText: "换个名字" }).waitFor();
    expect(Object.keys(await 草稿们(page)).length).toBe(1);
    await 键.click();
    await expect.poll(async () => (await 交过(page, "给客户建项目")).length).toBe(3);
    const 们 = await 交过(page, "给客户建项目") as { 照建: boolean; customerId: string; 跟进: { content: string } }[];
    expect(们.map((x) => x.照建)).toEqual([false, false, true]);
    expect(们[2]).toMatchObject({ customerId: "c9", 跟进: { content: "聊了扩产需求" } });
    await expect.poll(async () => Object.keys(await 草稿们(page)).length).toBe(0);
  } finally { await page.close(); }
});

it("只记到现有项目：两个以上不预选、没选不让记；内容空就地拦、连点两下只记一次、不建项目", async () => {
  const page = await 开(1280, 自己的);
  try {
    const 框 = await 认出(page);
    await 框.getByRole("button", { name: "只记到现有项目" }).click();
    expect(await 框.getByLabel("项目名称").count()).toBe(0);
    await 框.getByLabel("沟通内容").fill("电话确认了交期");
    const 键 = 框.getByRole("button", { name: "只记这次沟通" });
    await 键.click();
    await 框.getByRole("alert").filter({ hasText: "还没选记到哪个项目" }).waitFor();
    expect(await 交过(page, "记项目沟通")).toHaveLength(0);
    await 选(page, "记到哪个项目", "二期改造");
    await 框.getByLabel("沟通内容").fill("");
    await 键.click();
    await 框.getByRole("alert").filter({ hasText: "请填写这次沟通的内容" }).first().waitFor();
    expect(await 交过(page, "记项目沟通")).toHaveLength(0);
    await 框.getByLabel("沟通内容").fill("电话确认了交期");
    await 键.dblclick();
    await expect.poll(async () => (await 交过(page, "记项目沟通")).length).toBeGreaterThan(0);
    await page.waitForFunction(() => !!(window as unknown as { __跳?: string[] }).__跳?.length);
    const 记 = await 交过(page, "记项目沟通") as [string, { content: string }][];
    expect(记).toHaveLength(1);
    expect(记[0][0]).toBe("p2");
    expect(记[0][1].content).toBe("电话确认了交期");
    expect(await 交过(page, "给客户建项目")).toHaveLength(0);
    expect(Object.keys(await 草稿们(page)).length).toBe(0);
  } finally { await page.close(); }
});

it("只记到现有项目：只有一个在跟的项目就直接选好", async () => {
  const page = await 开(1280, { ...自己的, __资料: { ...自己的.__资料, 项目们: [{ id: "p1", name: "一期扩产" }] } });
  try {
    const 框 = await 认出(page);
    await 框.getByRole("button", { name: "只记到现有项目" }).click();
    await 框.getByLabel("沟通内容").fill("电话确认了交期");
    await 框.getByRole("button", { name: "只记这次沟通" }).click();
    await expect.poll(async () => (await 交过(page, "记项目沟通")).length).toBe(1);
    expect((await 交过(page, "记项目沟通") as [string][])[0][0]).toBe("p1");
  } finally { await page.close(); }
});

it.each([["写得上", undefined], ["写不上", { ok: false, error: "编造的原因" }]])("只记到现有项目时填了指定回复时间（%s）：写到选中的项目上；写不上点名并连项目那几格留草稿", async (_, 改回) => {
  const page = await 开(1280, { ...自己的, ...(改回 ? { __改回: 改回 } : {}) });
  try {
    const 框 = await 认出(page);
    if (改回) await 框.getByLabel("项目名称").fill("编造的新项目");
    await 框.getByRole("button", { name: "只记到现有项目" }).click();
    if (改回) await expect.poll(() => 框.getByTestId("wizard-unrecorded").innerText()).toContain("项目");
    else expect(await 框.getByTestId("wizard-unrecorded").count()).toBe(0);
    const 时 = `${三天后()} 15:00`;
    const 开始 = 框.getByLabel("指定回复时间开始");
    await 开始.click();
    await 开始.fill(时);
    await 开始.press("Enter");
    // 只记沟通：填回复时间不把项目打开
    expect(await 框.getByLabel("项目名称").count()).toBe(0);
    await 选(page, "记到哪个项目", "二期改造");
    await 框.getByLabel("沟通内容").fill("电话确认了交期");
    await 框.getByRole("button", { name: "只记这次沟通" }).click();
    await expect.poll(async () => (await 交过(page, "编辑项目")).length).toBe(1);
    expect((await 交过(page, "编辑项目"))[0]).toEqual(["p2", { 指定回复开始: 时 }]); // 没填的结束不交 = 照项目原来的
    expect(await 交过(page, "记项目沟通")).toHaveLength(1);
    if (!改回) return void await expect.poll(async () => Object.keys(await 草稿们(page)).length).toBe(0);
    await 框.getByRole("status").filter({ hasText: "指定回复时间没记上（编造的原因）" }).waitFor();
    const 稿 = Object.values(await 草稿们(page)).join("");
    for (const 有 of [时, "编造的新项目"]) expect(稿).toContain(有);
    expect(稿).not.toContain("电话确认了交期");
  } finally { await page.close(); }
});

// 项目原来 10:00 – 17:00：[哪格, 填的时刻, 交上去的另一格（undefined = 不交、照原来的）, 那句的尾巴]
it.each([
  ["开始", "15:00", undefined, "没填的结束照原来的"],
  ["开始", "18:00", null, "原来的结束早于新的开始，会清空"],
  ["结束", "08:00", null, "原来的开始晚于新的结束，会清空"],
] as const)("只记到现有项目、项目原有回复时间：只填%s %s，格下写明原值；前后矛盾才清另一格", async (格, 点, 另, 尾) => {
  const D = 三天后(), 项目们 = [{ id: "p1", name: "一期扩产" }, { id: "p2", name: "二期改造", 回复开始: `${D} 10:00`, 回复结束: `${D} 17:00` }];
  const page = await 开(1280, { ...自己的, __资料: { ...自己的.__资料, 项目们 } });
  try {
    const 框 = await 认出(page);
    await 框.getByRole("button", { name: "只记到现有项目" }).click();
    await 选(page, "记到哪个项目", "二期改造");
    expect(await 框.getByText("这个项目原来是").count()).toBe(0);
    const 这格 = 框.getByLabel(`指定回复时间${格}`), 时 = `${D} ${点}`;
    await 这格.click();
    await 这格.fill(时);
    await 这格.press("Enter");
    const 话 = 框.locator(".cr-note").filter({ hasText: "这个项目原来是" });
    await 话.waitFor();
    for (const 有 of ["10:00", "17:00", "存了会换成新的", 尾]) expect(await 话.innerText()).toContain(有);
    await 框.getByLabel("沟通内容").fill("电话确认了交期");
    await 框.getByRole("button", { name: "只记这次沟通" }).click();
    await expect.poll(async () => (await 交过(page, "编辑项目")).length).toBe(1);
    const 另格 = 格 === "开始" ? "指定回复结束" : "指定回复开始";
    expect((await 交过(page, "编辑项目"))[0]).toStrictEqual(["p2", { [`指定回复${格}`]: 时, ...(另 === null ? { [另格]: null } : {}) }]);
  } finally { await page.close(); }
});

const 挑附件 = (page: Page) => page.getByRole("dialog").getByTestId("wizard-attachments").locator("input[type=file]").setInputFiles({ name: "需求.png", mimeType: "image/png", buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47]) });

it("存一半失败再存：项目建了、附件没传上，再点不会建第二个项目", async () => {
  const page = await 开(1280, { ...自己的, __建回: { 附件票: { followUpId: "f1", 票: "t1" } } });
  try {
    await 接上传(page, () => ({ status: 403, body: { error: "只有项目负责人能传附件" } }));
    const 框 = await 认出(page);
    await 框.getByLabel("沟通内容").fill("聊了扩产需求");
    await 挑附件(page);
    await 框.getByRole("button", { name: "给老客户加项目" }).click();
    await 框.getByRole("status").filter({ hasText: /没传上/ }).filter({ hasText: "只有项目负责人能传附件" }).waitFor();
    // 办完底栏只剩「知道了」：没有能再点的提交键
    await 框.getByRole("button", { name: "知道了" }).waitFor();
    expect(await 框.getByRole("button", { name: /保存|加项目|只记这次沟通/ }).count()).toBe(0);
    expect(await 交过(page, "给客户建项目")).toHaveLength(1);
  } finally { await page.close(); }
});

it("只记到现有项目、附件没传上：说清沟通记上了，再点不会记第二条", async () => {
  const page = await 开(1280, 自己的);
  try {
    await 接上传(page, () => ({ status: 403, body: { error: "只有项目负责人能传附件" } }));
    const 框 = await 认出(page);
    await 框.getByRole("button", { name: "只记到现有项目" }).click();
    await 选(page, "记到哪个项目", "一期扩产");
    await 框.getByLabel("沟通内容").fill("发来了样图");
    await 挑附件(page);
    await 框.getByRole("button", { name: "只记这次沟通" }).click();
    await 框.getByRole("status").filter({ hasText: "沟通记上了，1 个截图 / 附件没传上" }).filter({ hasText: "到这条沟通上补传" }).waitFor();
    // 办完底栏只剩「知道了」：没有能再点的提交键
    await 框.getByRole("button", { name: "知道了" }).waitFor();
    expect(await 框.getByRole("button", { name: /保存|加项目|只记这次沟通/ }).count()).toBe(0);
    expect(await 交过(page, "记项目沟通")).toHaveLength(1);
  } finally { await page.close(); }
});

it("查重没回来就点保存：是自己的老客户时什么也不建，回来后转成老客户模式", async () => {
  const page = await 开(1280, { ...自己的, __查号慢: true });
  try {
    await 填好新客户(page, false);
    // 上一个下拉收完再开号码类型，不然点到的是正在收的那个
    await expect.poll(() => page.locator(".ant-select-dropdown:visible").count()).toBe(0);
    const 框 = await 填号(page, "13800000009");
    await 框.getByRole("button", { name: /^(保\s*存|新建客户)$/ }).click();
    await 框.getByTestId("wizard-own-info").waitFor();
    for (const 名 of ["建档向导", "建档只建客户", "给客户建项目"]) expect(await 交过(page, 名)).toHaveLength(0);
  } finally { await page.close(); }
});

it("草稿重开后重新查号：字还在，仍认出是老客户", async () => {
  const page = await 开(1280, 自己的);
  let 存的: Record<string, string>;
  try {
    const 框 = await 认出(page);
    await 框.getByLabel("沟通内容").fill("聊到一半");
    存的 = await 草稿们(page);
  } finally { await page.close(); }
  const 再开 = await 开(1280, 自己的, 存的);
  try {
    const 框 = 再开.getByRole("dialog").first();
    expect(await 框.getByLabel("沟通内容").inputValue()).toBe("聊到一半");
    await 框.getByLabel("号码", { exact: true }).press("Enter");
    await 框.getByTestId("wizard-own-info").waitFor();
    expect(await 框.getByLabel("沟通内容").inputValue()).toBe("聊到一半");
    expect(await 框.getByRole("button", { name: "给老客户加项目" }).count()).toBe(1);
  } finally { await 再开.close(); }
});

it("T-1667 按下时写着「新建客户」、松手前查名回来变成「存为草稿」：不关窗，标红缺的号码；再点一次「存为草稿」才关", async () => {
  const page = await 开(1280);
  try {
    const 框 = page.getByRole("dialog");
    await 框.getByLabel("客户名称").fill("华东展具");
    const 键 = 框.getByRole("button", { name: "新建客户", exact: true }), 格 = (await 键.boundingBox())!;
    await page.mouse.move(格.x + 格.width / 2, 格.y + 格.height / 2);
    await page.mouse.down(); // 失焦查名在这时发出
    await 框.getByRole("button", { name: "存为草稿" }).waitFor();
    await page.mouse.up();
    await 框.locator("[data-ge='号码'] [role=alert]").waitFor();
    await page.waitForTimeout(600); // 关窗有离场动画，等过了再数
    expect(await page.getByRole("dialog").count()).toBe(1);
    expect(await 框.getByLabel("客户名称").inputValue()).toBe("华东展具");
    await 框.getByRole("button", { name: "存为草稿" }).click();
    await page.getByRole("dialog").waitFor({ state: "detached" });
  } finally { await page.close(); }
});

it("T-1667 双击「新建客户」、查名在两下之间回来：第二下不关窗，标红缺的号码", async () => {
  const page = await 开(1280);
  try {
    const 框 = page.getByRole("dialog");
    await 框.getByLabel("客户名称").fill("华东展具");
    const 键 = 框.getByRole("button", { name: "新建客户", exact: true }), 格 = (await 键.boundingBox())!;
    await page.mouse.move(格.x + 格.width / 2, 格.y + 格.height / 2);
    await page.mouse.down(); await page.mouse.up();
    await 框.getByRole("button", { name: "存为草稿" }).waitFor();
    await page.mouse.down({ clickCount: 2 }); await page.mouse.up({ clickCount: 2 });
    await 框.locator("[data-ge='号码'] [role=alert]").waitFor();
    await page.waitForTimeout(600); // 关窗有离场动画，等过了再数
    expect(await page.getByRole("dialog").count()).toBe(1);
    expect(await 框.getByLabel("客户名称").inputValue()).toBe("华东展具");
  } finally { await page.close(); }
});

it("T-1667 客户名只有零宽字符：不算填了名字，主键不变成「存为草稿」", async () => {
  const page = await 开(1280);
  try {
    const 框 = page.getByRole("dialog");
    await 框.getByLabel("客户名称").fill("\u200b\u200b");
    await 框.getByLabel("客户名称").blur();
    await page.waitForTimeout(600);
    expect(await 框.getByRole("button", { name: "存为草稿" }).count()).toBe(0);
  } finally { await page.close(); }
});

it("没号码点「存为草稿」：关掉再打开字还在；草稿按人存，别人的那份带不出来", async () => {
  const 查名 = { __查名: { 撞: null } };
  const page = await 开(1280, 查名);
  let 存的: Record<string, string>;
  try {
    const 框 = page.getByRole("dialog");
    await 框.getByLabel("客户名称").fill("示例新客公司");
    await 框.getByLabel("客户名称").press("Tab");
    await 框.getByRole("button", { name: "存为草稿" }).click();
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    存的 = await 草稿们(page);
    expect(Object.keys(存的)).toEqual([expect.stringContaining(":u1:")]);
  } finally { await page.close(); }
  const 再开 = await 开(1280, 查名, 存的);
  try { expect(await 再开.getByRole("dialog").getByLabel("客户名称").inputValue()).toBe("示例新客公司"); } finally { await 再开.close(); }
  const 换人 = await 开(1280, 查名, Object.fromEntries(Object.entries(存的).map(([k, v]) => [k.replace(":u1:", ":u2:"), v])));
  try { expect(await 换人.getByRole("dialog").getByLabel("客户名称").inputValue()).toBe(""); } finally { await 换人.close(); }
});

it("号码在别人名下：保存键置灰；改了号码立刻放开", async () => {
  const page = await 开(1280, 撞回("重复", { id: null, name: null, salesOwnerName: "李样例" }));
  try {
    const 框 = await 填号(page, "13800000009");
    const 键 = 框.locator(".cr-foot button.ant-btn-primary");
    await expect.poll(() => 键.isDisabled()).toBe(true);
    expect(await 键.locator("xpath=..").getAttribute("aria-description")).toBe("客户在李样例名下，不能重复建档");
    await 框.getByLabel("号码", { exact: true }).fill("13800000008");
    await expect.poll(() => 键.isDisabled()).toBe(false);
  } finally { await page.close(); }
});

// T-1383：只记到现有项目、附了通话记录没录音 → 选「接通了 / 没接通」
const 没联系上须知 = { 上限: 2, 已用: 0, 默认: new Date(1_949_767_200_000 + 3 * 3600_000).toISOString(), 最晚: new Date(1_949_767_200_000 + 2 * 864e5).toISOString() };
async function 附记录(w: number, 须知补: object) {
  const page = await 开(w, { ...自己的, __须知补: 须知补, __记回: { ok: true, followUpId: "f9" } });
  await 接上传(page, () => ({ status: 200, body: { ok: true } }));
  const 框 = await 认出(page);
  await 框.getByRole("button", { name: "只记到现有项目" }).click();
  await 选(page, "记到哪个项目", "一期扩产");
  await 框.getByLabel("沟通内容").fill("打了电话确认交期");
  await 挑附件(page);
  await 选(page, "需求.png 的类型", "通话记录");
  return { page, 框 };
}
type 记参 = [string, { 已接通?: boolean; 没联系上?: boolean; 再联系时间?: string; 下一步?: string | null }];
const 记过 = async (page: Page) => (await 交过(page, "记项目沟通")) as 记参[];

it("向导通话记录没选：说清要选、页面上有处可选，字和附件都在", async () => {
  const { page, 框 } = await 附记录(1280, { 没联系上: 没联系上须知 });
  try {
    await 框.getByRole("radiogroup", { name: "这通电话" }).waitFor();
    await page.evaluate(() => { (window as unknown as { __记回: unknown }).__记回 = { ok: false, error: "附了通话记录，请选接通了还是没接通" }; });
    await 框.getByRole("button", { name: "只记这次沟通" }).click();
    await 框.getByTestId("no-reach").getByRole("alert").filter({ hasText: /接通/ }).waitFor();
    expect(await 框.getByLabel("沟通内容").inputValue()).toBe("打了电话确认交期");
    expect(await 框.getByLabel("需求.png 的类型").count()).toBe(1);
  } finally { await page.close(); }
});

it.each([["接通了", false], ["没接通", false], ["没接通", true]] as const)("向导选「%s」（项目要求下一步：%s）：交给保存动作", async (选项, 要下一步) => {
  const { page, 框 } = await 附记录(1280, { 没联系上: 没联系上须知, 要下一步 });
  try {
    await 框.getByTestId("no-reach").getByText(选项, { exact: true }).click();
    await 框.getByRole("button", { name: "只记这次沟通" }).click();
    await expect.poll(async () => (await 记过(page)).length).toBe(1);
    const 交 = (await 记过(page))[0][1];
    if (选项 === "接通了") { expect(交.已接通).toBe(true); expect(交.没联系上).toBeUndefined(); return; }
    expect(交).toMatchObject({ 没联系上: true, 下一步: "再联系客户" });
    expect(交.已接通).toBeUndefined();
    expect(Date.parse(交.再联系时间!)).toBe(Date.parse(没联系上须知.默认));
  } finally { await page.close(); }
});

it("向导选过以后换掉附件类型 / 删掉附件：不再问，之前选的不带过去", async () => {
  const { page, 框 } = await 附记录(1280, { 没联系上: 没联系上须知 });
  try {
    await 框.getByTestId("no-reach").getByText("没接通", { exact: true }).click();
    await 选(page, "需求.png 的类型", "普通");
    await expect.poll(() => 框.getByRole("radiogroup", { name: "这通电话" }).count()).toBe(0);
    expect(await 框.getByLabel("再联系时间").count()).toBe(0);
    await 框.getByRole("button", { name: "只记这次沟通" }).click();
    await expect.poll(async () => (await 记过(page)).length).toBe(1);
    const 交 = (await 记过(page))[0][1];
    expect([交.已接通, 交.没联系上, 交.再联系时间]).toEqual([undefined, undefined, undefined]);
  } finally { await page.close(); }
});

it("向导开关关着（须知里没有「没联系上」）：不问", async () => {
  const { page, 框 } = await 附记录(1280, {});
  try {
    await 框.getByRole("button", { name: "只记这次沟通" }).click();
    await expect.poll(async () => (await 记过(page)).length).toBe(1);
    expect(await 框.getByTestId("no-reach").count()).toBe(0);
    expect((await 记过(page))[0][1].没联系上).toBeUndefined();
  } finally { await page.close(); }
});

it("向导 390 宽：两个选项点得到、不横滚", async () => {
  const { page, 框 } = await 附记录(390, { 没联系上: 没联系上须知 });
  try {
    for (const 名 of ["接通了", "没接通"]) {
      await 框.getByTestId("no-reach").getByText(名, { exact: true }).click();
      expect(await 框.getByRole("radio", { name: 名 }).isChecked()).toBe(true);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  } finally { await page.close(); }
});
