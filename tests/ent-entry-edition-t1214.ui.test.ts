/**
 * T-1214：首页（没配 AI 那一屏）和 ⌘K 的入口按版本出链接。
 * 团队版去 /projects；企业版项目模式去客户页「项目」视图；没开项目模式不摆「看项目」（团队版 /projects 那时是 404）。
 */
import { beforeAll, afterAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";

let browser: Browser; let bundle: string;
const plugin: Plugin = { name: "entry-edition", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/dynamic$/, "export default function d(){return ()=>null}");
  stub(/^next\/navigation$/, "export const useRouter=()=>({push(h){window.__去过=h},refresh(){},replace(){},prefetch(){}});export const usePathname=()=>'/dashboard';export const useSearchParams=()=>new URLSearchParams();");
  stub(/(HomeTodoGroup|HomeSummary|RecyclePauseLine|ReceiveStatusLine|AssignEtaLine)$/, "export default function X(){return null}");
  stub(/^@\/lib\/nav-pending$/, "export const useNavGo=()=>({pending:false,push(h){window.__去过=h},replace(){}});export const useReportNavPending=()=>{}");
  stub(/^@\/lib\/use-count-client$/, "export const 记一次使用=()=>{}");
  b.onLoad({ filter: /.*/, namespace: "stub" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import NoAiHome from '@/app/(app)/dashboard/NoAiHome';import CommandBar from '@/components/CommandBar';
    const {企业版,项目模式,件}=window.__参;
    createRoot(document.getElementById('root')).render(<BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:项目模式}}>
      {件==='首页'?<NoAiHome 管理员={false} 企业版={企业版}/>:<CommandBar 有AI={false} 企业版项目={企业版&&项目模式}/>}
    </BusinessProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(参: { 企业版: boolean; 项目模式: boolean; 件: "首页" | "搜" }) {
  const page = await browser.newPage(); page.setDefaultTimeout(5000);
  await page.route("http://entry.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://entry.test/dashboard");
  await page.evaluate((v) => { (window as unknown as { __参: unknown }).__参 = v; }, 参);
  await page.addScriptTag({ content: bundle });
  return page;
}

it.each([
  ["团队版", false, true, "/projects"],
  ["企业版项目模式", true, true, "/customers?view=projects"],
  ["团队版没开项目模式", false, false, null],
  ["企业版没开项目模式", true, false, null],
] as const)("首页「看项目」：%s", async (_名, 企业版, 项目模式, 去) => {
  const page = await 开({ 企业版, 项目模式, 件: "首页" });
  await page.getByRole("button", { name: /客\s*户/ }).waitFor();
  const 钮 = page.getByRole("button", { name: "看项目" });
  if (!去) expect(await 钮.count()).toBe(0);
  else {
    await 钮.click();
    expect(await page.evaluate(() => (window as unknown as { __去过: string }).__去过)).toBe(去);
  }
  await page.close();
});

it.each([
  ["团队版", false, true, "/projects"],
  ["企业版项目模式", true, true, "/customers?view=projects"],
] as const)("⌘K「项目」：%s", async (_名, 企业版, 项目模式, 去) => {
  const page = await 开({ 企业版, 项目模式, 件: "搜" });
  await page.waitForTimeout(100);
  await page.keyboard.press("Control+k");
  await page.locator(".cmdk input").fill("项目");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => !!(window as unknown as { __去过?: string }).__去过);
  expect(await page.evaluate(() => (window as unknown as { __去过: string }).__去过)).toBe(去);
  await page.close();
});

it("⌘K 团队版没开项目模式：没有「项目」这一项", async () => {
  const page = await 开({ 企业版: false, 项目模式: false, 件: "搜" });
  await page.waitForTimeout(100);
  await page.keyboard.press("Control+k");
  await page.locator(".cmdk-list").waitFor();
  const 文 = await page.locator(".cmdk-list").innerText();
  expect(文).toContain("线索");
  expect(文).not.toContain("三个阶段");
  await page.close();
});

it.each(["业务基础", "业务配置"])("⌘K 搜「%s」出「设置」，说明写现在的页签名", async (词) => {
  const page = await 开({ 企业版: true, 项目模式: true, 件: "搜" });
  await page.waitForTimeout(100);
  await page.keyboard.press("Control+k");
  await page.locator(".cmdk input").fill(词);
  const 文 = await page.locator(".cmdk-list").innerText();
  expect(文).toContain("设置");
  expect(文).toContain("业务基础");
  expect(文).not.toContain("业务配置");
  await page.close();
});
