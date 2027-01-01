/**
 * 首页改期卡（T-1373）真渲染：说清改哪件、能说「不是改期」、被退回时换卡面。
 * 真浏览器 + 真卡片，服务端动作换成桩（服务端怎么记在 ent-plan-to-project-t0563 里验）
 */
import { 选到 } from "./helpers/pick-option";
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";

// 浏览器钟钉死；日子取钉住那一刻的「明年 3 月」
const 现在 = 1_949_767_200_000;
const 年 = new Date(现在).getUTCFullYear() + 1;
const 时 = (日: number) => new Date(Date.UTC(年, 2, 日, 2)).toISOString(); // 北京 10:00
const 天 = (日: number) => `${年}-03-${String(日).padStart(2, "0")}`;

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "plan-resched", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){}});");
  stub(/^next\/link$/, "export default function L({children,prefetch,...p}){return <a {...p}>{children}</a>}");
  stub(/^next\/dynamic$/, "export default function d(){return function N(){return null}}");
  stub(/customer-detail-actions$|follow-pick-actions$|customers\/\[id\]\/actions$/, 补全动作桩("src/actions/customer-detail-actions.ts", "export const 沟通可选项目=async()=>({ok:true,项目们:[]});"));
  stub(/board-fill-action$|\/project-actions$|project-member-actions$|project-rule-actions$|project-verify-actions$|project-create-actions$|project-profile-actions$|project-edit-actions$|project-followup-actions$|projects\/actions$/, 补全动作桩("src/actions/project-actions.ts", ""));
  stub(/follow-method-actions$/, 补全动作桩("src/actions/follow-method-actions.ts", "", "async()=>null"));
  stub(/(^|\/)plan-target-actions$/, "export const 计划可选项目=async()=>({ok:true,默认:'x1',项目们:[{id:'x1',name:'甲项目',原下一步文字:'寄样'},{id:'x2',name:'乙项目'}]});");
  stub(/(^|\/)candidates$/, "export const 取候选客户们=async(id)=>window.__取候选?.(id)??null;export const 取换人现值=async()=>null;");
  stub(/ai-apply$|dashboard\/apply$/, "export const applyProposal=async p=>{window.__交.push(p);return await window.__回()};export const undoProposal=async()=>({ok:true});export const 记AI有用=async()=>({ok:true});");
  stub(/card-scan\/originals$/, "export const 图的分类=()=>null,有名片原图=()=>false,取走名片原图=()=>null,记下刚建的=()=>{},忘掉刚建的=()=>{};");
  stub(/attachment-upload$/, "export const 传附件=async()=>({ok:true});");
  stub(/project\/AttachEntry$/, "export default function A(){return null}");
  stub(/(RescueKey|RestoreInvalidKey|RepeatInquiryKey|DedupeClaimKey|SalesClaimKey)$/, "export default function R(){return null}");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import ProposalCard from '@/components/ProposalCard';import ProposalBatch from '@/components/ProposalBatch';
    const root=createRoot(document.getElementById('root'));let n=0;
    window.__交=[];window.__回=async()=>({ok:true});
    window.__render=(卡)=>root.render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}>
      <div className="cli-col">{Array.isArray(卡)?<ProposalBatch key={++n} proposals={卡} 记号前缀="t"/>:<ProposalCard key={++n} proposal={卡}/>}</div>
    </BusinessProvider></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 卡 = { id: "p1", kind: "add_plan", customerId: "c1", customerName: "某某公司", reason: "人说的", targetId: "c1", targetName: "某某公司",
  subject: "寄样", plannedAt: 时(20), method: "电话", projectId: "x1", 改下一步: { 项目: "x1", 事: "寄样", 时: 时(10) } };
type 交卡 = { plannedAt: string; projectId?: string; 改下一步?: { 事: string; 时: string; 另记?: boolean } };
type 窗 = { __交: 交卡[]; __回: () => Promise<unknown>; __render: (a: unknown) => void; __放: (r: unknown) => void };

async function 开(提案: unknown = 卡) {
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 } }); page.setDefaultTimeout(5000);
  await page.clock.setFixedTime(现在);
  const 错: string[] = []; page.on("pageerror", (e) => 错.push(e.message));
  await page.route("http://resched.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://resched.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
  await page.evaluate((x) => (window as unknown as 窗).__render(x), 提案);
  await page.getByTestId("plan-resched").first().waitFor({ state: "attached" });
  return { page, 错 };
}
const 行 = (page: Page) => page.getByTestId("plan-resched-line").textContent();
const 交了 = (page: Page) => page.evaluate(() => (window as unknown as 窗).__交);
const 确认 = (page: Page) => page.locator(".prop-ok").click();

