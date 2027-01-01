/**
 * 首页 / 全局面板那一轮（TurnView）接上状态条以后（2026-11-15）：
 *   不再一行行铺 .cli-step；跑着是一个状态条，出错 / 打断的重试走原来的 onRetry；
 *   ≥2 张建议卡走合并清单，1 张照旧单张；还有没处理的卡，状态条是「等你确认」
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "turn-status-boundaries", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/projects\/new\/AttachEntry$/, "export default function A(){return null}");
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){}});");
  stub(/^next\/link$/, "export default function Link(p){return <a {...p}/>}");
  stub(/^next\/dynamic$/, "import React from 'react';export default (f)=>{const C=React.lazy(()=>f().then(m=>({default:m.default??m})));return (p)=><React.Suspense fallback={null}><C {...p}/></React.Suspense>;};");
  // 卡片本身另有用例（ai-status.ui.test.ts）：这里只看 TurnView 选的是哪一种，并替卡片报一声状态
  stub(/(^|\/)ProposalCard$/, "import {useEffect} from 'react';export default function C({proposal,报}){useEffect(()=>{报?.(proposal.id,{状态:window.__卡态||'idle',能确认:true,缺:'',能撤:false,不可撤销:false})},[]);return <div className='stub-card'/>}");
  stub(/(^|\/)ProposalBatch$/, "import {useEffect} from 'react';export default function B({proposals,报}){useEffect(()=>{proposals.forEach(p=>报?.(p.id,{状态:window.__卡态||'idle',能确认:true,缺:'',能撤:false,不可撤销:false}))},[]);return <div className='stub-batch'>{proposals.length}</div>}");
  stub(/(^|\/)(StreamMarkdown|ResearchRun|ResearchPerson)$/, "export default function View(){return null};export function ResearchPick(){return null}");
  stub(/(^|\/)AiCost$/, "export default function Cost(){return null};export const useAiOutOfCredits=()=>false;");
  stub(/^@\/lib\/ai-jobs$/, "export const clearJob=()=>{},useJob=key=>key.startsWith('home:')?window.__job:null;");
  stub(/^@\/components\/draft-jobs$/, "export const useCopyDraft=()=>()=>{},草稿键=(kind,id)=>kind+id,起草=()=>{};");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `import React from 'react';import{createRoot}from'react-dom/client';import{flushSync}from'react-dom';import{App}from'antd';import Turn from'@/app/(app)/dashboard/TurnView';import{BusinessProvider}from'@/lib/business-client';import{DEFAULT_BUSINESS}from'@/lib/business-config';
    const root=createRoot(document.getElementById('root'));
    window.__render=(job,卡态)=>{window.__job=job;window.__卡态=卡态;window.__重试=0;flushSync(()=>root.render(<App><BusinessProvider value={DEFAULT_BUSINESS}><Turn key={Math.random()} turn={{id:'qa',question:'QA问题',kind:'ask',at:Date.now()}} onRetry={()=>{window.__重试++}} onRemove={()=>{}} onAsk={()=>{}} scrollOnMount={false}/></BusinessProvider></App>))};
    window.__renderDock=(job)=>{window.__job=job;flushSync(()=>root.render(<App><BusinessProvider value={DEFAULT_BUSINESS}><div className='dock-body' style={{height:300,overflowY:'auto',display:'block'}}><div style={{height:600,flex:'none'}}/><Turn key='dock' turn={{id:'qa',question:'QA问题',kind:'ask',at:Date.now()}} onRetry={()=>{}} onRemove={()=>{}} onAsk={()=>{}} scrollOnMount={false}/><div style={{height:400,flex:'none'}}/></div></BusinessProvider></App>))};`,
    loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 起 = Date.now() - 5000;
const 步 = (i: number, label: string, status: string, detail?: string) => ({ type: "step", id: `tool-${i}`, label, status, detail, at: 起 + i * 1000 });
const 计划 = (id: string) => ({ id, kind: "add_plan", customerId: "c", customerName: "甲", reason: "", subject: "x", plannedAt: "2026-11-23", method: "电话" });
async function open() {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://turn.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://turn.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
  return { page, errors };
}
const 画 = (page: Page, job: unknown, 卡态?: string) => page.evaluate(([j, k]) => (window as unknown as { __render: (j: unknown, k?: string) => void }).__render(j, k), [job, 卡态] as const);

it("跑着：一个状态条，不铺 .cli-step；出错停在第几步、重试走 onRetry；打断写已停下", async () => {
  const { page, errors } = await open();
  await 画(page, { status: "loading", startedAt: 起, value: { steps: [步(0, "search_customers(张三)", "done", "1 位"), 步(1, "get_customer(c1)", "running")] } });
  expect(await page.locator(".cli-step").count()).toBe(0);
  expect(await page.locator(".ais-tt").innerText()).toBe("正在读客户的记录…");
  // 设计语言 HC-2a（C7-A）：不写「Esc 打断」（停止在输入框）
  expect(await page.locator(".ais-mt").innerText()).not.toContain("Esc 打断");

  await 画(page, { status: "error", error: "网络断了", startedAt: 起, value: { steps: [步(0, "search_customers(张三)", "done", "1 位"), 步(1, "get_customer(c1)", "running")] } });
  expect(await page.locator(".ais-tt").innerText()).toBe("停在第 2 步：网络断了");
  expect(await page.locator(".cli-err").count()).toBe(0);
  await page.getByRole("button", { name: "重试", exact: true }).click();
  expect(await page.evaluate(() => (window as unknown as { __重试: number }).__重试)).toBe(1);

  await 画(page, { status: "error", error: "已取消", startedAt: 起, value: { steps: [步(0, "search_customers(张三)", "done", "1 位"), 步(1, "get_customer(c1)", "running")] } });
  expect(await page.locator(".ais-tt").innerText()).toBe("已停下 · 第 2 步");
  await page.locator(".ais-hd-b").click();
  expect(await page.locator(".ais-line").nth(1).innerText()).toContain("被打断");
  expect(errors).toEqual([]);
  await page.close();
});

it("答完：≥2 张卡走合并清单、状态条「等你确认」；1 张照旧；都处理过就收成「用了 X 秒」", async () => {
  const { page } = await open();
  const 答 = (n: number) => ({ status: "done", startedAt: 起, value: { ms: 4000, steps: [步(0, "list_projects()", "done", "3 个")], answer: { text: "好", customers: [], proposals: Array.from({ length: n }, (_, i) => 计划(`p${i}`)), records: [] } } });
  await 画(page, 答(3));
  expect(await page.locator(".stub-batch").innerText()).toBe("3");
  expect(await page.locator(".stub-card").count()).toBe(0);
  await expect.poll(() => page.locator(".ais-tt").innerText()).toBe("等你确认 3 项");
  await 画(page, 答(1));
  expect(await page.locator(".stub-batch").count()).toBe(0);
  await expect.poll(() => page.locator(".stub-card").count()).toBe(1); // 卡出卡时才载入
  await expect.poll(() => page.locator(".ais-tt").innerText()).toBe("等你确认 1 项");
  await 画(page, 答(2), "done");
  await expect.poll(() => page.locator(".ais-tt").innerText()).toBe("用了 4 秒 · 1 步");
  // 停用的老商机卡点不了确认，不算「等你确认」；刷新后的历史轮次 proposals 是空的（thread-history.ts），也不算
  const 停用 = 答(0);
  停用.value.answer.proposals = [{ id: "o1", kind: "add_opportunity", customerId: "c", customerName: "甲", reason: "" } as never, 计划("p9")];
  await 画(page, 停用, "done");
  await expect.poll(() => page.locator(".ais-tt").innerText()).toBe("用了 4 秒 · 1 步");
  await 画(page, 停用);
  await expect.poll(() => page.locator(".ais-tt").innerText()).toBe("等你确认 1 项");
  await 画(page, 答(0));
  await expect.poll(() => page.locator(".ais-tt").innerText()).toBe("用了 4 秒 · 1 步");
  await page.close();
});

it("T-0774 翻回来的旧回答当时带过确认卡：下面一行灰字说已失效；没带过的不写", async () => {
  const { page, errors } = await open();
  const 答 = (附: object) => ({ status: "done", startedAt: 起, value: { ms: 4000, steps: [], answer: { text: "你点确认才会改", customers: [], proposals: [], records: [], ...附 } } });
  const 字 = page.getByText("这张确认卡已失效；没确认或已撤销的，要记请再说一遍", { exact: true });
  await 画(page, 答({ 卡已失效: true }));
  await 字.waitFor();
  expect(await page.locator(".stub-card, .stub-batch").count()).toBe(0);
  await 画(page, 答({}));
  expect(await 字.count()).toBe(0);
  expect(errors).toEqual([]);
  await page.close();
});

it("浮窗里还在查数据、正文一个字没出：换一步也跟着往下滚（#410：原来只认正文字数，离底部最远差 74px）", async () => {
  const { page, errors } = await open();
  const 跑 = (n: number) => ({ status: "loading", startedAt: 起, value: { steps: Array.from({ length: n }, (_, i) => 步(i, `get_customer(c${i})`, i < n - 1 ? "done" : "running")) } });
  const 渲 = (job: unknown) => page.evaluate((j) => (window as unknown as { __renderDock: (j: unknown) => void }).__renderDock(j), job);
  const 离底 = () => page.locator(".dock-body").evaluate((e) => e.scrollHeight - e.scrollTop - e.clientHeight);
  await 渲(跑(1));
  await expect.poll(离底, { timeout: 2000 }).toBeLessThan(2);
  for (const n of [2, 3]) {
    // 人没滚（跟随中），容器停在顶上；正文没字、只多了一步
    await page.locator(".dock-body").evaluate((e) => { e.scrollTop = 0; });
    await page.waitForTimeout(300);
    expect(await page.locator(".dock-body").evaluate((e) => e.scrollTop)).toBeLessThan(3); // 12-07 头像 / 气泡后内容高度有半像素取整，不算拽
    await 渲(跑(n));
    await expect.poll(离底, { timeout: 2000 }).toBeLessThan(2);
  }
  // 步骤没变（只是秒数在走）不来回拽
  await page.locator(".dock-body").evaluate((e) => { e.scrollTop = 0; });
  await 渲(跑(3));
  await page.waitForTimeout(300);
  expect(await page.locator(".dock-body").evaluate((e) => e.scrollTop)).toBeLessThan(3); // 12-07 头像 / 气泡后内容高度有半像素取整，不算拽
  expect(errors).toEqual([]);
  await page.close();
});

it("回答写到一半断网（T-0923）：不写「已停下」，那句在手机宽、浮窗里都露全，写出的字还在，能重试", async () => {
  const { page, errors } = await open();
  const 断 = { status: "error", error: "网络断了，已写出的保留，可以重试", startedAt: 起, value: { steps: [步(0, "answer", "running")].map((s) => ({ ...s, id: "answer" })), text: "写到一半的正文" } };
  const 看 = async () => {
    const 条 = page.locator(".ais-tt");
    await expect.poll(() => 条.innerText()).toBe("出错了：网络断了，已写出的保留，可以重试");
    expect(await 条.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
    expect(await page.locator(".cli-a").count()).toBe(1); // 正文那块还摆着（正文组件在这份夹具里是桩；字留没留由 ent-t0923-net-cut 钉）
    expect(await page.getByRole("button", { name: "重试", exact: true }).count()).toBe(1);
  };
  await 画(page, 断); await 看();
  await page.setViewportSize({ width: 375, height: 800 }); await 看();
  await page.evaluate((j) => (window as unknown as { __renderDock: (j: unknown) => void }).__renderDock(j), 断); await 看();
  expect(errors).toEqual([]);
  await page.close();
});
