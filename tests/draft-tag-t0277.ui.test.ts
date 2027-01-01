/**
 * T-0277（UI-1209 U-45）新建待办弹窗草稿暂存 + 输入框右上「已暂存草稿」轻标（真浏览器）：
 *   打字 → 轻标出现；点 X → 问「留着草稿，先关掉」→ 重开：字还在、轻标还在；保存成功 → 草稿清、轻标没；
 *   另一位用户 / 另一位客户看不到（按用户 + 客户分键）；390 与 1280 宽轻标和弹层左右都在视口内
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 读全局样式 } from "./css-read";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "draft-tag", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({push(){},refresh(){}});export const usePathname=()=>'/';");
  stub(/^\.\/todo-project-actions$/, "export const 待办项目选项=async()=>({当前:null,可选:[]});");
  stub(/customer-detail-actions$|^\.\/actions$/, "export const saveTask=async(x)=>{(window.__存||=[]).push(x);return{ok:true}};");
  b.onLoad({ filter: /.*/, namespace: "stub" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import TaskForm from '@/app/(app)/customers/[id]/TaskForm';import {我Provider} from '@/lib/me-client';
    const root=createRoot(document.getElementById('root'));
    window.__画=(人,客户)=>root.render(<App><我Provider value={{id:人,name:'甲'}}><TaskForm key={人+客户} open onClose={()=>{window.__关=(window.__关||0)+1}} onSaved={()=>{window.__好=(window.__好||0)+1}} customerId={客户}/></我Provider></App>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

type 窗 = Window & { __画: (人: string, 客户: string) => void; __存?: unknown[]; __关?: number };
async function 开(width: number) {
  const page = await browser.newPage({ viewport: { width, height: 860 } });
  page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://tag.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://tag.test/x");
  return { page, errors };
}
async function 装(page: Page, 人 = "u1", 客户 = "c1", 刷新 = false) {
  if (刷新) await page.reload();
  await page.addStyleTag({ content: 读全局样式() });
  await page.addScriptTag({ content: bundle });
  await page.evaluate(([a, b]) => (window as unknown as 窗).__画(a, b), [人, 客户]);
  await page.getByRole("dialog").waitFor();
  await page.waitForTimeout(400);
}
const 标 = (page: Page) => page.getByText("已暂存草稿", { exact: true });

it("打字后轻标出现，留着草稿关掉、刷新重开：字和轻标都在；保存成功草稿清掉", async () => {
  const { page, errors } = await 开(1280);
  await 装(page);
  await expect(标(page).count()).resolves.toBe(0);
  await page.getByPlaceholder("如：跟进预算审批进度").fill("带着样品去拜访");
  await 标(page).waitFor();
  await page.getByRole("button", { name: /Close|关闭/ }).first().click();
  await page.getByRole("button", { name: "留着草稿，先关掉" }).click();
  await 装(page, "u1", "c1", true);
  expect(await page.getByPlaceholder("如：跟进预算审批进度").inputValue()).toBe("带着样品去拜访");
  await 标(page).waitFor();
  await page.getByRole("button", { name: /保\s*存/ }).click();
  await page.waitForFunction(() => ((window as unknown as 窗).__存?.length ?? 0) === 1);
  await page.waitForTimeout(1500);
  await 装(page, "u1", "c1", true);
  expect(await page.getByPlaceholder("如：跟进预算审批进度").inputValue()).toBe("");
  await expect(标(page).count()).resolves.toBe(0);
  expect(errors).toEqual([]);
  await page.close();
});

it("按用户 + 客户分键：换人、换客户看不到这份草稿", async () => {
  const { page } = await 开(1280);
  await 装(page, "u1", "c1");
  await page.getByPlaceholder("如：跟进预算审批进度").fill("只属于甲和客户一");
  await 标(page).waitFor();
  await page.waitForTimeout(100);
  await 装(page, "u2", "c1", true);
  expect(await page.getByPlaceholder("如：跟进预算审批进度").inputValue()).toBe("");
  await 装(page, "u1", "c2", true);
  expect(await page.getByPlaceholder("如：跟进预算审批进度").inputValue()).toBe("");
  await 装(page, "u1", "c1", true);
  expect(await page.getByPlaceholder("如：跟进预算审批进度").inputValue()).toBe("只属于甲和客户一");
  await page.close();
});

for (const 宽 of [390, 1280]) {
  it(`${宽} 宽：轻标和弹层左右都在视口内，不出横向滚动`, async () => {
    const { page } = await 开(宽);
    await 装(page);
    await page.getByPlaceholder("如：跟进预算审批进度").fill("一段比较长的待办内容用来撑一撑输入框看看轻标会不会跑出去");
    await 标(page).waitFor();
    const 框 = await 标(page).boundingBox();
    const 弹 = await page.getByRole("dialog").boundingBox();
    expect(框 && 框.x >= 0 && 框.x + 框.width <= 宽, `${宽}：轻标 ${JSON.stringify(框)}`).toBe(true);
    expect(弹 && 弹.x >= 0 && 弹.x + 弹.width <= 宽, `${宽}：弹层 ${JSON.stringify(弹)}`).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.close();
  });
}
