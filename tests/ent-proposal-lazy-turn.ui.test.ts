/**
 * 确认卡出卡时才载入：取失败过的那张不再自动写（停在「等你确认」），别的卡照常重新取；卡晚到时浮窗跟到底。
 * 真浏览器 + 真 TurnView / 真卡 / 真 next/dynamic，只把 import() 换成可控的载入
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import { readFileSync } from "node:fs";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 读全局样式 } from "./css-read";
import { 补全动作桩 } from "./helpers/action-stubs";

let browser: Browser, 包: string;
const plugin: Plugin = { name: "proposal-lazy-turn", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  b.onResolve({ filter: /^next\/dynamic$/ }, () => ({ path: path.resolve("node_modules/next/dist/shared/lib/app-dynamic.js") }));
  b.onLoad({ filter: /dashboard\/ProposalLazy\.tsx$/ }, (a) => ({ loader: "tsx", resolveDir: path.dirname(a.path),
    contents: readFileSync(a.path, "utf8").replace(/import\("(@\/components\/Proposal\w+)"\)(?=\.catch)/g, 'window.__载(()=>import("$1"))') }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){}}),usePathname=()=>'/',useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({children,prefetch,...p}){return <a {...p}>{children}</a>}");
  stub(/customer-detail-actions$|follow-pick-actions$|customers\/\[id\]\/actions$/, 补全动作桩("src/actions/customer-detail-actions.ts", "export const 沟通可选项目=async()=>({ok:true,项目们:[{id:'j1',name:'项目甲'}],能建项目:true});"));
  stub(/board-fill-action$|\/project-actions$|project-member-actions$|project-rule-actions$|project-verify-actions$|project-create-actions$|project-profile-actions$|project-edit-actions$|project-followup-actions$|projects\/actions$/, 补全动作桩("src/actions/project-actions.ts", ""));
  stub(/follow-method-actions$/, 补全动作桩("src/actions/follow-method-actions.ts", "", "async()=>null"));
  stub(/(^|\/)candidates$/, "export const 取候选客户们=()=>Promise.resolve(null);export const 取换人现值=async()=>null;");
  stub(/ai-apply$|dashboard\/apply$/, "export const applyProposal=async()=>{window.__交次=(window.__交次||0)+1;return{ok:true,message:'ok',撤销:{kind:'add_followup',customerId:'c1',id:'f1'}}};export const undoProposal=async()=>({ok:true,全退:true});export const 记AI有用=async()=>({ok:true});");
  stub(/attachment-upload$/, "export const 传附件=async()=>({ok:true});");
  stub(/(RescueKey|AttachEntry|RestoreInvalidKey|RepeatInquiryKey|DedupeClaimKey|SalesClaimKey)$/, "export default function X(){return null}");
  stub(/(^|\/)(StreamMarkdown|ResearchRun|ResearchPerson)$/, "export default function View({text}){return <p>{text}</p>};export function ResearchPick(){return null}");
  stub(/(^|\/)AiCost$/, "export default function Cost(){return null};export const useAiOutOfCredits=()=>false;");
  stub(/^@\/components\/draft-jobs$/, "export const useCopyDraft=()=>()=>{},草稿键=(k,i)=>k+i,起草=()=>{};");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  包 = (await build({ bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, banner: { js: "globalThis.process={env:{}};" }, plugins: [plugin], logLevel: "silent", stdin: { loader: "tsx", resolveDir: process.cwd(), contents: `
    window.__载=async(f)=>{if(window.__慢)await new Promise(r=>(window.__放们=window.__放们||[]).push(r));if(window.__断)throw new Error('chunk');return f()};
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import Turn from '@/app/(app)/dashboard/TurnView';import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';import {runJob} from '@/lib/ai-jobs';
    const root=createRoot(document.getElementById('root'));let 轮=[];
    const 卡=(id)=>({id,kind:'add_followup',customerId:'c1',customerName:'示例客户',reason:'x',type:'PHONE',title:'',content:'电话聊了报价',occurredAt:new Date(36e5).toISOString()});
    const 画=()=>root.render(<App><BusinessProvider value={DEFAULT_BUSINESS}><div className="dock-body" style={{height:420,width:420,overflowY:'auto',display:'block'}}><div style={{height:600}}/>{轮.map(t=><Turn key={t} turn={{id:t,question:'问',kind:'ask',at:36e5}} onRetry={()=>{}} onRemove={()=>{}} onAsk={()=>{}} scrollOnMount={false}/>)}</div></BusinessProvider></App>);
    window.__问=(t,张=1,直写=true)=>{轮=[...轮,t];runJob('home:'+t,()=>new Promise(r=>{window.__答完=()=>r({ok:true,value:{ms:10,text:'答',steps:[],answer:{text:'答',records:[],customers:[],proposals:Array.from({length:张},(_,i)=>卡('p'+(i+1))),...(直写?{直写:'p1'}:{})}}})}),{},'x');画()};
    window.__卸=()=>root.render(<i/>);window.__画=画;
  ` } })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

type W = { __断?: boolean; __慢?: boolean; __放们?: (() => void)[]; __交次?: number; __问: (t: string, 张?: number, 直写?: boolean) => void; __答完: () => void; __卸: () => void; __画: () => void };
async function 开() {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }); page.setDefaultTimeout(5000);
  const 错: string[] = []; page.on("pageerror", (e) => 错.push(e.message));
  await page.route("http://ent.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://ent.test/"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: 包 });
  return { page, 错 };
}
const 设 = (page: Page, o: Partial<W>) => page.evaluate((o) => { Object.assign(window, o); }, o);
async function 问(page: Page, t: string, 张 = 1, 直写 = true) {
  await page.evaluate(([t, n, z]) => (window as unknown as W).__问(t as string, n as number, z as boolean), [t, 张, 直写] as const);
  await page.evaluate(() => (window as unknown as W).__答完());
}
const 切走切回 = (page: Page) => page.evaluate(async () => { const w = window as unknown as W; w.__卸(); await new Promise((r) => setTimeout(r, 50)); w.__画(); });
const 放 = (page: Page) => page.evaluate(() => { const w = window as unknown as W; w.__慢 = false; w.__放们?.splice(0).forEach((r) => r()); });
const 交次 = (page: Page) => page.evaluate(() => (window as unknown as W).__交次 ?? 0);
/** 等「没有再写」：让自动确认有机会跑完 */
const 静 = (page: Page) => page.waitForTimeout(600);
const 没打开 = (page: Page) => page.getByRole("alert").getByText("确认卡没打开");
async function 第一张取失败(张 = 1) {
  const x = await 开();
  await 设(x.page, { __断: true });
  await 问(x.page, "a1", 张);
  await 没打开(x.page).waitFor();
  await 设(x.page, { __断: false });
  return x;
}