it("1：点「不是改期」再确认，交上去的卡标了另记，回执写两件各在哪、哪天", async () => {
  const { page, 错 } = await 开();
  expect(await 行(page)).toBe("把「寄样」从 03-10 改到 03-20");
  await page.getByRole("button", { name: "不是改期" }).click();
  expect(await 行(page)).toContain("另加一条");
  const 回执 = "项目下一步还是「寄样」03-10（没有覆盖），「寄样」03-20记进了客户跟进计划";
  await page.evaluate((提示) => { (window as unknown as 窗).__回 = async () => ({ ok: true, 提示 }); }, 回执);
  await 确认(page);
  await page.getByText(回执).waitFor();
  expect((await 交了(page))[0].改下一步?.另记).toBe(true);
  expect(错).toEqual([]);
});

it("2：点了又点回来；重新挂载后回到改期的写法", async () => {
  const { page } = await 开();
  await page.getByRole("button", { name: "不是改期" }).click();
  await page.getByRole("button", { name: "还是改期" }).click();
  expect(await 行(page)).toBe("把「寄样」从 03-10 改到 03-20");
  await page.getByRole("button", { name: "不是改期" }).click();
  await page.evaluate((x) => (window as unknown as 窗).__render(x), 卡);
  await page.getByRole("button", { name: "不是改期" }).waitFor();
  expect(await 行(page)).toBe("把「寄样」从 03-10 改到 03-20");
});

it("3：服务端回「改下一步」：不像出错，卡面换成现在那件；再点才写", async () => {
  const { page } = await 开();
  const 话 = "现在的下一步是「寄样」03-12，这张还没记；看过再确认一次就按新的记";
  await page.evaluate(([话, 时]) => { (window as unknown as 窗).__回 = async () => ({ ok: false, error: 话, 改下一步: { 项目: "x1", 事: "寄样", 时 } }); }, [话, 时(12)]);
  await 确认(page);
  await page.getByTestId("plan-resched-back").getByText(话).waitFor();
  expect(await page.locator(".prop-err").count()).toBe(0);
  expect(await 行(page)).toBe("把「寄样」从 03-12 改到 03-20");
  expect((await 交了(page)).length).toBe(1);
  await page.evaluate(() => { (window as unknown as 窗).__回 = async () => ({ ok: true, 提示: "写到了项目下一步" }); });
  await 确认(page);
  await page.getByText("写到了项目下一步").waitFor();
  const 交 = await 交了(page);
  expect(交.length).toBe(2);
  expect(交[1].改下一步?.时).toBe(时(12));
});

it("6：连点两下只交一次", async () => {
  const { page } = await 开();
  await page.evaluate(() => { const w = window as unknown as 窗; w.__回 = () => new Promise((r) => { w.__放 = r; }); });
  await page.locator(".prop-ok").dblclick();
  await page.evaluate(() => (window as unknown as 窗).__放({ ok: true, 提示: "写到了项目下一步" }));
  await page.getByText("写到了项目下一步").waitFor();
  expect((await 交了(page)).length).toBe(1);
});

it("7：断网：卡留着，写「没记下」和原因，选过的「不是改期」还在", async () => {
  const { page, 错 } = await 开();
  await page.getByRole("button", { name: "不是改期" }).click();
  await page.evaluate(() => { (window as unknown as 窗).__回 = async () => { throw new TypeError("Failed to fetch"); }; });
  await page.context().setOffline(true);
  await 确认(page);
  await page.locator(".prop-err").getByText(/没记下：.*网络/).waitFor();
  expect(await 行(page)).toContain("另加一条");
  expect(await page.locator(".prop-ok").isEnabled()).toBe(true);
  expect(错).toEqual([]);
});

it("8：卡上换日子，那句跟着变；换项目后不再说改期", async () => {
  const { page } = await 开();
  const 格 = page.locator(".prop-f").filter({ hasText: "时间" }).locator(".ant-picker input").first();
  await 格.click();
  await 格.fill("03-25 10:00");
  await 格.press("Enter");
  // 打月日、打全年份都收，框里显示一律带年份（T-1648）
  expect(await 格.inputValue()).toMatch(/^\d{4}-03-25 10:00$/);
  await page.getByTestId("plan-resched-line").getByText(/改到 (\d{4}-)?03-25/).waitFor();
  await 选到(page, page.locator(".prop-f").filter({ hasText: "写到项目" }).locator(".ant-select"), "乙项目");
  await page.getByTestId("plan-resched").waitFor({ state: "detached" });
  await 确认(page);
  expect((await 交了(page))[0].projectId).toBe("x2");
});

