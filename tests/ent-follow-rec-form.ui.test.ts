import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";
/* T-0519 单 3：「新建沟通」AI 录入里现场录 / 传录音 / 贴纪要 */
let browser: Browser, bundle: string;
const plugin: Plugin = { name: "after-sale-next-visit", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  const 空跑 = "async()=>({ok:true})";
  stub(/coach-topic-actions$/, "const f=async()=>({ok:true});export const 发主题动作=f,回复主题动作=f,关闭主题动作=f,删主题动作=f;");
  stub(/follow-method-actions$/, 补全动作桩("src/app/(app)/follow-method-actions.ts", "export const 沟通方式选项=async()=>null;export const 发起主体选项=async()=>null;export const 我常用的沟通方式=async()=>null;", "async()=>null"));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/^\.\.\/actions$/, 补全动作桩("src/app/(app)/projects/actions.ts", `export const 记项目沟通Action=async(...a)=>{(window.__记沟通||=[]).push(a);return window.__记沟通回??{ok:true,followUpId:'fx'}};`));
  stub(/^\.\.\/commission-actions$/, `const f=${空跑};export const 存项目底价=f,存提成分配=f,更正实际提成=f;`);
  stub(/(^|\/)schedule-actions$/, 补全动作桩("src/app/(app)/leads/schedule-actions.ts", ""));
  stub(/^\.\.\/payment-actions$/, `const f=${空跑};export const 记回款=f,删回款=f; export const 手填回款汇率=f,重取回款汇率=f,录赢单日汇率=f,重取赢单日汇率=f;`);
  stub(/readonly-card-actions$/, 补全动作桩("src/app/(app)/projects/[id]/readonly-card-actions.ts", ""));
  stub(/contract-actions$/, 补全动作桩("src/app/(app)/projects/[id]/contract-actions.ts", ""));
  stub(/proof-actions$/, 补全动作桩("src/app/(app)/projects/[id]/proof-actions.ts", ""));
  stub(/giveup-actions$/, 补全动作桩("src/app/(app)/projects/[id]/giveup-actions.ts", ""));
  stub(/^\.\/blocker-actions$/, `const f=${空跑};export const 发布卡点Action=f,认领卡点Action=f,完成卡点Action=f,删卡点Action=f,存卡点默认Action=f,存卡点角色开关Action=f,新增原因Action=f,改原因名Action=f,改原因状态Action=f,删原因Action=f,合并原因Action=f;`);
  stub(/customers\/\[id\]\/ai$/, `export const parseFollowUpDraft=async()=>({ok:false,error:"未启用"});`);
  stub(/^\.\.\/relate-actions$/, `const f=${空跑};export const 加关联客户Action=f,改客户身份Action=f,解除关联客户Action=f,加关联联系人Action=f,改联系人角色立场Action=f,解除关联联系人Action=f,搜项目联系人=async()=>[];`);
  stub(/^\.\.\/\.\.\/favorites$/, `export const 切换项目收藏=async()=>({ok:true,收藏了:true});`);
  stub(/customers\/\[id\]\/pick$/, "export const 搜客户=async()=>[];");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import ProjectDetail from '@/app/(app)/projects/[id]/ProjectDetail';import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import {FollowRecBox} from '@/components/FollowRec/FollowRecBox';window.__box=(x)=>root.render(<App><FollowRecBox 项目名='甲' 选录音={()=>{}} 内容='' 填={()=>{}} {...x}/></App>);
    const root=createRoot(document.getElementById('root'));
    const 基={id:'p1',name:'交付项目甲',remark:null,amount:100000,currency:'CNY',customer:{id:'c1',name:'客户甲',school:''},contact:null,
      来源线索:null,原因选项:{回收:[],无效:[]},ownerId:'qa',ownerName:'组长甲',creatorName:'组长甲',createdAt:'2026-01-01T00:00:00.000Z',historyOwners:[],
      phase:'线索验证',node:'建联',result:null,exceptionReason:null,exceptionCategory:null,pooled:false,能放公海:false,能领取:false,领取不给:null,进公海:null,出口叫法:{},有效沟通差:[],
      nextStepAt:null,回收日:null,expectedDealAt:null,要下一步:false,必填:null,不给推:null,能改节点:false,能转让:false,
      balanceSettled:true,balanceSettledBy:null,balanceSettledAt:null,acceptancePassed:true,acceptancePassedBy:null,acceptancePassedAt:null,
      logs:[],followUps:[],members:[],删前清点:{留痕:0,组员:0,沟通:0},企业版:true,能记沟通:true,能记售后回访:false,组员记沟通:false,aiEnabled:true};
    window.__render=(x)=>root.render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}>
      <ProjectDetail p={{...基,...x}} 能改={false} 候选={[]} 在职={[]} 联系人们={[]} 角色们={[]} 类别们={[]} 卡点={null}/></BusinessProvider></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });


