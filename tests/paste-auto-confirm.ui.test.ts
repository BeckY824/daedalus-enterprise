/**
 * 首页粘贴直写的自动确认（P2 直写 · 审后必改 A）：
 *   带 自动确认 只提交一次，且调用带 来源「粘贴直写」（只进审计）；
 *   撤销后重挂载、写入中切走再切回、失败后重挂载：都不再自动提交；
 *   能确认为假（要选项目）不提交，之后补齐字段也不自动提交；
 *   ProposalBatch 多卡：不带 自动确认卡id 不提交；带了（待办卡 + 跟进卡）只自动提交那张跟进卡 1 次、写入中切走再切回不重交，待办卡等人点；手动点确认不带来源。
 */
import { 选到 } from "./helpers/pick-option";
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "paste-auto-confirm", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){}});");
  stub(/^next\/link$/, "export default function L({children,prefetch,...p}){return <a {...p}>{children}</a>}");
  // 项目卡那几格（ProjectProposalFields）是 dynamic 进来的：照样渲染（同 ent-ai-card-oneline），AI 项目沟通卡的用例要它（11-26）
  stub(/^next\/dynamic$/, "import React from 'react';export default (f)=>{const C=React.lazy(()=>f().then(m=>({default:m.default??m})));return (p)=><React.Suspense fallback={null}><C {...p}/></React.Suspense>;};");
  stub(/customer-detail-actions$|follow-pick-actions$|customers\/\[id\]\/actions$/, 补全动作桩("src/actions/customer-detail-actions.ts", "export const 沟通可选项目=async()=>(window.__可选??{ok:true,项目们:[],能建项目:true});"));
  stub(/board-fill-action$|\/project-actions$|project-member-actions$|project-rule-actions$|project-verify-actions$|project-create-actions$|project-profile-actions$|project-edit-actions$|project-followup-actions$|projects\/actions$/, 补全动作桩("src/actions/project-actions.ts", "export const 读项目客户上一条=async()=>({ok:true,复制:false});"));
  // F-052：AI 项目沟通卡（ProjectProposalFields）自己取无意义沟通开关；回 null 按默认（开着）
  stub(/follow-method-actions$/, 补全动作桩("src/actions/follow-method-actions.ts", "export const 沟通判定须知=async()=>window.__可选?.判定??null;", "async()=>null"));
  stub(/(^|\/)candidates$/, "export const 取候选客户们=()=>window.__候选悬?new Promise(()=>{}):window.__候选败?Promise.reject(new Error('x')):Promise.resolve(null);export const 取换人现值=async()=>null;");
  stub(/ai-apply$|dashboard\/apply$/, "export const applyProposal=async(p,o)=>{window.__交次=(window.__交次||0)+1;(window.__交过=window.__交过||[]).push(p.kind);window.__选项=o;if(window.__慢){await new Promise(r=>setTimeout(r,window.__慢))}if(window.__败){return{ok:false,error:'没写进去'}};return{ok:true,message:'ok',撤销:{kind:'add_followup',customerId:'c1',id:'f1'}}};export const undoProposal=async()=>({ok:true,全退:true});export const 记AI有用=async()=>({ok:true});");
  stub(/card-scan\/originals$/, "export const 有名片原图=()=>false,取走名片原图=()=>null,记下刚建的=()=>{},忘掉刚建的=()=>{},图的分类=()=>undefined;");
  stub(/attachment-upload$/, "export const 传附件=async()=>({ok:true});");
  stub(/(^|\/)RescueKey$/, "export default function R(){return null}");
  stub(/project\/AttachEntry$/, "export default function A(p){return <button data-testid=\x27attach-stub\x27>{p.露出.负责人.姓名}</button>}");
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
    import ProposalCard from '@/components/ProposalCard';
    import ProposalBatch from '@/components/ProposalBatch';
    const root=createRoot(document.getElementById('root'));
    const 卡=(id)=>({id,kind:'add_followup',customerId:'c1',customerName:'某某贸易有限公司',reason:'x',...(window.__号?{卡号:window.__号}:{}),type:'PHONE',title:'',content:'电话聊了报价',occurredAt:new Date().toISOString()});
    const 包=(x)=><ConfigProvider locale={zhCN}><App><BusinessProvider value={DEFAULT_BUSINESS}><div className="cli-col">{x}</div></BusinessProvider></App></ConfigProvider>;
    window.__render=(自动=true)=>root.render(包(<ProposalCard proposal={{...卡('p1'),...(window.__记过?{记过:window.__记过}:{})}} 记号="home:t1:p1" 自动确认={自动}/>));
    window.__批=()=>root.render(包(<ProposalBatch proposals={[卡('p1'),卡('p2')]} 记号前缀="home:t2"/>));
    const 待办=(id)=>({id,kind:'add_plan',customerId:'c1',customerName:'某某贸易有限公司',reason:'x',subject:'回访',plannedAt:new Date(946861200000).toISOString(),method:'电话'});
    window.__批直写=()=>root.render(包(<ProposalBatch proposals={[待办('p0'),卡('p1')]} 记号前缀="home:t3" 自动确认卡id="p1"/>));
    window.__卸=()=>root.render(<div id="空"/>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

type W = { __render: (a?: boolean) => void; __批: () => void; __批直写: () => void; __卸: () => void };
async function open(可选: unknown, 额外: Record<string, unknown> = {}, 假钟 = false) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }); page.setDefaultTimeout(5000);
  if (假钟) await page.clock.install();
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://paste.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://paste.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
  await page.evaluate(([可选, 额外]) => { Reflect.set(window, "__可选", 可选); for (const [k, v] of Object.entries(额外 as object)) Reflect.set(window, k, v); }, [可选, 额外] as const);
  return { page, errors };
}
const 渲 = (page: import("playwright").Page, 自动 = true) => page.evaluate((a) => (window as unknown as W).__render(a), 自动);
const 次 = (page: import("playwright").Page) => page.evaluate(() => (Reflect.get(window, "__交次") as number | undefined) ?? 0);
const 一个项目 = { ok: true, 项目们: [{ id: "j1", name: "项目甲" }], 能建项目: true };
const 等一下 = (page: import("playwright").Page) => page.waitForTimeout(400);