it("一次确认几张、两张都带改期标记：只有事由对得上的那张带着交（T-1418）", async () => {
  const { page } = await 开([{ ...卡, id: "p1", subject: "出报价" }, { ...卡, id: "p2" }]);
  await page.getByRole("button", { name: /确认选中 2 项/ }).click();
  await page.waitForFunction(() => (window as unknown as 窗).__交.length === 2);
  const 交 = (await 交了(page)) as unknown as { id: string; 改下一步?: unknown }[];
  expect(交.filter((x) => x.改下一步).map((x) => x.id)).toEqual(["p2"]);
  await page.close();
});

it("一次确认几张、一张被退回：清单头写记下几张、几张要再看，不写已跳过", async () => {
  const { page } = await 开([卡, { id: "p2", kind: "add_plan", customerId: "c2", customerName: "另一家公司", reason: "人说的", targetId: "c2", targetName: "另一家公司", subject: "回访", plannedAt: 天(22), method: "电话" }]);
  await page.evaluate((时) => { const w = window as unknown as 窗; w.__回 = async () => ((w.__交.at(-1) as { id?: string }).id === "p1" ? { ok: false, error: "现在的下一步是「寄样」，这张还没记", 改下一步: { 项目: "x1", 事: "寄样", 时 } } : { ok: true }); }, 时(12));
  await page.getByRole("button", { name: /确认选中 2 项/ }).click();
  await page.getByTestId("pbat-again").getByText("记下 1 张，1 张要再看").waitFor();
  expect(await page.getByText("已跳过").count()).toBe(0);
  await page.getByTestId("plan-resched-back").waitFor();
});

it("一次确认几张、计划卡被退回：同一客户其余计划卡这次不写、留在卡上，别的客户照写（T-1418）", async () => {
  const 别 = (id: string, customerId: string, 名: string) => ({ id, kind: "add_plan", customerId, customerName: 名, reason: "人说的", targetId: customerId, targetName: 名, subject: id, plannedAt: 天(22), method: "电话" });
  const { page } = await 开([卡, 别("出报价", "c1", "某某公司"), 别("回访", "c2", "另一家公司")]);
  await page.evaluate((时) => { const w = window as unknown as 窗; w.__回 = async () => ((w.__交.at(-1) as { id?: string }).id === "p1" ? { ok: false, error: "现在的下一步是「寄样」，这张还没记", 改下一步: { 项目: "x1", 事: "寄样", 时 } } : { ok: true }); }, 时(12));
  await page.getByRole("button", { name: /确认选中 3 项/ }).click();
  await page.getByTestId("pbat-again").getByText("记下 1 张，1 张要再看，同一客户另 1 张计划先没写").waitFor();
  expect(((await 交了(page)) as unknown as { id: string }[]).map((x) => x.id)).toEqual(["p1", "回访"]);
  await page.getByRole("button", { name: /确认选中 2 项/ }).waitFor();
});

it("一次确认几张、另一张卡换成了被退回那位：按现在选的客户停，这次也不写（T-1418）", async () => {
  const 回访 = { id: "回访", kind: "add_plan", customerId: "c2", customerName: "另一家公司", reason: "人说的", targetId: "c2", targetName: "另一家公司", subject: "回访", plannedAt: 天(22), method: "电话" };
  const { page } = await 开();
  await page.evaluate(([卡们, 时]) => {
    const w = window as unknown as 窗 & { __取候选: (id: string) => Promise<unknown> };
    const 重名 = { 本人: "另一家公司 · NO.2", 候选: [{ id: "c1", 文: "某某公司 · NO.1" }] };
    w.__取候选 = (id) => Promise.resolve(id === "c2" ? 重名 : null);
    w.__回 = async () => ((w.__交.at(-1) as { id?: string }).id === "p1" ? { ok: false, error: "现在的下一步是「寄样」，这张还没记", 改下一步: { 项目: "x1", 事: "寄样", 时 } } : { ok: true });
    w.__render(卡们);
  }, [[卡, 回访], 时(11)] as const);
  for (const b of await page.locator(".pbat-edit").all()) await b.click();
  await page.locator("[data-testid=prop-cand-pick]").first().click();
  await page.locator(".pbat-row .pbat-tag").filter({ hasText: "NO.1" }).waitFor();
  await page.getByRole("button", { name: /确认选中 2 项/ }).click();
  await page.getByTestId("pbat-again").getByText("记下 0 张，1 张要再看，同一客户另 1 张计划先没写").waitFor();
  expect(((await 交了(page)) as unknown as { id: string }[]).map((x) => x.id)).toEqual(["p1"]);
  await page.close();
});
