/**
 * 首页建客户的草稿卡（T-1324）：点「确认」后、结果还没回来时卡片重挂（切去别页再回来、关面板再开），
 * 新挂上的那张要跟着走完：写入中 → 已写入，不再摆「确认」键；没写成则回到能确认。服务端调用换成桩。数据全是编造的。
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "card-remount", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){}});");
  stub(/^next\/link$/, "export default function L({children,prefetch,...p}){return <a {...p}>{children}</a>}");
  stub(/^next\/dynamic$/, "import React from 'react';export default (f)=>{const C=React.lazy(()=>f().then(m=>({default:m.default??m})));return (p)=><React.Suspense fallback={null}><C {...p}/></React.Suspense>;};");
  stub(/customer-detail-actions$|follow-pick-actions$|customers\/\[id\]\/actions$/, 补全动作桩("src/actions/customer-detail-actions.ts", "export const 沟通可选项目=(id)=>window.__项目(id);"));
  stub(/board-fill-action$|\/project-actions$|project-member-actions$|project-rule-actions$|project-verify-actions$|project-create-actions$|project-profile-actions$|project-edit-actions$|project-followup-actions$|projects\/actions$/, 补全动作桩("src/actions/project-actions.ts", "export const 读项目客户上一条=async()=>({ok:true,复制:false});"));
  stub(/follow-method-actions$/, 补全动作桩("src/actions/follow-method-actions.ts", "export const 沟通判定须知=async()=>null;", "async()=>null"));
  stub(/(^|\/)candidates$/, "export const 取候选客户们=(id)=>window.__取候选(id);export const 取换人现值=(原,新)=>window.__取现值(原,新);");
  stub(/ai-apply$|dashboard\/apply$/, "export const applyProposal=(p)=>new Promise((res)=>{(window.__交=window.__交||[]).push(p.name);window.__放=res});export const undoProposal=async()=>({ok:true,全退:true});export const 记AI有用=async()=>({ok:true});");
  stub(/card-scan\/originals$/, "export const 图的分类=()=>null,有名片原图=()=>false,取走名片原图=()=>null,记下刚建的=()=>{},忘掉刚建的=()=>{};");
  stub(/attachment-upload$/, "export const 传附件=async()=>({ok:true});");
  stub(/(^|\/)RescueKey$/, "export default function R(){return null}");
  stub(/project\/AttachEntry$/, "export default function A(){return null}");
  stub(/(^|\/)RestoreInvalidKey$/, "export default function R(){return null}");
  stub(/customer\/RepeatInquiryKey$/, "export default function R(){return null}");
  stub(/(^|\/)DedupeClaimKey$/, "export default function D(){return null}");
  stub(/(^|\/)SalesClaimKey$/, "export default function S(){return null}");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import ProposalCard,{新线索企业} from '@/components/ProposalCard';
    const root=createRoot(document.getElementById('root'));
    const 企={成员:[{value:'u1',label:'乙'}],分配方式们:[{i:3,名:'暂不分配'}],默认分配方式:null,是销售:false,市场判定:false};
    const 卡={id:'p1',kind:'add_lead',customerId:'',customerName:'',reason:'x',name:'星河贸易',contact:'周经理',phone:'13812000000',source:'展会',status:'待跟进',remark:'',country:'摩洛哥',city:'卡萨布兰卡',分配方式:3,业务线:'外贸',区域去处:['客户']};
    const 款={id:'p2',kind:'payment_add',targetId:'pj1',targetName:'编造项目',customerId:'c1',customerName:'编造客户',reason:'x',paidAt:'2019-03-05',currency:'USD',amount:1000};
    window.__render=(记号,挂)=>root.render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={DEFAULT_BUSINESS}><新线索企业.Provider value={企}><div className="cli-col">{挂?<ProposalCard proposal={记号.endsWith(':p2')?款:卡} 记号={记号}/>:<p>别处</p>}</div></新线索企业.Provider></BusinessProvider></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

type W = { __render: (记号: string, 挂: boolean) => void; __放: (r: object) => void; __交?: string[] };
const 挂 = (page: Page, 记号: string, 要: boolean) => page.evaluate(([k, v]) => (window as unknown as W).__render(k as string, v as boolean), [记号, 要] as const);
const 放 = (page: Page, r: object) => page.evaluate((r) => (window as unknown as W).__放(r), r);
async function 点确认后重挂(记号: string) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }); page.setDefaultTimeout(5000);
  const errs: string[] = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.route("http://remount.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://remount.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
  await 挂(page, 记号, true);
  await page.locator(".prop-ok").click();
  await page.waitForFunction(() => (window as unknown as W).__交?.length === 1);
  await 挂(page, 记号, false);
  await page.getByText("别处").waitFor();
  await 挂(page, 记号, true);
  await page.locator(".prop-ok").waitFor();
  return { page, errs };
}

it("写入中重挂：按钮是写入中、点不动；建成后换成已写入，不再有「确认」键，只提交过一次", async () => {
  const { page, errs } = await 点确认后重挂("home:t1:p1");
  try {
    expect(await page.locator(".prop-ok").innerText()).toContain("写入中");
    expect(await page.locator(".prop-ok").isDisabled()).toBe(true);
    await 放(page, { ok: true, message: "ok" });
    await page.getByText("已写入").waitFor();
    expect(await page.locator(".prop-ok").count()).toBe(0);
    expect(await page.evaluate(() => (window as unknown as W).__交)).toEqual(["星河贸易"]);
    expect(errs).toEqual([]);
  } finally { await page.close(); }
});

it("写入中重挂后没写成：回到能再点的「确认」", async () => {
  const { page, errs } = await 点确认后重挂("home:t2:p1");
  try {
    await 放(page, { ok: false, error: "没写进去" });
    await page.locator(".prop-ok:not([disabled])", { hasText: "确认" }).waitFor();
    expect(errs).toEqual([]);
  } finally { await page.close(); }
});

// 切走之后服务端才回「和已有的一笔一样」：卸掉的卡画不出框，按没记处理，切回来能再点、卡上说明原因
for (const 先回 of [true, false]) it("回款卡切走后回「同款」：回到能点的「确认」并说明没写入，再点照常弹框（回来前就回=" + 先回 + "）", async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }); page.setDefaultTimeout(5000);
  const errs: string[] = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.route("http://remount.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://remount.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
  const 记号 = "home:t" + (先回 ? 3 : 4) + ":p2";
  const 回 = () => 放(page, { ok: false, error: "已经记过", 同款: { ids: ["x"], 笔: ["编造一笔"] } });
  try {
    await 挂(page, 记号, true);
    await page.locator(".prop-ok:not([disabled])").click();
    await page.waitForFunction(() => (window as unknown as W).__交?.length === 1);
    await 挂(page, 记号, false);
    await page.getByText("别处").waitFor();
    if (先回) await 回();
    await 挂(page, 记号, true);
    await page.locator(".prop-ok").waitFor();
    if (!先回) await 回();
    await page.getByText("没写入：和已有的一笔一样，要记请再点确认").waitFor();
    expect(await page.locator(".prop-ok").innerText()).toBe("确认");
    expect(await page.locator(".prop-ok").isDisabled()).toBe(false);
    expect(await page.locator(".prop-no").last().isDisabled()).toBe(false);
    expect(await page.locator(".ant-modal").count()).toBe(0);
    await page.locator(".prop-ok").click();
    await page.waitForFunction(() => (window as unknown as W).__交?.length === 2);
    expect(await page.getByText("没写入：和已有的一笔一样").count()).toBe(0);
    await 回();
    await page.getByText("这笔回款好像记过了").waitFor();
    expect(errs).toEqual([]);
  } finally { await page.close(); }
});
