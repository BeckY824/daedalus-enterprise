/**
 * T-0814（4f）：记完沟通直接填好的回执。数据全是编的。
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "d2-host", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){window.__刷=(window.__刷||0)+1},push(){}});export const usePathname=()=>window.__路径||'/p';export const useSearchParams=()=>new URLSearchParams(window.__查询||'');");
  stub(/^next\/link$/, "export default function L({children,prefetch,...p}){return <a {...p}>{children}</a>}");
  stub(/^next\/dynamic$/, "import React from 'react';export default (f)=>{const C=React.lazy(()=>f().then(m=>({default:m.default??m})));return (p)=><React.Suspense fallback={null}><C {...p}/></React.Suspense>;};");
  stub(/customer-detail-actions$|follow-pick-actions$/, 补全动作桩("src/actions/customer-detail-actions.ts", "export const 沟通可选项目=async()=>({ok:true,项目们:[],能建项目:true});"));
  stub(/follow-method-actions$/, 补全动作桩("src/actions/follow-method-actions.ts", "export const 沟通判定须知=async()=>null;", "async()=>null"));
  stub(/board-fill-action$|\/project-actions$|project-profile-actions$|project-followup-actions$/, "export const 忽略画像建议Action=async()=>({ok:true});export const 取恢复回执Action=async(id)=>{(window.__取们=window.__取们||[]).push(id);return window.__恢复||[]};export const 读项目客户上一条=async()=>({ok:true,复制:false});export const 补填项目底价=async()=>({ok:true});");
  stub(/(^|\/)candidates$/, "export const 取候选客户们=async()=>null;export const 取换人现值=async()=>null;");
  stub(/ai-apply$/, "export const applyProposal=async p=>window.__回;export const undoProposal=async(u,项们)=>{(window.__撤们=window.__撤们||[]).push(项们??null);return window.__撤回(项们)};export const 记AI有用=async()=>({ok:true});");
  stub(/card-scan\/originals$/, "export const 图的分类=()=>null,有名片原图=()=>false,取走名片原图=()=>null,记下刚建的=()=>{},忘掉刚建的=()=>{};");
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
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider,Select} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import Host from '@/components/ProfileSuggestHost';
    createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}><Host/><Select id='sel' style={{position:'fixed',left:10,top:10,width:120}} options={[{value:'a',label:'甲'}]}/></BusinessProvider></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 回执 = { 项目: "p1", 项目名: "编的项目名称很长很长很长很长很长很长很长", 画像项: [{ 键: "budgetLevel", 名: "预算能力", 旧文: "—", 新文: "预算充足" }], 可撤: true, 撤销: { kind: "project_profile", customerId: "c1", projectId: "p1", 号: "x" } };

async function 开(宽: number, 已填: object) {
  const page = await browser.newPage({ viewport: { width: 宽, height: 900 } }); page.setDefaultTimeout(5000);
  await page.route("http://d2.test/", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.route("**/api/profile-suggest", r => r.fulfill({ contentType: "application/json", body: JSON.stringify({ 卡: null, 已填 }) }));
  await page.goto("http://d2.test"); await page.addStyleTag({ content: 读全局样式() });
  await page.evaluate(() => { Reflect.set(window, "__撤回", () => ({ ok: true, 退了: ["budgetLevel"], 没退: [{ 键: "priceSense", 名: "价格感知" }], 全退: false })); });
  await page.addScriptTag({ content: bundle });
  await page.clock.install();
  await page.clock.runFor(500);
  await page.evaluate(() => { window.dispatchEvent(new CustomEvent("ent-profile-suggest", { detail: { projectId: "p1", followUpId: "f1" } })); });
  return page;
}
const 不横滚 = (page: import("playwright").Page) => page.evaluate(() => {
  const f = document.querySelector("[data-testid=profile-suggest-host]") as HTMLElement;
  const r = f.getBoundingClientRect();
  return document.documentElement.scrollWidth <= window.innerWidth && f.scrollWidth <= f.clientWidth && r.left >= 0 && r.right <= window.innerWidth;
});

it.each([1440, 390])("%i 宽：回执写项目、项名和新值，不自动收、不横滚，撤回后说清没退的项，× 关掉", async (宽) => {
  const page = await 开(宽, 回执);
  try {
    const 卡 = page.getByTestId("profile-filled-receipt");
    await 卡.waitFor();
    expect(await 卡.innerText()).toContain("已填进项目「编的项目名称");
    expect(await 卡.innerText()).toContain("预算能力：预算充足");
    await page.clock.runFor(60_000);
    expect(await 卡.count()).toBe(1);
    expect(await page.evaluate(() => Reflect.get(window, "__刷"))).toBe(1);
    expect(await 不横滚(page)).toBe(true);
    await page.getByRole("button", { name: "撤回这几项" }).click();
    await page.getByTestId("profile-filled-undone").waitFor();
    expect(await 卡.innerText()).toContain("价格感知：写入后又改过，没退");
    await page.locator(".profile-suggest-one-close").click();
    expect(await page.getByTestId("profile-suggest-host").count()).toBe(0);
  } finally { await page.close(); }
});

it("在项目页的补画像记录里退了：这张跟着写已撤回，别的记录的不动（T-1884）", async () => {
  const page = await 开(390, 回执);
  try {
    await page.getByTestId("profile-filled-receipt").waitFor();
    const 喊 = (号: string) => page.evaluate(([n, 号, projectId]) => { window.dispatchEvent(new CustomEvent(n, { detail: { 号, projectId, 全退: true, 退了: [], 没退: [] } })); }, ["ent-profile-undone", 号, 回执.撤销!.projectId] as const);
    await 喊("别的号");
    expect(await page.getByRole("button", { name: "撤回这几项" }).count()).toBe(1);
    await 喊(回执.撤销!.号);
    await page.getByTestId("profile-filled-undone").waitFor();
  } finally { await page.close(); }
});

