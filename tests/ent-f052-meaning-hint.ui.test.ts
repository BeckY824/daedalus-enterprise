/**
 * F-052 记沟通的框里就地说「这样写会被判为无意义，不能保存」（客户详情 / 记跟进弹窗 FollowUpForm）：
 *   - 空内容不出；写「开店」出一行，说还差几个字；写够就消失；改成跟进任务 / 提醒不出
 *   - 开关「无意义沟通不能保存」关着（沟通判定须知 回 拦:false）：说「不算有效沟通」，不说不能保存
 *   - 服务端拦下（saveFollowUp 回 无意义）：原因浮在保存键上、框不关、内容留着
 *   - 放不下就换行、看全；手机 390 宽不出横向滚动，长句不撑宽网格外层
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import { readFileSync } from "node:fs";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "f052-meaning-hint", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/follow-method-actions$/, 补全动作桩("src/actions/follow-method-actions.ts", "export const 沟通方式选项=async()=>null;export const 发起主体选项=async()=>null;export const 我常用的沟通方式=async()=>null;export const 沟通判定须知=async()=>window.__判定??null;", "async()=>null"));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){}});");
  stub(/board-fill-action$|\/project-actions$|project-member-actions$|project-rule-actions$|project-verify-actions$|project-create-actions$|project-profile-actions$|project-edit-actions$|project-followup-actions$|projects\/actions$/, 补全动作桩("src/actions/project-actions.ts", "export const 项目沟通须知=async()=>({ok:true,能记:false});export const 读项目客户上一条=async(id,内容)=>{(window.__问||(window.__问=[])).push([id,内容]);return {ok:true,复制:!!window.__上一条项目&&内容.trim()===window.__上一条项目}};"));
  stub(/customer-detail-actions$|follow-pick-actions$|^\.\/actions$|actions\/task-actions$/, "export const 读同客户上一条=async()=>({ok:true,上一条:window.__上一条??null});export const saveFollowUp=async x=>{window.__存=x;return window.__回??{ok:true,id:'f1'}},completePlan=async()=>({ok:true});export const saveTask=async()=>({ok:true,id:'t1'}),savePlan=async()=>({ok:true,id:'n1'});");
  stub(/follow-draft-actions$/, "export const parseFollowUpDraft=async()=>({ok:false,error:'no'});");
  stub(/^\.\/CustomerPick$/, "export default function C(){return null}");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import FollowUpForm from '@/app/(app)/customers/[id]/FollowUpForm';
    const root=createRoot(document.getElementById('root'));
    window.__render=()=>root.render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={DEFAULT_BUSINESS}>
      <FollowUpForm open onClose={()=>{window.__关了=true}} onSaved={()=>{}} customerId="c1" aiEnabled={false} record={null}
        contacts={[]} opportunities={[]} projects={[{id:'p1',name:'一号项目'}]} 有WhatsApp={false}/>
    </BusinessProvider></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function open(opt: { 判定?: unknown; 回?: unknown; 宽?: number } = {}) {
  const page = await browser.newPage({ viewport: { width: opt.宽 ?? 1366, height: 900 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://f052.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://f052.test"); await page.addScriptTag({ content: bundle });
  await page.evaluate(({ 判定, 回 }) => { Reflect.set(window, "__判定", 判定); Reflect.set(window, "__回", 回); }, { 判定: opt.判定 ?? null, 回: opt.回 ?? null });
  // 全站样式里那两条的规矩（真样式文件整份装进来）：量换行、横向滚动
  for (const f of ["19-shell-1207.css", "13-ai-float-cd.css"]) await page.addStyleTag({ content: readFileSync(path.resolve("src/app/styles", f), "utf8") });
  await page.evaluate(() => (window as unknown as { __render: () => void }).__render());
  await page.getByRole("button", { name: /保\s*存/ }).waitFor();
  return { page, errors };
}
const 行 = (page: Page) => page.getByTestId("follow-meaning");
async function 选(page: Page, 名: string, 项: string) {
  await page.locator(".ant-form-item").filter({ has: page.locator(`label:text-is("${名}")`) }).locator(".ant-select").click();
  await page.locator(".ant-select-dropdown:visible").getByTitle(项, { exact: true }).click();
}

it("空内容不出；写「开店」说不能保存、还差 2 个字；写够了消失；任务 / 提醒不出", async () => {
  const { page, errors } = await open({ 判定: { 拦: true, 占位词: ["跟进"] } });
  try {
    expect(await 行(page).count()).toBe(0);
    await page.locator("#content").fill("开店");
    await expect.poll(() => 行(page).innerText()).toMatch(/^不能保存\s*还差 2 个字，暂不算$/u); // E-843：拦与状态条同因，只出状态条那一句
    await page.locator("#content").fill("开店的事，客户下月开业");
    await expect.poll(() => 行(page).count()).toBe(0);
    await page.locator("#content").fill("跟进跟进");
    await expect.poll(() => 行(page).innerText()).toBe("无效沟通\n只有「跟进」「已联系」这类占位词。这条不算有效沟通，也不会重置超时计时"); // 二期：不拦的换成醒目 Alert，带原话
    await page.locator("#content").fill("开店");
    await 选(page, "沟通方式", "跟进任务");
    await expect.poll(() => 行(page).count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("开关关着：只说不算有效沟通，不说不能保存", async () => {
  const { page } = await open({ 判定: { 拦: false, 占位词: [] } });
  try {
    await page.locator("#content").fill("开店");
    await expect.poll(() => 行(page).innerText()).toBe("无效沟通\n不足 4 个字，还差 2 个字。这条不算有效沟通，也不会重置超时计时");
  } finally { await page.close(); }
});

it("服务端拦下：原因浮在保存键上，框不关、内容留着、不打对勾", async () => {
  const 话 = "这样写会被判为无意义，不能保存：不足 4 个字，还差 2 个字。请写清沟通内容";
  const { page } = await open({ 判定: { 拦: true, 占位词: [] }, 回: { ok: false, error: 话, 无意义: true } });
  try {
    await page.locator("#content").fill("开店");
    await page.getByRole("button", { name: /保\s*存/ }).click();
    await page.waitForFunction(() => Reflect.get(window, "__存"));
    await expect.poll(() => page.getByText(话).count()).toBeGreaterThan(0);
    expect(await page.locator("#content").inputValue()).toBe("开店");
    expect(await page.evaluate(() => Reflect.get(window, "__关了"))).toBeFalsy();
    expect(await page.getByRole("button", { name: /已记下/ }).count()).toBe(0);
  } finally { await page.close(); }
});

// 11-26 小修：被拦出红字后改成能存的内容，底部旧原因不再挂着（原来要等 4 秒或再点保存才消）
it("服务端拦下后改内容：内容格下面的旧原因立刻收掉、键始终是「保存」；不改内容原因照旧挂着（1215A-25：原因落字段，键不改字）", async () => {
  const 话 = "这样写会被判为无意义，不能保存：不足 4 个字，还差 2 个字。请写清沟通内容";
  const { page, errors } = await open({ 判定: { 拦: true, 占位词: [] }, 回: { ok: false, error: 话, 无意义: true } });
  try {
    await page.locator("#content").fill("开店");
    await page.getByRole("button", { name: /保\s*存/ }).click();
    const 内容错 = page.locator(".ant-form-item").filter({ has: page.locator("#content") }).locator(".ant-form-item-explain-error");
    await expect.poll(() => 内容错.allInnerTexts()).toEqual([话]);
    expect(await page.locator(".save-why").count()).toBe(0);
    await page.waitForTimeout(800);
    // 没改内容：原因还在
    expect(await 内容错.count()).toBe(1);
    await page.locator("#content").fill("开店的事，客户下月开业");
    await expect.poll(() => 内容错.count(), { timeout: 1500 }).toBe(0);
    await expect.poll(() => page.locator(".save-btn").getAttribute("data-state"), { timeout: 1500 }).toBe("闲");
    expect(await page.locator(".save-btn").innerText()).toMatch(/保\s*存/);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("手机 390 宽：提示条换行看全，放进网格里也不撑宽、不出横向滚动", async () => {
  const { page } = await open({ 判定: { 拦: true, 占位词: [] }, 宽: 390 });
  try {
    await page.locator("#content").fill("Call");
    await expect.poll(() => 行(page).count()).toBe(1);
    const 量 = await 行(page).evaluate((el) => {
      // 和项目页「新增沟通」框一样：提示放在网格列里
      const 格 = document.createElement("div"); 格.style.cssText = "display:grid;width:300px";
      const 列 = document.createElement("div"); 列.append(el.closest(".sc-bar-multi")?.cloneNode(true) ?? el.cloneNode(true)); 格.append(列); document.body.append(格);
      const 字 = 格.querySelector(".sc-bar-text, .follow-meaning") as HTMLElement;
      const r = { 撑宽: 格.scrollWidth > 格.clientWidth, 截: 字.scrollWidth > 字.clientWidth, 换行: getComputedStyle(字).whiteSpace };
      格.remove(); return r;
    });
    expect(量).toEqual({ 撑宽: false, 截: false, 换行: "normal" });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  } finally { await page.close(); }
});

/*
  首页 AI 项目沟通卡（ProjectProposalFields）：卡自己取一次开关（useFollowJudge），关着时那一行跟着说「不算有效沟通」。
  单独打一包，只渲染这张卡的格子（审查建议 4）
*/
it("首页 AI 项目沟通卡：开关关着说不算有效沟通，开着说不能保存", async () => {
  const 卡包 = (await build({ stdin: { contents: `
    import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';
    import ProjectProposalFields from '@/components/ProjectProposalFields';
    function 卡(){const [d,setD]=useState({kind:'project_followup',targetId:'p1',targetName:'一号项目',type:'PHONE',content:'开店',下一步:'',下一步时间:'',要时间:false});
      return <ProjectProposalFields draft={d} setDraft={setD}/>;}
    window.__render=()=>createRoot(document.getElementById('root')).render(<ConfigProvider><App><卡/></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  for (const [判定, 话] of [[{ 拦: false, 占位词: [] }, "还差 2 个字，暂不算"], [{ 拦: true, 占位词: [] }, "还差 2 个字，暂不算"]] as const) {
    const page = await browser.newPage({ viewport: { width: 1366, height: 900 } }); page.setDefaultTimeout(5000);
    const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
    try {
      await page.route("http://f052.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
      await page.goto("http://f052.test"); await page.addScriptTag({ content: 卡包 });
      await page.evaluate((x) => { Reflect.set(window, "__判定", x); }, 判定);
      await page.evaluate(() => (window as unknown as { __render: () => void }).__render());
      await expect.poll(() => 行(page).innerText()).toMatch(new RegExp(`^${判定.拦 ? "不能保存" : "无效沟通"}\\s*${话}$`, "u"));
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
}, 60_000);

/** E-843：首页 AI 项目沟通卡只有项目 id，停顿后问服务端布尔，状态条真说「复制」那句；换一句不说 */
it("首页 AI 项目沟通卡：服务端说和同客户上一条一字不差，状态条说「和同客户上一条一字不差（复制），不算」；内容改了不说", async () => {
  const 句 = "电话确认了方案时间下周再约";
  const 卡包 = (await build({ stdin: { contents: `
    import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';
    import ProjectProposalFields from '@/components/ProjectProposalFields';
    function 卡(){const [d,setD]=useState({kind:'project_followup',targetId:'p1',targetName:'一号项目',type:'PHONE',content:'${句}',下一步:'',下一步时间:'',要时间:false});
      window.__改=(c)=>setD(x=>({...x,content:c}));
      return <ProjectProposalFields draft={d} setDraft={setD}/>;}
    window.__render=()=>createRoot(document.getElementById('root')).render(<ConfigProvider><App><卡/></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  const page = await browser.newPage({ viewport: { width: 1366, height: 900 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  try {
    await page.route("http://f052.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
    await page.goto("http://f052.test"); await page.addScriptTag({ content: 卡包 });
    await page.evaluate((x) => { Object.assign(window, x); }, { __判定: { 拦: true, 占位词: ["跟进"], 敷衍词: ["好的", "收到"], 门槛: { 字: 10, 词: 5 } }, __上一条项目: 句 });
    await page.evaluate(() => (window as unknown as { __render: () => void }).__render());
    await expect.poll(() => 行(page).innerText()).toContain("和同客户上一条一字不差（复制），不算");
    expect(await page.evaluate(() => (window as unknown as { __问: unknown[][] }).__问)).toEqual([["p1", 句]]);
    await page.evaluate((c) => (window as unknown as { __改: (c: string) => void }).__改(c), 句 + "，对方说周三");
    await expect.poll(() => 行(page).count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);
