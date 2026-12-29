/**
 * T-1214 槽一：新建表单里查到本线公海客户，销售点一次「领取并保存」= 领取 → 给客户建项目。服务端规则见 pool-actions / project-actions 的用例
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 时间线动作桩 } from "./helpers/timeline-actions";
import { 补全动作桩 } from "./helpers/action-stubs";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "ent-pool-claim-sales", setup(b) { 时间线动作桩(b);
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){window.__刷新=(window.__刷新??0)+1},push(u){(window.__跳=window.__跳??[]).push(u)},replace(){}});export const usePathname=()=>'/customers';");
  stub(/^next\/link$/, "export default function L({href,children,prefetch,...p}){return <a href={href} {...p}>{children}</a>}");
  stub(/follow-method-actions$/, 补全动作桩("src/app/(app)/follow-method-actions.ts", "export const 沟通方式选项=async()=>null;export const 发起主体选项=async()=>null;export const 我常用的沟通方式=async()=>window.__习惯??null;", "async()=>null"));
  stub(/^\.\.\/actions$/, "export const 建档向导=async(x)=>{(window.__调||=[]).push(['建档向导',x]);return window.__回??{ok:true,customerId:'c1',projectId:'p1'}};export const 建档只建客户=async(x)=>{(window.__调||=[]).push(['建档只建客户',x]);return window.__回只客户??{ok:true,customerId:'c2',projectId:null}};export const 补填项目底价=async()=>({ok:true});export const 项目沟通须知=async(id)=>{await window.__版挡;return {ok:true,能记:true,phase:'线索',要下一步:true,下一步版:window.__版}};");
  stub(/customers\/actions$/, "export const checkDuplicate=async()=>null;export const 推荐人候选=async()=>[];");
  stub(/customers\/\[id\]\/pick$/, "export const 搜客户=async(w)=>{(window.__调||=[]).push(['搜客户',w]);return [{id:'c9',name:'华东展具',附注:'138****5678'}]};");
  stub(/same-number-actions$/, "export const 同号协同录入=async()=>({ok:true});");
  // 查号码：撞上本线公海的「示例贸易」；__我的 = 再认一次时已在我名下
  stub(/(^|\/)number-actions$/, 补全动作桩("src/app/(app)/customers/number-actions.ts", "export const 向导查号码=async(t,v)=>(await window.__查停,v==='13800000003'?{ok:true,状态:'首次录入',提示:'',值:v,撞:null,归属地:null}:{ok:true,状态:window.__我的?'我的通讯录已有':'公海待捞',提示:'这个号码的客户在公海',值:v,撞:{id:'c7',name:'示例贸易',school:null,salesOwnerName:'无负责人',createdAt:null},归属地:null,...(window.__我的?{}:{销售可领:'c7'})});export const 查号码=向导查号码;export const 向导查客户名=async()=>({ok:true,撞:null});export const 查客户名=向导查客户名;"));
  // __领回 换领取的返回；__领抛 = 断网（值 'done' = 服务端其实领成了）
  stub(/(^|\/)pool-actions$/, 补全动作桩("src/app/(app)/customers/pool-actions.ts", "export const 领取=async(...a)=>{(window.__调||=[]).push(['领取',...a]);await new Promise(r=>setTimeout(r,window.__领慢??200));if(window.__领抛){if(window.__领抛==='done')window.__我的=true;window.__领抛=null;throw new Error('网络断了')}return window.__领回??{ok:true,updated:1}};"));
  stub(/customers\/\[id\]\/project-actions$/, 补全动作桩("src/app/(app)/customers/[id]/project-actions.ts", "const 认=(x)=>{const 上=(window.__号||={})[x.提交号];if(!上)return null;const {提交号,照建,要传附件,...容}=x;return 上.容===JSON.stringify(容)?{ok:true,projectId:上.id,已认回:true}:{ok:false,error:'刚才那次已经建好了，这次改的没存',已建好:{projectId:上.id,customerId:x.customerId}}};const 记下=(x,id)=>{const {提交号,照建,要传附件,...容}=x;(window.__号||={})[提交号]={id,容:JSON.stringify(容)}};export const 领取并保存=async(x)=>{(window.__调||=[]).push(['领取并保存',x]);await new Promise(r=>setTimeout(r,window.__领慢??200));const 旧=认(x);if(旧)return 旧.ok?{...旧,customerId:x.customerId,客户名:'示例贸易'}:旧;if(window.__建抛){window.__建抛=false;throw new Error('网络断了')}const e=window.__并回;if(e){window.__并回=null;return e}const 库=window.__库||=[];const id='np'+(9+库.length);库.push({id,name:x.项目?.name??'',at:0});记下(x,id);if(window.__丢回包){window.__丢回包=false;throw new Error('网络断了')}return {ok:true,projectId:id,customerId:x.customerId,客户名:'示例贸易',followUpId:'f1'}};export const 记项目沟通一次=async(号,pid,input,a,b,c)=>{(window.__调||=[]).push(['记项目沟通一次',号,pid,input]);if(window.__记挡){window.__记挡=false;return {ok:false,error:'刚才那次已建好，这次改的没存',已建好:{projectId:'p7',customerId:'c7'}}}return {ok:true,followUpId:'f2',...window.__记回}};export const 给客户建项目=async(x)=>{(window.__调||=[]).push(['给客户建项目',x]);const 旧=认(x);if(旧)return 旧;if(window.__建抛){window.__建抛=false;throw new Error('网络断了')}const r=window.__建回;window.__建回=null;if(r)return r;const 库=window.__库||=[];const 同=库.filter(p=>p.name===x.项目.name).at(-1);if(x.照建===false&&同)return {ok:false,同名项目:true,error:'已有同名项目：'+同.name+'。还要建就再点一次',同名:{id:同.id,我建的:true,建了毫秒:同.at}};const id='np'+(9+库.length);库.push({id,name:x.项目.name,at:0});记下(x,id);if(window.__丢回包){window.__丢回包=false;throw new Error('网络断了')}return {ok:true,projectId:id}};export const 新项目分配数据=async()=>(await window.__分停,{分配方式们:[],默认分配方式:0,是销售:true,客户业务线:'内贸',客户区域线:null,客户有地址:false,资料:{级别:null,联系人:null,最近沟通:null,项目们:[{id:'p7',name:'在推项目'}]}});export const 建项目带走的项目=async()=>({项目数:0,项目:[]});"));
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {建档弹窗} from '@/app/(app)/projects/new/ProjectWizard';import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';import {我Provider} from '@/lib/me-client';
    const 数据={users:[{id:'u1',name:'我自己',email:'a'}],要下一步:false,企业:{渠道们:[],节点们:['潜客培育','线索验证','线索推进'],分配方式们:[{i:3,名:'个人自持'},{i:1,名:'自动分配'}],默认分配方式:window.__默认??3,销售线:window.__线??null,是销售:true,按区域:false,本人线:null,客户只给自己:true}};
    function 页(){const [开,set开]=React.useState(true);window.__开=set开;return <建档弹窗 open={开} 标题="新建线索" 项目={window.__开关||'锁开'} 数据={数据} onClose={()=>set开(false)}/>;}
    createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}><我Provider value={{id:'u1',name:'我自己'}}><页/></我Provider></BusinessProvider></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"', "process.env.CRM_ENTERPRISE": '"1"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(设: Record<string, unknown> = {}) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } }); page.setDefaultTimeout(5000);
  await page.route("http://pcs.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://pcs.test");
  await page.addStyleTag({ content: 读全局样式() });
  await page.evaluate((s) => { localStorage.clear(); Object.assign(window, s); const w = window as unknown as { __查停?: unknown; __放查: () => void }; if (w.__查停) w.__查停 = new Promise<void>((r) => { w.__放查 = r; }); }, 设);
  await page.addScriptTag({ content: bundle });
  const 框 = page.getByRole("dialog");
  await 框.getByLabel("号码", { exact: true }).fill("13800000002");
  await 框.getByLabel("号码", { exact: true }).blur();
  if (!设.__查停 && !设.__我的) await 框.getByText("示例贸易 · 在公海").waitFor();
  return { page, 框 };
}
type 框 = ReturnType<Page["getByRole"]>;
const 调 = (page: Page, 名: string) => page.evaluate((n) => ((window as unknown as { __调?: unknown[][] }).__调 ?? []).filter((x) => x[0] === n), 名);
const 跳 = (page: Page) => page.evaluate(() => (window as unknown as { __跳?: string[] }).__跳 ?? []);
const 键 = (框: 框, 字: string) => 框.getByRole("button", { name: 字, exact: true });
async function 填项目(page: Page, 框: 框) {
  await 框.getByLabel("项目名称").fill("示例项目");
  await 框.getByLabel("沟通内容").fill("约了下周看样品");
  await 框.getByLabel("业务线", { exact: true }).click();
  await page.locator(".ant-select-dropdown:visible .ant-select-item-option").filter({ hasText: "内贸" }).first().click();
}

it("填了项目和沟通：点一次「领取并保存」= 领取 + 给客户建项目，页面到那位客户", async () => {
  const { page, 框 } = await 开();
  try {
    await 填项目(page, 框);
    await 键(框, "领取并保存").click();
    await expect.poll(() => 跳(page)).toContain("/customers/c7?project=np9");
    const 存 = await 调(page, "领取并保存");
    expect(存).toHaveLength(1);
    expect(存[0][1]).toMatchObject({ customerId: "c7", 提交号: expect.stringMatching(/^[\w-]{8,64}$/), 项目: { name: "示例项目" }, 跟进: { content: "约了下周看样品" } });
    for (const 名 of ["领取", "给客户建项目"]) expect(await 调(page, 名)).toHaveLength(0);
  } finally { await page.close(); }
});

it("项目那几格没填齐：就地标红，先不领", async () => {
  const { page, 框 } = await 开();
  try {
    await 框.getByLabel("沟通内容").fill("约了下周看样品");
    await 键(框, "领取并保存").click();
    await 框.getByText("请填写项目名称").waitFor();
    expect(await 调(page, "领取")).toHaveLength(0);
  } finally { await page.close(); }
});

it("什么都没填：键写「领取」，只领取，去那位客户", async () => {
  const { page, 框 } = await 开();
  try {
    const 领键 = 框.getByRole("button", { name: /^领\s?取$/ }); // antd 两个字中间自动加空格
    expect(await 领键.count()).toBe(1); // 判定行里不另摆「领取」
    await 领键.click();
    await expect.poll(() => 跳(page)).toContain("/customers/c7");
    expect(await 调(page, "给客户建项目")).toHaveLength(0);
  } finally { await page.close(); }
});

it("存不成：原因写在表里、客户没领走、字都在；再点一次还是同一个提交号", async () => {
  const { page, 框 } = await 开({ __并回: { ok: false, error: "项目所在地不完整" } });
  try {
    await 填项目(page, 框);
    await 键(框, "领取并保存").click();
    await 框.getByText("项目所在地不完整").first().waitFor();
    expect(await 框.getByLabel("项目名称").inputValue()).toBe("示例项目");
    expect(await 框.getByLabel("沟通内容").inputValue()).toBe("约了下周看样品");
    await 框.getByRole("button", { name: /领取并保存$/ }).click(); // 桩页里转圈节点可能不摘，读屏名带 loading
    await expect.poll(() => 跳(page)).toContain("/customers/c7?project=np9");
    const 号们 = (await 调(page, "领取并保存")).map((x) => (x[1] as { 提交号: string }).提交号);
    expect([号们.length, new Set(号们).size]).toEqual([2, 1]);
    expect(await 调(page, "领取")).toHaveLength(0);
  } finally { await page.close(); }
});

for (const [名, 设, 话] of [
  ["冷却期 / 名额满", { __并回: { ok: false, error: "冷却期内不能领回" } }, "冷却期内不能领回"],
  ["别人刚领走", { __并回: { ok: false, error: "这位客户刚被别人领走了，没领到" } }, "这位客户刚被别人领走了，没领到"],
] as const) {
  it(`领不了（${名}）：照服务端的话说，不建项目`, async () => {
    const { page, 框 } = await 开(设);
    try {
      await 填项目(page, 框);
      await 键(框, "领取并保存").click();
      await 框.getByText(话).first().waitFor();
      expect(await 跳(page)).toEqual([]);
      expect(await 框.getByLabel("项目名称").inputValue()).toBe("示例项目");
    } finally { await page.close(); }
  });
}

it("连点两次：只存一次", async () => {
  const { page, 框 } = await 开();
  try {
    await 填项目(page, 框);
    await 键(框, "领取并保存").dblclick();
    await expect.poll(() => 跳(page)).toContain("/customers/c7?project=np9");
    expect(await 调(page, "领取并保存")).toHaveLength(1);
  } finally { await page.close(); }
});

it("只领取时断网：领取没通 → 再点一次补上；服务端其实领成了 → 认出来", async () => {
  const 一 = await 开({ __领抛: "no" });
  try {
    const 领键 = 一.框.getByRole("button", { name: /^领\s?取$/ });
    await 领键.click();
    await 一.框.locator(".nv .cu-said-err").waitFor();
    await 领键.click();
    await expect.poll(async () => JSON.stringify(await 跳(一.page))).toContain("/customers/c7");
  } finally { await 一.page.close(); }
  const 二 = await 开({ __领抛: "done" });
  try {
    await 二.框.getByRole("button", { name: /^领\s?取$/ }).click();
    await expect.poll(async () => JSON.stringify(await 跳(二.page))).toContain("/customers/c7");
    expect(await 调(二.page, "领取")).toHaveLength(1);
  } finally { await 二.page.close(); }
});

const 库 = (page: Page) => page.evaluate(() => (window as unknown as { __库?: { name: string }[] }).__库 ?? []);
const 重开 = async (page: Page, 框: 框) => {
  await page.evaluate(() => (window as unknown as { __开: (v: boolean) => void }).__开(false));
  await 框.waitFor({ state: "hidden" });
  await page.evaluate(() => (window as unknown as { __开: (v: boolean) => void }).__开(true));
};

it("建成了、回包丢了：关掉再开、原样再点，按提交号认回，库里只有一个项目", async () => {
  const { page, 框 } = await 开({ __丢回包: true });
  try {
    await 填项目(page, 框);
    await 键(框, "领取并保存").click();
    await 框.getByRole("alert").filter({ hasText: "没建成" }).waitFor();
    await 重开(page, 框);
    await 框.getByRole("button", { name: "查重" }).click();
    await 键(框, "领取并保存").click();
    await expect.poll(() => 跳(page)).toContain("/customers/c7?project=np9");
    expect(await 库(page)).toHaveLength(1);
  } finally { await page.close(); }
});

it("回包丢了、改了内容再点：不报成功、草稿还在、给项目链接", async () => {
  const { page, 框 } = await 开({ __丢回包: true });
  try {
    await 填项目(page, 框);
    await 键(框, "领取并保存").click();
    await 框.getByRole("alert").filter({ hasText: "没建成" }).waitFor();
    await 框.getByLabel("沟通内容").fill("改过的新内容");
    await 键(框, "领取并保存").click();
    const 打开 = 框.getByRole("alert").filter({ hasText: "刚才那次" }).getByRole("link", { name: "打开它" });
    await 打开.waitFor();
    expect(await 打开.getAttribute("href")).toBe("/customers/c7?project=np9");
    expect(await 跳(page)).toEqual([]);
    expect(await page.evaluate(() => JSON.stringify({ ...localStorage }))).toContain("改过的新内容");
    // 这是另一条：换新提交号再存一次，不用清空重填
    await 键(框, "这是另一条，照新的存").click();
    await expect.poll(() => 跳(page)).toContain("/customers/c7?project=np10");
    const 发们 = (await 调(page, "领取并保存")).map((x) => x[1] as { 提交号: string; 跟进: { content: string } });
    expect(发们).toHaveLength(3);
    expect(发们[2].提交号).not.toBe(发们[1].提交号);
    expect(发们[2].跟进.content).toBe("改过的新内容");
    expect(await 库(page)).toHaveLength(2);
  } finally { await page.close(); }
});

it("只记到现有项目被「已建好」挡住：点「照新的存」换新提交号再记", async () => {
  const { page, 框 } = await 开({ __我的: true, __记挡: true });
  try {
    await 框.getByRole("button", { name: "只记到现有项目" }).click();
    await 框.getByLabel("沟通内容").fill("电话回访");
    await 框.getByLabel("下一步计划").fill("发报价单");
    // 时间由上面那条用例的同一套默认带出
    await 键(框, "只记这次沟通").click();
    await 键(框, "这是另一条，照新的存").click();
    await expect.poll(() => 跳(page)).toContain("/customers/c7?project=p7");
    const 号们 = (await 调(page, "记项目沟通一次")).map((x) => x[1]);
    expect(号们).toHaveLength(2);
    expect(号们[1]).not.toBe(号们[0]);
  } finally { await page.close(); }
});

it("查号没回来时写的项目名、选的业务线，查完不被盖掉", async () => {
  const { page, 框 } = await 开({ __查停: true, __我的: true });
  try {
    await 框.getByLabel("项目名称").fill("我写的项目");
    await 框.getByLabel("业务线", { exact: true }).click();
    await page.locator(".ant-select-dropdown:visible .ant-select-item-option").filter({ hasText: "外贸" }).first().click();
    await page.evaluate(() => (window as unknown as { __放查: () => void }).__放查());
    await 框.getByTestId("wizard-own-number").waitFor();
    await page.waitForTimeout(300);
    expect(await 框.getByLabel("项目名称").inputValue()).toBe("我写的项目");
    expect(await 框.locator('[data-ge="业务线"]').innerText()).toContain("外贸");
  } finally { await page.close(); }
});

it("换号码：上一位带出来的业务线退回；销售默认带本人那条线", async () => {
  for (const 线 of [null, "外贸"]) {
    const { page, 框 } = await 开({ __我的: true, __线: 线 });
    try {
      const 线格 = 框.locator('[data-ge="业务线"]');
      await expect.poll(() => 线格.innerText()).toMatch(/\n内贸$/);
      await 框.getByRole("button", { name: "换号码" }).click();
      await expect.poll(() => 线格.locator(".ant-select").innerText()).toContain(线 ?? "内贸 / 外贸 / 暂不分配");
    } finally { await page.close(); }
  }
});

it("服务端不收的联系人姓名：保存前点名，办完留在草稿里", async () => {
  const { page, 框 } = await 开();
  try {
    const 号 = 框.getByLabel("号码", { exact: true });
    await 号.fill("13800000003"); await 号.blur();
    await 框.getByText("首次录入，接着往下填").waitFor();
    await 框.getByLabel("联系人姓名").first().fill("示例联系人");
    await 号.fill("13800000002"); await 号.blur();
    await 框.getByTestId("wizard-unrecorded").filter({ hasText: "联系人姓名" }).waitFor();
    await 填项目(page, 框);
    await 键(框, "领取并保存").click();
    await expect.poll(() => 跳(page)).toContain("/customers/c7?project=np9");
    expect(await page.evaluate(() => JSON.stringify({ ...localStorage }))).toContain("示例联系人");
  } finally { await page.close(); }
});

it("没号码 + 自动分配：键写「存为草稿」，不写「保存并分出去」", async () => {
  const { page, 框 } = await 开({ __默认: 1 });
  try {
    await 框.getByLabel("号码", { exact: true }).fill("");
    const 名 = 框.getByRole("combobox", { name: /名称/ }).first();
    await 名.fill("示例新客"); await 名.blur();
    await 键(框, "存为草稿").waitFor();
    expect(await 框.getByRole("button", { name: "保存并分出去" }).count()).toBe(0);
  } finally { await page.close(); }
});

it("只记到现有项目：带上那个项目的阶段和下一步，实际能存", async () => {
  const { page, 框 } = await 开({ __我的: true });
  try {
    await 框.getByRole("button", { name: "只记到现有项目" }).click();
    await 框.getByLabel("沟通内容").fill("电话回访");
    await 键(框, "只记这次沟通").click();
    await 框.getByRole("alert").filter({ hasText: "请填写下一步计划和下一步时间" }).waitFor();
    await 框.getByLabel("下一步计划").fill("发报价单");
    await 框.getByRole("button", { name: /只记这次沟通$/ }).click();
    await expect.poll(() => 跳(page)).toContain("/customers/c7?project=p7");
    const [[, 号, pid, 交]] = await 调(page, "记项目沟通一次");
    expect([typeof 号, pid]).toEqual(["string", "p7"]);
    expect(交).toMatchObject({ 阶段: "线索", 下一步: "发报价单" });
  } finally { await page.close(); }
});

it("领取途中号码框、类型和查重置灰，改不了号码；没办成再放开", async () => {
  const { page, 框 } = await 开({ __领慢: 1500, __并回: { ok: false, error: "冷却期内不能领回" } });
  try {
    await 填项目(page, 框);
    const 号框 = 框.getByLabel("号码", { exact: true }), 查键 = 框.getByRole("button", { name: "查重" });
    await 键(框, "领取并保存").click();
    await expect.poll(() => 号框.isDisabled()).toBe(true);
    expect(await 框.getByLabel("号码类型").isDisabled()).toBe(true);
    expect(await 查键.isDisabled()).toBe(true);
    // 领完接着存用的是点下去那一刻的附件：途中加的会丢，一起锁住
    expect(await 框.getByTestId("wizard-attachments").locator("input[type=file]").isDisabled()).toBe(true);
    await 框.getByText("冷却期内不能领回").first().waitFor();
    await expect.poll(() => 号框.isDisabled()).toBe(false);
    expect(await 查键.isDisabled()).toBe(false);
  } finally { await page.close(); }
});

it("查重没回来就点保存：什么都不建；回来后键变「领取并保存」", async () => {
  const { page, 框 } = await 开({ __查停: true });
  try {
    await 填项目(page, 框);
    await 框.locator(".cr-foot .ant-btn-primary").click();
    expect(await 调(page, "领取")).toHaveLength(0);
    await page.evaluate(() => (window as unknown as { __放查: () => void }).__放查());
    await 键(框, "领取并保存").waitFor();
    for (const 名 of ["领取", "领取并保存", "给客户建项目", "建档向导", "建档只建客户"]) expect(await 调(page, 名)).toHaveLength(0);
  } finally { await page.close(); }
});

it("领取前关掉再进来：字还在，查重后照样一颗键办完", async () => {
  const { page, 框 } = await 开();
  try {
    await 填项目(page, 框);
    await page.evaluate(() => (window as unknown as { __开: (v: boolean) => void }).__开(false));
    await 框.waitFor({ state: "hidden" });
    await page.evaluate(() => (window as unknown as { __开: (v: boolean) => void }).__开(true));
    expect(await 框.getByLabel("项目名称").inputValue()).toBe("示例项目");
    await 框.getByRole("button", { name: "查重" }).click();
    await 键(框, "领取并保存").click();
    await expect.poll(() => 跳(page)).toContain("/customers/c7?project=np9");
    expect(await 调(page, "领取并保存")).toHaveLength(1);
  } finally { await page.close(); }
});

it("下半张只摆只读的客户名称（照样子）", async () => {
  const { page, 框 } = await 开();
  try {
    const 名 = 框.getByLabel("客户名称");
    expect([await 名.inputValue(), await 名.getAttribute("readonly")]).toEqual(["示例贸易", ""]);
    const 区 = 框.locator("section[aria-label='客户']");
    expect(await 区.locator(".cr-field:visible > .cr-label").allInnerTexts()).toEqual(["* 联系方式", "* 客户名称"]);
  } finally { await page.close(); }
});

it("390：节头一行；没存成，主键不顶到弹窗右边", async () => {
  const { page, 框 } = await 开({ __并回: { ok: false, error: "冷却期内" } });
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    const 节头 = 框.locator("section[aria-label='项目'] > .cr-sec-head");
    const 一行 = () => 节头.evaluate((el) => [...el.querySelectorAll<HTMLElement>(":scope > b, :scope > .cr-hint")].every((x) => x.getBoundingClientRect().height < 28));
    expect(await 一行()).toBe(true);
    await 填项目(page, 框);
    await 键(框, "领取并保存").click();
    await 框.getByText("冷却期内").first().waitFor();
    expect(await 一行()).toBe(true);
    const 键右 = await 框.locator(".cr-foot button.ant-btn-primary").evaluate((b) => b.getBoundingClientRect().right);
    const 脚右 = await 框.locator(".cr-foot").evaluate((f) => f.getBoundingClientRect().right - parseFloat(getComputedStyle(f).paddingRight));
    expect(键右).toBeLessThanOrEqual(脚右 + 0.5);
  } finally { await page.close(); }
});

it("只记到现有项目，版还没取回来就点保存：等它回来再带上；撞上同事改过的那句显示出来（T-1472）", async () => {
  const { page, 框 } = await 开({ __我的: true });
  try {
    await page.evaluate(() => {
      const w = window as unknown as Record<string, unknown>;
      w.__版挡 = new Promise<void>((r) => { w.__放版 = r; });
      w.__版 = "版甲";
      w.__记回 = { 撞上话: "项目下一步刚被 同事 改过" };
    });
    await 框.getByRole("button", { name: "只记到现有项目" }).click();
    await 框.getByLabel("沟通内容").fill("电话回访");
    await 框.getByLabel("下一步计划").fill("发报价单");
    await 键(框, "只记这次沟通").click();
    expect(await 调(page, "记项目沟通一次")).toHaveLength(0);
    await page.evaluate(() => (window as unknown as { __放版: () => void }).__放版());
    await page.getByText("项目下一步刚被 同事 改过").first().waitFor();
    const [[, , , 交]] = await 调(page, "记项目沟通一次");
    expect(交).toMatchObject({ 下一步版: "版甲" });
  } finally { await page.close(); }
});
