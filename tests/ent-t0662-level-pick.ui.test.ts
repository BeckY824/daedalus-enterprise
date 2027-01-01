/** T-0662 界面：项目画像卡里的放权档一行。数据全是编的；服务端动作打桩。 */
import { 读全局样式 } from "./css-read";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";

const mocks = vi.hoisted(() => ({ 模型: true, 视图中: false, 助手: true }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => mocks.模型 }));
vi.mock("@/lib/enterprise/view-as", () => ({ 视图中跳过: async () => mocks.视图中 }));
vi.mock("@/lib/capability", () => ({ 能力: () => mocks.助手 }));
vi.mock("@/lib/prisma", () => ({ prisma: { project: { findUnique: async () => ({ aiLevel: null }) } } }));
const { 读放权选项 } = await import("@/lib/project/ai-level-pick");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(1_700_020_000_000));
  vi.stubEnv("CRM_ENTERPRISE", "1");
  Object.assign(mocks, { 模型: true, 视图中: false, 助手: true });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });

describe("这一行出不出、能不能改", () => {
  it("没设过 = 常规自动；负责人能改；不是负责人 / 公海（传 false）、切换视图只能看", async () => {
    expect(await 读放权选项("p", true)).toMatchObject({ 档: "常规自动", 能改: true });
    expect(await 读放权选项("p", false)).toMatchObject({ 能改: false });
    mocks.视图中 = true;
    expect(await 读放权选项("p", true)).toMatchObject({ 能改: false });
  });
  it("没装麦麦、没配模型、不是企业版：整行没有", async () => {
    mocks.助手 = false;
    expect(await 读放权选项("p", true)).toBeUndefined();
    Object.assign(mocks, { 助手: true, 模型: false });
    expect(await 读放权选项("p", true)).toBeUndefined();
    mocks.模型 = true;
    vi.stubEnv("CRM_ENTERPRISE", "");
    expect(await 读放权选项("p", true)).toBeUndefined();
  });
});

describe("界面", () => {
  let browser: Browser, bundle: string;
  const plugin: Plugin = { name: "stubs", setup(b) {
    const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
    stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){}});");
    stub(/ai-level-actions$/, "export const 改放权档Action=(id,档)=>new Promise(r=>{window.__调=[id,档];window.__回=r});");
    b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "js" }));
  } };
  beforeAll(async () => {
    bundle = (await build({ stdin: { contents: `import React from 'react';import{createRoot}from'react-dom/client';import{flushSync}from'react-dom';import P from'@/app/(app)/projects/[id]/AiLevelPick';
      const root=createRoot(document.getElementById('root'));window.__画=(能改)=>flushSync(()=>root.render(<P key={String(能改)} projectId="p1" 放权={{档:'常规自动',档们:['每步都问','常规自动'],能改}}/>));`,
      loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin] })).outputFiles[0].text;
    browser = await chromium.launch();
  }, 120_000);
  afterAll(async () => { await browser?.close(); });
  const 开 = async (能改: boolean) => {
    const page = await browser.newPage({ viewport: { width: 390, height: 800 } });
    page.setDefaultTimeout(5000);
    await page.route("http://level.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
    await page.goto("http://level.test");
    await page.addStyleTag({ content: 读全局样式() });
    await page.addScriptTag({ content: bundle });
    await page.evaluate((v) => (window as unknown as { __画: (v: boolean) => void }).__画(v), 能改);
    return page;
  };
  const 回 = (page: Awaited<ReturnType<typeof 开>>, r: unknown) => page.evaluate((x) => (window as unknown as { __回: (x: unknown) => void }).__回(x), r);
  const 选 = async (page: Awaited<ReturnType<typeof 开>>, 档: string) => {
    await page.locator(".ant-select").click();
    await page.locator(".ant-select-item-option", { hasText: 档 }).click();
  };

  it("只能看：只有字、没有下拉；390 宽不横滚", async () => {
    const page = await 开(false);
    expect(await page.getByTestId("ai-level").innerText()).toContain("常规自动");
    expect(await page.locator(".ant-select").count()).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await page.close();
  });
  it("选了就存：没回来前不可点，存上写已存；没存上退回原值、写服务端原话", async () => {
    const page = await 开(true);
    await 选(page, "每步都问");
    expect(await page.evaluate(() => (window as unknown as { __调: string[] }).__调)).toEqual(["p1", "每步都问"]);
    expect(await page.locator(".ant-select-disabled").count()).toBe(1);
    await 回(page, { ok: true });
    await expect.poll(() => page.getByRole("status").innerText()).toBe("已存");
    expect(await page.locator(".ant-select-disabled").count()).toBe(0);
    await 选(page, "常规自动");
    await 回(page, { ok: false, error: "只有项目负责人能改" });
    await expect.poll(() => page.getByRole("alert").innerText()).toBe("只有项目负责人能改");
    expect(await page.locator(".ant-select").innerText()).toContain("每步都问");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await page.close();
  });
});
