/**
 * 右侧 X³ 面板的新建线索卡（T-1380）：几格是面板打开后才取的。用真的 useDockNewLead + 三个 Provider + ProposalCard，取数用可控的桩。
 *   没取到：「确认」点不动、写「正在取」；取数失败：指去首页或「新建」
 *   取到了：分配方式、当前进程带默认值，人改过的字还在，补的默认值不算草稿
 *   没有可选分配方式的人：不出那格；记沟通卡不受影响
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";

let browser: Browser, bundle: string, 加: Record<string, unknown> = {};
const plugin: Plugin = { name: "dock-new-lead", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){}});");
  stub(/^next\/link$/, "export default function L({children,...p}){return <a {...p}>{children}</a>}");
  stub(/^next\/dynamic$/, "export default ()=>()=>null;");
  stub(/customers\/\[id\]\/actions$/, 补全动作桩("src/app/(app)/customers/[id]/actions.ts", "export const 沟通可选项目=async()=>(window.__可选??{ok:true,项目们:null,能建项目:true});"));
  stub(/projects\/actions$/, 补全动作桩("src/app/(app)/projects/actions.ts", "export const 读项目客户上一条=async()=>({ok:true,复制:false});"));
  // F-052：AI 项目沟通卡（ProjectProposalFields）自己取无意义沟通开关；回 null 按默认（开着）
  stub(/follow-method-actions$/, 补全动作桩("src/app/(app)/follow-method-actions.ts", "export const 沟通判定须知=async()=>null;", "async()=>null"));
  stub(/dashboard\/candidates$/, "export const 取候选客户们=async()=>null;export const 取换人现值=async()=>null;");
  stub(/dashboard\/apply$/, "export const applyProposal=async(p,o)=>{window.__交=p;window.__选项=o;if(window.__回)return window.__回;if(window.__撞同事)return{ok:false,error:'这个号码已有同事在跟',同事号:{类型:'手机号',值:'13812000000',负责人名:'乙'}};if(window.__撞挂靠)return{ok:false,error:'小甲 · 销售成员 · 在职已有该客户信息，请及时核对',挂靠:{撞号id:'h1',负责人:{姓名:'小甲'}}};if(window.__撞公海)return{ok:false,error:'这个号码的客户在公海',公海号:{类型:'手机号',值:'13812000000'}};return{ok:true,...(o&&o.首条附件?{首条附件票:{followUpId:'f1',票:'t1'}}:{})}};export const undoProposal=async()=>({ok:true});export const 记AI有用=async()=>({ok:true});");
  stub(/card-scan\/originals$/, "export const 图的分类=()=>null,有名片原图=()=>false,取走名片原图=()=>[],记下刚建的=()=>{},忘掉刚建的=()=>{};");
  stub(/attachment-upload$/, "export const 传附件=async(挂,f,类,票)=>{(window.__传??=[]).push({挂,名:f.name,票});return{ok:true}};");
  stub(/customers\/RescueKey$/, "export default function R(){return null}");
  stub(/projects\/new\/AttachEntry$/, "export default function A(p){return <button data-testid=\x27attach-stub\x27>{p.露出.负责人.姓名}</button>}");
  stub(/customers\/RestoreInvalidKey$/, "export default function R(p){return <button data-testid='restore-stub' onClick={()=>p.恢复了(window.__恢复回,window.__恢复提示,window.__已不在)}>恢复有效</button>}");
  stub(/customers\/RepeatInquiryKey$/, "export default function R(p){return <button data-testid='repeat-stub' onClick={()=>!window.__不建&&p.建了&&p.建了('已交给销售')}/>}");
  stub(/customers\/DedupeClaimKey$/, "export default function D(p){window.__领附件=p.带来的附件?p.带来的附件.map(f=>f.name):null;return <span data-testid='claim-stub'>{p.卡上指定了人?'，卡上指定的人不生效':''}</span>}");
  stub(/(^|\/)SalesClaimKey$/, "export default function S(){return null}");
  stub(/dashboard\/new-lead-data$/, "export const 取面板新线索数据=()=>new Promise((ok,no)=>{window.__到=ok;window.__错=no;});");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import ProposalCard,{新线索来源,新线索企业,新线索要下一步} from '@/components/ProposalCard';
    import {新线索取数} from '@/components/new-lead-context';
    import {useDockNewLead} from '@/components/use-dock-new-lead';
    const 线索={id:'p1',kind:'add_lead',customerId:'',customerName:'',reason:'x',name:'甲公司',contact:'周经理',phone:'13812000000',source:'朋友说的展会',status:'待跟进',remark:'',...(window.__加||{})};
    const 沟通={id:'p2',kind:'add_followup',customerId:'c1',customerName:'乙公司',reason:'x',content:'电话聊了报价',method:'电话沟通'};
    function 面板({卡}){const [开,设开]=React.useState(true);const [出卡,设出卡]=React.useState(true);window.__设开=设开;window.__出卡=()=>设出卡(true);window.__收卡=()=>设出卡(false);const {渠道名们,要下一步,新线索企业:企,新线索取数话=null}=useDockNewLead(true,开,'/customers');
      return <新线索来源.Provider value={渠道名们??null}><新线索要下一步.Provider value={!!要下一步}><新线索企业.Provider value={企??null}><新线索取数.Provider value={新线索取数话}>
        <div className="cli-col">{出卡&&<ProposalCard 记号={'t:'+卡.id} proposal={卡}/>}</div>
      </新线索取数.Provider></新线索企业.Provider></新线索要下一步.Provider></新线索来源.Provider>;}
    window.__render=(哪张)=>createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={DEFAULT_BUSINESS}><面板 卡={哪张==='沟通'?沟通:线索}/></BusinessProvider></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function open(哪张 = "线索") {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://dock.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://dock.test"); await 装(page, 哪张);
  return { page, errors };
}
async function 装(page: Page, 哪张: string) {
  await page.evaluate((a) => { Reflect.set(window, "__加", a); }, 加);
  await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
  await page.evaluate((a) => (window as unknown as { __render: (a: string) => void }).__render(a), 哪张);
  await page.locator(".prop-ok").waitFor();
}
const 格 = (page: Page, 名: string) => page.locator(".prop-f").filter({ has: page.locator(`.prop-f-l:text-is("${名}")`) });
const 到 = (page: Page, 分配方式们: { i: number; 名: string }[], 默认分配方式: number | null) => page.evaluate(([a, b]) => {
  (Reflect.get(window, "__到") as (v: unknown) => void)({ 渠道名们: ["展会"], 要下一步: false, 新线索企业: { 成员: [{ value: "u1", label: "乙" }, { value: "u2", label: "丙" }], 分配方式们: a, 默认分配方式: b, 是销售: false } });
}, [分配方式们, 默认分配方式] as const);
async function 选业务线(page: Page) {
  await 格(page, "业务线").locator(".ant-select").click();
  await page.locator(".ant-select-dropdown:visible .ant-select-item-option").filter({ hasText: "外贸" }).first().click();
}
const 两种 = [{ i: 0, 名: "指定分配" }, { i: 1, 名: "自动分配" }];

it("没取到不让确认；取到后补默认值、改过的字还在、不算草稿，确认交上去带分配方式和当前进程", async () => {
  const { page, errors } = await open();
  try {
    expect(await page.locator(".prop-ok").isDisabled()).toBe(true);
    const 前 = await page.locator(".prop").innerText();
    expect(前).toContain("正在取新建线索要填的几格");
    expect(前).not.toContain("还差");
    for (const 名 of ["分配方式", "当前进程", "业务线"]) expect(await 格(page, 名).count()).toBe(0);
    await 到(page, 两种, 1);
    await expect.poll(() => 格(page, "分配方式").innerText()).toContain("自动分配");
    expect(await 格(page, "当前进程").count()).toBe(1);
    expect(await 格(page, "业务线").count()).toBe(1);
    expect(await page.locator(".draft-tag").count()).toBe(0);
    expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.includes("AI卡:")))).toEqual([]);
    await 选业务线(page);
    await expect.poll(() => page.locator(".prop-ok").isDisabled()).toBe(false);
    await page.locator(".prop-ok").click();
    await page.waitForFunction(() => Reflect.get(window, "__交"));
    const 交 = await page.evaluate(() => Reflect.get(window, "__交") as Record<string, unknown>);
    expect(交).toMatchObject({ 分配方式: 1, name: "甲公司" });
    expect(交.节点).toBeTruthy();
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("没取到时整张不给改、带着草稿也不露清空；到了草稿带回，清空退到补过默认值的那份", async () => {
  加 = { 分给: "乙", country: "中国" };
  const { page, errors } = await open();
  try {
    expect(await page.locator('.prop input[value="甲公司"]').isDisabled()).toBe(true);
    expect(await page.locator(".prop-body").evaluate((e) => (e as HTMLElement).inert)).toBe(true);
    expect(await page.locator(".prop-no").isDisabled()).toBe(false); // 忽略照样能点
    await 到(page, 两种, 1);
    await expect.poll(() => page.locator('.prop input[value="甲公司"]').isDisabled()).toBe(false);
    expect(await 格(page, "业务线").innerText()).toContain("内贸");
    await page.locator('.prop input[value="甲公司"]').fill("甲公司华东");
    await 格(page, "项目负责人").locator(".ant-select").click();
    await page.locator(".ant-select-dropdown:visible .ant-select-item-option").filter({ hasText: "丙" }).first().click();
    await expect.poll(() => 格(page, "项目负责人").innerText()).toContain("丙");
    await page.reload(); await 装(page, "线索");
    expect(await page.getByRole("button", { name: "清空" }).count()).toBe(0);
    expect(await page.locator('.prop input[value="甲公司"]').count()).toBe(1);
    await 到(page, 两种, 1);
    await expect.poll(() => page.locator('.prop input[value="甲公司华东"]').count()).toBe(1);
    expect(await 格(page, "项目负责人").innerText()).toContain("丙");
    await page.getByRole("button", { name: "清空" }).click();
    await expect.poll(() => page.locator('.prop input[value="甲公司"]').count()).toBe(1);
    expect(await 格(page, "项目负责人").innerText()).toContain("乙");
    expect(await 格(page, "分配方式").innerText()).toContain("指定分配");
    expect(await 格(page, "渠道").innerText()).toContain("展会");
    expect(errors).toEqual([]);
  } finally { 加 = {}; await page.close(); }
});

it("取数失败：点不动，指去首页或「新建」", async () => {
  const { page, errors } = await open();
  try {
    await page.evaluate(() => (Reflect.get(window, "__错") as (e: Error) => void)(new Error("断了")));
    await expect.poll(() => page.locator(".prop").innerText()).toContain("请到首页或用「新建」弹窗建");
    expect(await page.locator(".prop-ok").isDisabled()).toBe(true);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("没有可选分配方式的人：不出分配方式、不因它拦；照首页的规矩选项目负责人后能确认", async () => {
  const { page, errors } = await open();
  try {
    await 到(page, [], null);
    await expect.poll(() => 格(page, "当前进程").count()).toBe(1);
    expect(await 格(page, "分配方式").count()).toBe(0);
    await 选业务线(page);
    expect(await page.locator(".prop-note").innerText()).not.toContain("分配方式");
    await 格(page, "项目负责人").locator(".ant-select").click();
    await page.locator(".ant-select-dropdown:visible .ant-select-item-option").filter({ hasText: "乙" }).first().click();
    await expect.poll(() => page.locator(".prop-ok").isDisabled()).toBe(false);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("记沟通卡在取数没回来时照样能确认", async () => {
  const { page, errors } = await open("沟通");
  try {
    await expect.poll(() => page.locator(".prop-ok").isDisabled()).toBe(false);
    expect(await page.locator(".prop").innerText()).not.toContain("正在取");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("原话说了分给乙、人改成丙：刷新后仍是指定分配给丙", async () => {
  加 = { 分给: "乙" };
  const { page } = await open();
  try {
    await 到(page, 两种, 1);
    await expect.poll(() => 格(page, "项目负责人").innerText()).toContain("乙");
    await 格(page, "项目负责人").locator(".ant-select").click();
    await page.locator(".ant-select-dropdown:visible .ant-select-item-option").filter({ hasText: "丙" }).first().click();
    await expect.poll(() => 格(page, "项目负责人").innerText()).toContain("丙");
    await 选业务线(page);
    await page.reload(); await 装(page, "线索"); await 到(page, 两种, 1);
    await expect.poll(() => page.locator(".prop-ok").isDisabled()).toBe(false);
    await page.locator(".prop-ok").click();
    await page.waitForFunction(() => Reflect.get(window, "__交"));
    expect(await page.evaluate(() => Reflect.get(window, "__交"))).toMatchObject({ 分配方式: 0, ownerId: "u2" });
  } finally { 加 = {}; await page.close(); }
});

it("原话说了分给乙、人改选自动分配：刷新后仍是自动分配，不把乙塞回来", async () => {
  加 = { 分给: "乙" };
  const { page } = await open();
  try {
    await 到(page, 两种, 1);
    await expect.poll(() => 格(page, "分配方式").innerText()).toContain("指定分配");
    await 格(page, "分配方式").locator(".ant-select").click();
    await page.locator(".ant-select-dropdown:visible .ant-select-item-option").filter({ hasText: "自动分配" }).first().click();
    await 选业务线(page);
    await page.reload(); await 装(page, "线索"); await 到(page, 两种, 1);
    await expect.poll(() => page.locator(".prop-ok").isDisabled()).toBe(false);
    await page.locator(".prop-ok").click();
    await page.waitForFunction(() => Reflect.get(window, "__交"));
    const 交 = await page.evaluate(() => Reflect.get(window, "__交") as Record<string, unknown>);
    expect(交.分配方式).toBe(1); // 带不带负责人不管：自动分配时服务端不认它
  } finally { 加 = {}; await page.close(); }
});

it("只改国家：刷新后业务线不跟着变", async () => {
  加 = { country: "中国" };
  const { page } = await open();
  try {
    await 到(page, 两种, 1);
    await expect.poll(() => 格(page, "业务线").innerText()).toContain("内贸");
    await 格(page, "国家").locator("input").fill("美国");
    await page.reload(); await 装(page, "线索"); await 到(page, 两种, 1);
    await expect.poll(() => 格(page, "业务线").count()).toBe(1);
    expect(await 格(page, "业务线").innerText()).toContain("内贸");
  } finally { 加 = {}; await page.close(); }
});

it.each(["没取到过", "取到过"])("面板收着时回答才到（%s）：展开后默认值、分给谁照样预选", async (况) => {
  加 = { 分给: "乙" };
  const { page, errors } = await open();
  try {
    if (况 === "取到过") await 到(page, 两种, 1);
    const 调 = (名: string, v?: boolean) => page.evaluate(([a, b]) => { (Reflect.get(window, a as string) as (x: unknown) => void)(b); }, [名, v] as const);
    await 调("__设开", false); await 调("__收卡"); await expect.poll(() => page.locator(".prop").count()).toBe(0);
    await 调("__出卡"); await page.locator(".prop-ok").waitFor();
    if (况 === "没取到过") expect(await page.locator(".prop").innerText()).toContain("正在取");
    await 调("__设开", true);
    await page.waitForTimeout(50); await 到(page, 两种, 1);
    await expect.poll(() => 格(page, "分配方式").innerText()).toContain("指定分配");
    expect(await 格(page, "项目负责人").innerText()).toContain("乙");
    expect(errors).toEqual([]);
  } finally { 加 = {}; await page.close(); }
});
