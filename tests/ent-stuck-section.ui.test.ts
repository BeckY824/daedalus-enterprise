/** T-1151 乙：抽屉里的「找卡点」，一格情况一个用例 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, 包: string;
const 桩: Plugin = { name: "stuck-section", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/blocker-actions$/, "export const 卡点登记料Action=async()=>({ok:true,默认:{默认类型:'中度卡点',默认影响:'短期不影响'},原因们:['价格','排期']});export const 发布卡点Action=async()=>({ok:true}),认领卡点Action=发布卡点Action,完成卡点Action=发布卡点Action,删卡点Action=发布卡点Action;");
  stub(/^@\/lib\/agent\/ai-stream$/, "import {runJob} from '@/lib/ai-jobs';export const runStream=(key,body)=>runJob(key,()=>{(window.__调??=[]).push(body);return window.__挂着?new Promise(()=>{}):Promise.resolve(window.__答)});");
  stub(/^@\/components\/AiCost$/, "export default function C(){return null}export const useAiOutOfCredits=()=>!!window.__用完;export const useAiMeter=()=>({计次:false});");
  stub(/^@\/lib\/business-client$/, "export const useBusiness=()=>({customer:'客户',projectMode:true});export const useBusinessTimeZone=()=>null;");
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){},prefetch(){}});export const useSearchParams=()=>new URLSearchParams();export const usePathname=()=>'/';");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  包 = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import StuckSection from '@/app/(app)/customers/[id]/StuckSection';
    const 根=createRoot(document.getElementById('root'));
    window.__画=(在)=>根.render(<App>{在&&<StuckSection customerId="c1" 叫="某客户" fingerprint="f" 能记={!window.__只读}/>}</App>);
    window.__画(true);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [桩], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 一条 = (多: object = {}) => ({ 话: "价格谈不下来", 原话: "对方说太贵了", 日期: "03-04", 类型: "重度卡点", 影响: "", 原因: ["价格"], 资源: "要一份报价支持", 可记: [{ 项目id: "p1", 项目名: "项目甲", 沟通id: "f1", 沟通: { id: "f1", occurredAt: "2000-01-02T00:00:00.000Z", content: "聊了价格" }, 别处: false }], ...多 });
const 成 = (们: object[]) => ({ ok: true, value: { steps: [], answer: { stuck: 们 } } });

async function 开(设: Record<string, unknown>, 跑: (page: Page, 挂: () => Promise<void>) => Promise<void>) {
  const context = await browser.newContext();
  const page = await context.newPage(); page.setDefaultTimeout(5000);
  try {
    await page.route("http://stuck.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
    const 挂 = async () => {
      await page.goto("http://stuck.test/");
      await page.evaluate((v) => { Object.assign(window, v); }, 设);
      await page.addScriptTag({ content: 包 });
    };
    await 挂();
    await 跑(page, 挂);
  } finally { await context.close(); }
}
const 找 = (page: Page) => page.getByRole("button", { name: /找卡点/ }).click();
const 记钮 = (page: Page) => page.getByRole("button", { name: /记到/ });
const 调数 = (page: Page) => page.evaluate(() => (window as unknown as { __调?: unknown[] }).__调?.length ?? 0);

it("列出卡点、原话和日期；记到项目打开登记框并预填", () => 开({ __答: 成([一条()]) }, async (page) => {
  await 找(page);
  await page.getByText("价格谈不下来").waitFor();
  expect(await page.getByText("03-04「对方说太贵了」").count()).toBe(1);
  await 记钮(page).click();
  const 框 = page.getByRole("dialog");
  expect(await 框.getByRole("textbox", { name: "资源申请" }).inputValue()).toBe("要一份报价支持");
  const 文 = await 框.innerText();
  for (const t of ["重度卡点", "短期不影响", "价格"]) expect(文).toContain(t);
}), 30_000);

it("记过的那条换成「已记到」，别的照样能记；离开再回来还在，重找一遍又能记", () => 开({ __答: 成([一条(), 一条({ 话: "排期排不上" })]) }, async (page) => {
  await 找(page);
  await 记钮(page).first().click();
  await page.getByRole("dialog").getByRole("button", { name: /保\s*存/ }).click();
  await page.getByText("已记到「项目甲」").waitFor();
  expect(await 记钮(page).count()).toBe(1);
  const 画 = (在: boolean) => page.evaluate((v) => (window as unknown as { __画: (在: boolean) => void }).__画(v), 在);
  await 画(false);
  await expect.poll(() => page.getByRole("button", { name: /找卡点/ }).count()).toBe(0);
  await 画(true);
  await page.getByText("已记到「项目甲」").waitFor();
  expect(await 记钮(page).count()).toBe(1);
  await 找(page);
  await expect.poll(() => 记钮(page).count()).toBe(2);
}), 30_000);

it("没找到", () => 开({ __答: 成([]) }, async (page) => {
  await 找(page);
  await page.getByText("最近的沟通里没看到明显的卡点").waitFor();
}), 30_000);

for (const [不能记, 话] of [["没项目", "先建项目"], ["不归我", "项目不归你跟"], ["公海", "先领取再记卡点"], ["无可记", "没有你能记的项目"], ["没沟通", "项目里还没有沟通，先记一条"]]) {
  it(`不能记=${不能记}`, () => 开({ __答: 成([一条({ 可记: [], 不能记 })]) }, async (page) => {
    await 找(page);
    await page.getByText(话).waitFor();
    expect(await 记钮(page).count()).toBe(0);
  }), 30_000);
}

it("原话在别的沟通上：钮和登记框写项目名，说明来自别处", () => 开({ __答: 成([一条({ 可记: [{ 项目id: "p2", 项目名: "项目乙", 沟通id: "f2", 沟通: { id: "f2", occurredAt: "2000-01-02T00:00:00.000Z", content: "聊了交付周期" }, 别处: true }] })]) }, async (page) => {
  await 找(page);
  await page.getByRole("button", { name: "记到「项目乙」" }).click();
  const 文 = await page.getByRole("dialog").innerText();
  for (const t of ["项目乙", "聊了交付周期", "原话来自别的沟通"]) expect(文).toContain(t);
  expect(文).not.toContain("这条沟通\n");
}), 30_000);

it("多个可记的项目：先选记到哪个", () => 开({ __答: 成([一条({ 可记: [{ 项目id: "p1", 项目名: "项目甲", 沟通id: "f1", 沟通: { id: "f1", occurredAt: "2000-01-02T00:00:00.000Z", content: "聊了交付周期" } }, { 项目id: "p2", 项目名: "项目乙", 沟通id: "f2", 沟通: { id: "f2", occurredAt: "2000-01-02T00:00:00.000Z", content: "聊了交付周期" } }] })]) }, async (page) => {
  await 找(page);
  await 记钮(page).click();
  expect(await page.getByRole("dialog").count()).toBe(0);
  await page.getByRole("menuitem", { name: "项目乙" }).click();
  await page.getByRole("dialog").waitFor();
}), 30_000);

it("只读、切换别人视角：能看，不摆记到项目", () => 开({ __只读: true, __答: 成([一条()]) }, async (page) => {
  await 找(page);
  await page.getByText("价格谈不下来").waitFor();
  expect(await 记钮(page).count()).toBe(0);
}), 30_000);

it("失败、超时：有失败提示，能重试", () => 开({ __答: { ok: false, error: "这次等太久没有回应", code: "timeout" } }, async (page) => {
  await 找(page);
  await page.getByRole("button", { name: /重试/ }).click();
  await expect.poll(() => 调数(page)).toBe(2);
}), 30_000);

it("额度用完：钮置灰", () => 开({ __用完: true }, async (page) => {
  expect(await page.getByRole("button", { name: /找卡点/ }).isDisabled()).toBe(true);
}), 30_000);

it("点两次只跑一次", () => 开({ __挂着: true }, async (page) => {
  await page.getByRole("button", { name: /找卡点/ }).evaluate((el: HTMLElement) => { el.click(); el.click(); });
  expect(await 调数(page)).toBe(1);
}), 30_000);

it("同一条沟通的两个卡点：草稿不串", () => 开({ __答: 成([一条(), 一条({ 话: "排期排不上", 资源: "要排期支持" })]) }, async (page, 挂) => {
  const 资源 = () => page.getByRole("dialog").getByRole("textbox", { name: "资源申请" });
  const 开第 = async (i: number) => { await 找(page); await 记钮(page).nth(i).click(); await 资源().waitFor(); };
  await 开第(0);
  await 资源().fill("第一个卡点改过的话");
  await page.waitForTimeout(800);
  await 挂();
  await 开第(1);
  expect(await 资源().inputValue()).toBe("要排期支持");
  await 挂();
  await 开第(0);
  await expect.poll(() => 资源().inputValue()).toBe("第一个卡点改过的话");
}), 30_000);