const 条 = (x: object) => ({ 用途: "沟通", id: "r1", status: "待确认", sourceKind: "网页录", 文件名: null, 总字节: null, 已收字节: 0, 已收片: [], 格式: null, 开始于: "", 更新于: "", 能听: true, 时长毫秒: 60000, 段数: 1, 打断们: [], 能补: false, 错: null, ...x });
const 开口 = (x: object = {}) => ({ 账号: "qa", 不能: null, 录音不能: null, 草稿们: [], ...x });
async function open(口: object | null, o: { box?: object; 查?: string; 话?: string | null; 宽?: number; 只手动?: boolean } = {}) {
  const page = await browser.newPage({ viewport: { width: o.宽 ?? 1280, height: 860 } }); page.setDefaultTimeout(5000);
  const 请求: { url: string; 体: string | null }[] = [];
  await page.route("http://proj.test/**", (r) => {
    const u = new URL(r.request().url());
    if (!u.pathname.startsWith("/api/")) return r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" });
    请求.push({ url: u.pathname, 体: r.request().postData() });
    if (r.request().method() === "POST") return r.fulfill({ json: { ok: true, 纪要: "谈了什么：报价\n下一步：周五发报价单", 原文名: "会议纪要原文.txt" } });
    return r.fulfill({ json: u.searchParams.has("frec") ? { 话: o.话 ?? null } : { 口 } });
  });
  await page.goto(`http://proj.test/projects/p1${o.查 ?? ""}`);
  if (!o.只手动) await page.evaluate(() => localStorage.setItem("daedalus.follow.mode", "AI"));
  await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
  await page.evaluate((b) => { const w = window as unknown as Record<string, (x: object) => void>; if (b) w.__box(b); else w.__render({}); }, o.box ?? null);
  return { page, 请求 };
}
const 钮 = (page: import("playwright").Page, 名: string) => page.getByTestId("follow-rec").getByRole("button", { name: 名, exact: true });
const 开弹窗 = async (page: import("playwright").Page) => { await page.getByRole("button", { name: "新建沟通" }).first().click(); await page.locator(".follow-modal .ant-modal").waitFor(); };

it("开关关着：弹窗里没有录音那一块", async () => {
  const { page, 请求 } = await open(null);
  try { await 开弹窗(page); await expect.poll(() => 请求.length).toBeGreaterThan(0); expect(await page.getByTestId("follow-rec").count()).toBe(0); expect(await page.getByLabel("沟通原话").count()).toBe(1); } finally { await page.close(); }
}, 30_000);
it("没选项目：三种都灰，写原因", async () => {
  const { page } = await open(开口({ 不能: "先选好项目" }), { box: { projectId: null } });
  try { for (const 名 of ["现场录", "传录音", "贴纪要"]) expect(await 钮(page, 名).isDisabled()).toBe(true); expect(await page.getByTestId("follow-rec-why").innerText()).toBe("先选好项目"); } finally { await page.close(); }
}, 30_000);
it("空间满了只灰录音两项", async () => {
  const { page } = await open(开口({ 录音不能: "空间满了" }), { box: { projectId: "p1" } });
  try { expect(await 钮(page, "现场录").isDisabled()).toBe(true); expect(await 钮(page, "传录音").isDisabled()).toBe(true); expect(await 钮(page, "贴纪要").isDisabled()).toBe(false); expect(await page.getByTestId("follow-rec-why").innerText()).toContain("空间满了"); } finally { await page.close(); }
}, 30_000);
it("转写失败：能重试，也能自己写", async () => {
  const { page, 请求 } = await open(开口({ 草稿们: [条({ status: "整理失败", 错: "没转成", 确认: { 主题: "", 要点: "", 转写: null } })] }), { box: { projectId: "p1" } });
  try { expect(await 钮(page, "看着文字自己写").count()).toBe(1); await 钮(page, "重试").click(); await expect.poll(() => 请求.some((x) => x.url === "/api/coach-rec/r1/retry")).toBe(true); } finally { await page.close(); }
}, 30_000);
it.each([390, 1280])("%ipx：贴纪要填进内容和下一步，原文进附件；连点保存只存一次", async (宽) => {
  const { page } = await open(开口(), { 宽 });
  try {
    await 开弹窗(page); await 钮(page, "贴纪要").click(); await page.getByLabel("会议纪要").fill("原文"); await 钮(page, "整理并填进下面").click();
    await expect.poll(() => page.getByLabel("沟通内容", { exact: true }).inputValue()).toContain("谈了什么：报价");
    expect(await page.getByLabel("下一步计划").inputValue()).toBe("周五发报价单"); expect(await page.locator(".follow-modal").innerText()).toContain("会议纪要原文.txt");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.locator(".follow-modal .ant-modal-footer .ant-btn-primary").evaluate((b: HTMLButtonElement) => { b.click(); b.click(); });
    await expect.poll(() => page.evaluate(() => (window as unknown as { __记沟通?: unknown[] }).__记沟通?.length)).toBe(1);
  } finally { await page.close(); }
}, 30_000);
it("通知点开：直接到填好的弹窗，保存带录音编号；打不开的说一句", async () => {
  const { page } = await open(开口({ 草稿们: [条({ 确认: { 主题: "", 要点: "谈了什么：交期", 转写: "你好" } })] }), { 查: "?frec=r1", 只手动: true });
  try {
    await expect.poll(() => page.getByLabel("沟通内容", { exact: true }).inputValue()).toBe("谈了什么：交期"); expect(page.url()).not.toContain("frec");
    await page.getByLabel("下一步计划").fill("回电"); await page.locator(".follow-modal .ant-modal-footer .ant-btn-primary").click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __记沟通?: { 录音id?: string }[][] }).__记沟通?.[0][1].录音id)).toBe("r1");
  } finally { await page.close(); }
  const 二 = await open(开口(), { 查: "?frec=r9", 话: "这条录音已经放弃了" });
  try { await 二.page.getByText("这条录音已经放弃了").waitFor(); expect(await 二.page.locator(".follow-modal").count()).toBe(0); } finally { await 二.page.close(); }
}, 40_000);