it("取失败、不点重试：网好后下一张卡自己出来并只写 1 次；切走切回，第一张不写", async () => {
  const { page, 错 } = await 第一张取失败();
  await 问(page, "a2");
  await expect.poll(() => 交次(page)).toBe(1);
  expect(await 没打开(page).count()).toBe(1);
  await 切走切回(page);
  await page.locator(".prop-ok").waitFor();
  await 静(page);
  expect(await 交次(page)).toBe(1);
  expect(错).toEqual([]);
});

it("取失败的那张点重试：打开后不写，人点确认才写 1 次", async () => {
  const { page } = await 第一张取失败();
  await page.getByRole("button", { name: "重试" }).click();
  await page.locator(".prop-ok").waitFor();
  await 静(page);
  expect(await 交次(page)).toBe(0);
  await page.locator(".prop-ok").click();
  await expect.poll(() => 交次(page)).toBe(1);
});

it("网慢、没失败：卡到了写 1 次；取到前切走再切回也是 1 次", async () => {
  for (const 走 of [false, true]) {
    const { page } = await 开();
    await 设(page, { __慢: true });
    await 问(page, "b1");
    await page.getByRole("status").getByText("正在打开确认卡").waitFor();
    if (走) await 切走切回(page);
    expect(await 交次(page)).toBe(0);
    await 放(page);
    await expect.poll(() => 交次(page)).toBe(1);
    await 切走切回(page);
    await 静(page);
    expect(await 交次(page)).toBe(1);
    await page.close();
  }
});

it("切走以后才取失败：切回重新取到，也不自动写", async () => {
  const { page } = await 开();
  await 设(page, { __慢: true, __断: true });
  await 问(page, "c1");
  await page.getByRole("status").getByText("正在打开确认卡").waitFor();
  await page.evaluate(() => (window as unknown as W).__卸());
  await 放(page);
  await 静(page);
  await 设(page, { __断: false });
  await page.evaluate(() => (window as unknown as W).__画());
  await page.locator(".prop-ok").waitFor();
  await 静(page);
  expect(await 交次(page)).toBe(0);
});

it("多张清单取失败再重试：不自动写", async () => {
  const { page } = await 第一张取失败(2);
  await page.getByRole("button", { name: "重试" }).click();
  await page.locator(".prop-ok").first().waitFor();
  await 静(page);
  expect(await 交次(page)).toBe(0);
});

it.each([["人在底部：卡到了跟到底", false], ["人往上翻了：不拽回来", true]])("浮窗第一次出卡，%s", async (_, 上翻) => {
  const { page } = await 开();
  await 设(page, { __慢: true });
  await 问(page, "d1", 1, false); // 不直写：写成后的回执另会引起滚动，这里只看卡到了跟不跟
  await page.getByRole("status").getByText("正在打开确认卡").waitFor();
  await 静(page);
  const 框 = page.locator(".dock-body");
  if (上翻) await 框.evaluate((d) => { d.scrollTop = 0; d.dispatchEvent(new Event("wheel")); });
  await 放(page);
  await page.locator(".prop-ok").waitFor({ state: "attached" });
  await page.waitForTimeout(1200);
  if (上翻) expect(await 框.evaluate((d) => d.scrollTop)).toBe(0);
  else expect(await 框.evaluate((d) => d.scrollHeight - d.scrollTop - d.clientHeight)).toBeLessThan(8);
});
