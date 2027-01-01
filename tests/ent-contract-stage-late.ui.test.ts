import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
/* 「填付款阶段」点下去时付款阶段卡还没挂上（T-1781，真浏览器，数据全是编的，时钟固定） */
let browser: Browser, bundle: string;
const plugin: Plugin = { name: "late", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  const rec = "const rec=(n)=>async(...a)=>{(window.__calls||=[]).push([n,...a]);return (window.__回&&window.__回[n])||{ok:true}};";
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/contract-actions$/, `${rec}export const 建合同Action=rec('建'),改合同Action=rec('改'),作废合同Action=rec('废');`);
  stub(/(^|\/)stage-actions$/, `${rec}export const 存付款阶段Action=rec('阶段'),改冲抵Action=rec('冲');`);
  stub(/surplus-actions$/, "export const 转抵多收=async()=>({ok:true});");
  stub(/RefundForm$/, "export default function R(){return null}");
  stub(/lib\/attachment-upload$/, `${rec}export const 预备附件=async(f)=>({名:f.name,体:f});export const 传附件=async(o,f)=>rec('传')(o,f.name);`);
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
  // 懒加载的卡什么时候挂上由用例定：window.__挂() 之后才出来
  stub(/finance\/lazyCard$/, "import {lazy,Suspense} from 'react';const 门=new Promise(r=>{window.__挂=r});export function 懒卡(取){const C=lazy(async()=>{const m=await 取();await 门;return m});return (p)=><Suspense fallback={null}><C {...p}/></Suspense>}");
  stub(/finance\/(ContractChangeCard|ContractExtraCard|InvoiceAskCard|RefundCard|ShipmentCard|PlatformCard)$/, "export default function X(){return null}");
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { loader: "tsx", resolveDir: process.cwd(), contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';
    import {ProjectContractsCard} from '@/app/(app)/projects/[id]/ProjectContractsCard';
    import FinanceBlock from '@/packs/finance/ui/projects/id/finance/FinanceBlock';
    const root=createRoot(document.getElementById('root'));
    window.__render=(卡,阶段)=>root.render(<ConfigProvider><App>{卡&&<ProjectContractsCard key={卡.projectId} 数据={卡}/>}<FinanceBlock key={'f'+(卡?卡.projectId:'p1')} projectId={卡?卡.projectId:'p1'} 数据={{卡:阶段?{付款阶段:阶段}:{},在财务名单:false}}/></App></ConfigProvider>);
  ` }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 卡 = (识别?: object) => ({ projectId: "p1", 合同们: [{ id: "c1", contractNo: "旧-1", kind: "主合同", amount: 500, currency: "CNY", status: "生效", createdAt: "1" }], 合计: [{ 币种: "CNY", 数: 500 }], 能写: true, 结算已确认: false, 项目格: { 数: null, 币: null }, ...(识别 ? { 识别 } : {}) });
const 阶段数据 = { 版: "v7", 段们: [], 能改: true, 能选多收: false, 能冲: false, 要原因: false, 币们: [{ 币种: "CNY" }], 回款: [], 追加款欠: [], 老单: false };
const 候 = (值: number) => ({ 值, 币: "CNY", 原文: `合同总价：${值} 元`, 页: 1 });
const 果 = (x: object = {}) => ({ ok: true, 页数: 1, 认了页数: 1,
  总金额: { 值: 1000, 把握: "要核对", 原文: "合同总价：1000 元", 页: 1, 候选: [候(1000)] },
  币种: { 值: "CNY", 把握: "高", 原文: "人民币", 页: 1 }, 合同号: { 值: "编号-甲", 把握: "高", 原文: "合同号：编号-甲", 页: 1 },
  阶段: [{ 名称: "定金", 比例: 30, 金额: null, 起算: "签约", 天数: 5, 日种: "自然日", 把握: "高", 原文: "签约后 5 天付 30%", 页: 1 }], ...x });
type W = { __挂: () => void; __render: (a: object | null, b: object | null) => void };
const 选 = (page: Page, name = "编造.pdf") => page.getByTestId("cocr-input").setInputFiles({ name, mimeType: "application/pdf", buffer: Buffer.from("%PDF-编造") });
const 存钮 = (page: Page) => page.getByTestId("contract-form").getByRole("button", { name: /保\s*存/ });
const 确认额 = (page: Page) => page.getByRole("button", { name: "确认合同金额", exact: true }).click();
const 填 = (page: Page) => page.getByRole("button", { name: "填进去" }).click();

const 打不开 = /这里打不开付款阶段/;
const 画 = (page: Page, a: object | null, b: object | null) => page.evaluate(([x, y]) => (window as unknown as W).__render(x as object, y as object), [a, b]);
const 挂上 = (page: Page) => page.evaluate(() => (window as unknown as W).__挂());
const 钮 = (page: Page) => page.getByRole("button", { name: /填付款阶段/ });
const 框 = (page: Page) => page.getByTestId("stage-form");

/** 走到「填付款阶段」这一问为止；付款阶段卡此时还没挂上 */
async function 开(阶段: object | null = 阶段数据) {
  const page = await browser.newPage(); page.setDefaultTimeout(5000);
  await page.clock.install({ time: new Date(1_700_020_000_000) });
  await page.route("http://late.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.route("**/api/contract/ocr**", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify(果()) }));
  await page.route("**/api/attachments**", (r) => r.fulfill({ contentType: "application/json", body: "[]" }));
  await page.goto("http://late.test/");
  await page.addScriptTag({ content: bundle });
  await 画(page, 卡({ 已有阶段: false }), 阶段);
  await 选(page); await 确认额(page); await 填(page); await 存钮(page).click();
  await 钮(page).waitFor();
  return page;
}

it("卡已挂上：点了马上打开并带初值", async () => {
  const page = await 开();
  await 挂上(page);
  await page.getByTestId("stage-card").waitFor();
  await 钮(page).click();
  expect(await page.getByLabel("第 1 段名称").inputValue()).toBe("定金");
  expect(await page.getByText(打不开).count()).toBe(0);
  await page.close();
}, 30_000);

it("卡晚 1 秒挂上：先转圈，挂上就打开并带初值，不出提示", async () => {
  const page = await 开();
  await 钮(page).click();
  await page.locator(".ant-btn-loading", { hasText: "填付款阶段" }).waitFor();
  await page.clock.fastForward(1000);
  await 挂上(page);
  await 框(page).waitFor();
  expect(await page.getByLabel("第 1 段名称").inputValue()).toBe("定金");
  await page.locator(".ant-btn-loading", { hasText: "填付款阶段" }).waitFor({ state: "detached" });
  await page.clock.fastForward(10_000);
  expect(await page.getByText(打不开).count()).toBe(0);
  await page.close();
}, 30_000);

it("一直没挂上：10 秒后才说打不开；之后挂上也不自己弹", async () => {
  const page = await 开();
  await 钮(page).click();
  await page.clock.fastForward(8000);
  expect(await page.getByText(打不开).count()).toBe(0);
  await page.clock.fastForward(2500);
  await page.getByText(打不开).waitFor();
  await 挂上(page);
  await page.getByTestId("stage-card").waitFor();
  expect(await 框(page).count()).toBe(0);
  await page.close();
}, 30_000);

it("存的是第一份合同：点的时候这张卡还没有，数据过 3 秒刷回来照样打开带初值", async () => {
  const page = await 开(null);
  await 钮(page).click();
  await page.locator(".ant-btn-loading", { hasText: "填付款阶段" }).waitFor();
  await page.clock.fastForward(3000);
  expect(await page.getByText(打不开).count()).toBe(0);
  await 画(page, 卡({ 已有阶段: false }), 阶段数据);
  await 挂上(page);
  await 框(page).waitFor();
  expect(await page.getByLabel("第 1 段名称").inputValue()).toBe("定金");
  expect(await page.getByText(打不开).count()).toBe(0);
  await page.close();
}, 30_000);

it("点完就离开这页：别的项目、回来的这一单都不弹", async () => {
  const page = await 开();
  await 钮(page).click();
  await 画(page, { ...卡({ 已有阶段: false }), projectId: "p2" }, 阶段数据);
  await 画(page, null, 阶段数据);
  await 挂上(page);
  await page.getByTestId("stage-card").waitFor();
  await page.clock.fastForward(10_000);
  expect(await 框(page).count()).toBe(0);
  expect(await page.getByText(打不开).count()).toBe(0);
  await page.close();
}, 30_000);

it("连点两下：只开一次", async () => {
  const page = await 开();
  await 钮(page).dblclick();
  await 挂上(page);
  await 框(page).waitFor();
  expect(await 框(page).count()).toBe(1);
  expect(await page.getByText("付款阶段正在编辑，先保存或取消").count()).toBe(0);
  await page.close();
}, 30_000);