it("自动确认只提交一次，带来源「粘贴直写」；撤销后重挂载不再提交", async () => {
  const { page, errors } = await open(一个项目);
  try {
    await 渲(page);
    await page.getByRole("button", { name: "撤销" }).waitFor();
    expect(await 次(page)).toBe(1);
    expect(await page.evaluate(() => Reflect.get(window, "__选项"))).toMatchObject({ 来源: "粘贴直写" });
    await page.getByRole("button", { name: "撤销" }).click();
    await page.locator(".prop-ok").waitFor();
    await page.evaluate(() => (window as unknown as W).__卸()); await 等一下(page);
    await 渲(page); await page.locator(".prop-ok").waitFor(); await 等一下(page);
    expect(await 次(page)).toBe(1);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("写入中切走再切回：不再自动提交第二次", async () => {
  const { page } = await open(一个项目, { __慢: 600 });
  try {
    await 渲(page);
    await page.waitForFunction(() => Reflect.get(window, "__交次") === 1);
    await page.evaluate(() => (window as unknown as W).__卸());
    await 渲(page); await page.waitForTimeout(1000);
    expect(await 次(page)).toBe(1);
  } finally { await page.close(); }
});

it("失败后重挂载：不再自动提交", async () => {
  const { page } = await open(一个项目, { __败: true });
  try {
    await 渲(page);
    await page.waitForFunction(() => Reflect.get(window, "__交次") === 1);
    await 等一下(page);
    await page.evaluate(() => (window as unknown as W).__卸()); await 渲(page); await 等一下(page);
    expect(await 次(page)).toBe(1);
  } finally { await page.close(); }
});

it("能确认为假（要选两个项目里的一个）：不提交；人选了项目、能确认之后也不替他点", async () => {
  const { page } = await open({ ok: true, 项目们: [{ id: "j1", name: "项目甲" }, { id: "j2", name: "项目乙" }], 能建项目: true });
  try {
    await 渲(page);
    await page.locator(".prop-ok").waitFor(); await 等一下(page);
    expect(await 次(page)).toBe(0);
    expect(await page.locator(".prop-ok").isDisabled()).toBe(true);
    await 选到(page, page.locator(".prop-proj-pick"), "项目乙");
    await page.waitForFunction(() => !(document.querySelector(".prop-ok") as HTMLButtonElement).disabled);
    await 等一下(page);
    expect(await 次(page)).toBe(0);
    await page.locator(".prop-ok").click();
    await page.waitForFunction(() => Reflect.get(window, "__交次") === 1);
    expect(await page.evaluate(() => Reflect.get(window, "__选项") ?? null)).toBeNull();
  } finally { await page.close(); }
});

it("没带自动确认：不提交；ProposalBatch 多卡：不提交", async () => {
  const { page } = await open(一个项目);
  try {
    await 渲(page, false);
    await page.locator(".prop-ok").waitFor(); await 等一下(page);
    expect(await 次(page)).toBe(0);
    await page.evaluate(() => (window as unknown as W).__批()); await 等一下(page);
    expect(await 次(page)).toBe(0);
  } finally { await page.close(); }
});

const 交过 = (page: import("playwright").Page) => page.evaluate(() => (Reflect.get(window, "__交过") as string[] | undefined) ?? []);

it("首页多卡（待办卡 + 跟进卡）：只自动提交跟进卡 1 次，待办卡等人点", async () => {
  const { page, errors } = await open(一个项目);
  try {
    await page.evaluate(() => (window as unknown as W).__批直写());
    await page.waitForFunction(() => Reflect.get(window, "__交次") === 1);
    await 等一下(page);
    expect(await 次(page)).toBe(1);
    expect(await 交过(page)).toEqual(["add_followup"]);
    expect(await page.evaluate(() => Reflect.get(window, "__选项"))).toMatchObject({ 来源: "粘贴直写" });
    // 待办卡还没写：页面上仍有可点的确认按钮
    expect(await page.locator(".prop-ok").count()).toBeGreaterThan(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("首页多卡：写入中切走再切回不重交", async () => {
  const { page } = await open(一个项目, { __慢: 600 });
  try {
    await page.evaluate(() => (window as unknown as W).__批直写());
    await page.waitForFunction(() => Reflect.get(window, "__交次") === 1);
    await page.evaluate(() => (window as unknown as W).__卸());
    await page.evaluate(() => (window as unknown as W).__批直写());
    await page.waitForTimeout(1200);
    expect(await 次(page)).toBe(1);
    expect(await 交过(page)).toEqual(["add_followup"]);
  } finally { await page.close(); }
});

it("候选 8 秒没回来：确认放开，但自动确认不替人写，留给人点", async () => {
  const { page } = await open(一个项目, { __候选悬: true }, true);
  try {
    await 渲(page);
    await page.locator(".prop-ok").waitFor();
    expect(await page.locator(".prop-ok").isDisabled()).toBe(true);
    await page.clock.fastForward(8500);
    await page.getByText("没查到有没有重名").waitFor();
    await page.waitForFunction(() => !(document.querySelector(".prop-ok") as HTMLButtonElement).disabled);
    await 等一下(page);
    expect(await 次(page)).toBe(0);
    await page.locator(".prop-ok").click();
    await page.waitForFunction(() => Reflect.get(window, "__交次") === 1);
    expect(await page.evaluate(() => Reflect.get(window, "__选项") ?? null)).toBeNull();
  } finally { await page.close(); }
});

it("候选取失败：同样不自动写，留给人点", async () => {
  const { page } = await open(一个项目, { __候选败: true });
  try {
    await 渲(page);
    await page.getByText("没查到有没有重名").waitFor();
    await 等一下(page);
    expect(await 次(page)).toBe(0);
    expect(await page.locator(".prop-ok").isDisabled()).toBe(false);
  } finally { await page.close(); }
});

it("卡上带服务端发的编号时，确认把它当「卡号」交回", async () => {
  const { page, errors } = await open(一个项目, { __号: "n-1" });
  try {
    await 渲(page);
    await page.getByRole("button", { name: "撤销" }).waitFor();
    expect(await page.evaluate(() => Reflect.get(window, "__选项"))).toMatchObject({ 卡号: "n-1" });
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 30_000);

it("带「已经记过」的卡：直写开着也不自动确认，留给人点（T-1431）", async () => {
  const { page, errors } = await open(一个项目, { __记过: "这段 10:00 已经记过，再点会再记一条" });
  try {
    await 渲(page);
    await page.getByTestId("chat-seen").waitFor(); await 等一下(page);
    expect(await 次(page)).toBe(0);
    await page.locator(".prop-ok").click();
    await page.getByRole("button", { name: "撤销" }).waitFor();
    expect(await 次(page)).toBe(1);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