it("在项目页只退了几项：退了的、没退的都写；分两次退的不互相盖（T-1884）", async () => {
  const 三项 = { ...回执, 画像项: [["a", "甲项"], ["b", "乙项"], ["c", "丙项"]].map(([键, 名]) => ({ 键, 名, 旧文: "—", 新文: "新" })) };
  const page = await 开(390, 三项);
  try {
    const 卡 = page.getByTestId("profile-filled-receipt");
    await 卡.waitFor();
    const 喊 = (退了: string[], 没退: { 键: string }[]) => page.evaluate(([n, 撤销, 退了, 没退]) => { window.dispatchEvent(new CustomEvent(n, { detail: { ...撤销, 全退: false, 退了, 没退 } })); }, ["ent-profile-undone", 回执.撤销!, 退了, 没退] as const);
    await 喊(["a"], [{ 键: "c" }]);
    await page.getByText("甲项：已退回").waitFor();
    expect(await 卡.innerText()).toContain("丙项：写入后又改过，没退");
    expect(await page.getByRole("button", { name: "撤回这几项" }).count()).toBe(1); // 乙项还没着落，照样能撤
    await 喊(["b"], []);
    await page.getByText("甲项、乙项：已退回").waitFor();
    await page.getByRole("button", { name: "撤回这几项" }).waitFor({ state: "detached" }); // 每项都有着落了，没东西可撤（T-1894）
    expect(await 卡.innerText()).toContain("丙项：写入后又改过，没退");
  } finally { await page.close(); }
});

it("撤回没成以后在项目页退了几项：上一次的提示话不再留着", async () => {
  const page = await 开(390, 回执);
  try {
    const 卡 = page.getByTestId("profile-filled-receipt");
    await 卡.waitFor();
    await page.evaluate(() => { Reflect.set(window, "__撤回", () => ({ ok: false, error: "这一次没撤成" })); });
    await page.getByRole("button", { name: "撤回这几项" }).click();
    await page.getByText("这一次没撤成").waitFor();
    await page.evaluate(([n, 撤销]) => { window.dispatchEvent(new CustomEvent(n, { detail: { ...撤销, 全退: false, 退了: ["budgetLevel"], 没退: [] } })); }, ["ent-profile-undone", 回执.撤销!] as const);
    await page.getByText("预算能力：已退回").waitFor();
    expect(await 卡.innerText()).not.toContain("这一次没撤成");
  } finally { await page.close(); }
});

it("推进了的：写明推到哪、去哪退，没有撤回钮", async () => {
  const page = await 开(390, { ...回执, 可撤: false, 撤销: undefined, 推进: "方案敲定" });
  try {
    const 卡 = page.getByTestId("profile-filled-receipt");
    await 卡.waitFor();
    expect(await 卡.innerText()).toContain("项目已推到 方案敲定，这一步不能在这里撤，要退回请到项目页节点卡的「更多」");
    expect(await page.getByRole("button", { name: "撤回这几项" }).count()).toBe(0);
    expect(await 不横滚(page)).toBe(true);
  } finally { await page.close(); }
});

it("节点刚变过：照实写没推进；× 掉记进「关掉」名单", async () => {
  const page = await 开(390, { ...回执, 号: "h9", 节点变了: true });
  try {
    const 卡 = page.getByTestId("profile-filled-receipt");
    await 卡.waitFor();
    expect(await 卡.innerText()).toContain("节点刚变过，这次只填字段、没有推进");
    await page.locator(".profile-suggest-one-close").click();
    expect(await page.evaluate(() => localStorage.getItem("ent-profile-receipt-dismissed"))).toContain("h9");
  } finally { await page.close(); }
});

it("什么都没填：不出回执", async () => {
  const page = await 开(390, { ...回执, 画像项: [] });
  try {
    await page.clock.runFor(2_000);
    expect(await page.getByTestId("profile-suggest-host").count()).toBe(0);
  } finally { await page.close(); }
});

it("回执还在路上时那条沟通已经撤了：到了也不再弹「已填进项目」；别的号照弹（T-1884）", async () => {
  const page = await 开(390, 回执);
  try {
    const 卡 = page.getByTestId("profile-filled-receipt");
    await 卡.waitFor();
    const 先喊后到 = (号: string) => page.evaluate(([撤销, 号]) => {
      window.dispatchEvent(new CustomEvent("ent-profile-undone", { detail: { ...撤销, 号, 全退: true, 退了: ["budgetLevel"], 没退: [] } }));
      window.dispatchEvent(new CustomEvent("ent-profile-suggest", { detail: { projectId: "p1", followUpId: "f2" } }));
    }, [回执.撤销!, 号] as const);
    const 回来 = () => page.waitForResponse("**/api/profile-suggest");
    await Promise.all([回来(), 先喊后到("别的号")]);
    await expect.poll(() => 卡.count()).toBe(2);
    await 卡.last().getByLabel("收起这条回执").click();
    await expect.poll(() => 卡.count()).toBe(1);
    await Promise.all([回来(), 先喊后到(回执.撤销!.号)]);
    await page.getByTestId("profile-filled-undone").waitFor();
    await page.clock.runFor(500);
    expect(await 卡.count()).toBe(1);
  } finally { await page.close(); }
});
