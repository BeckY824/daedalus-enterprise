/**
 * T-0491 全局搜索「看全部」真渲染（浏览器）：只有结果超过该组展示上限才出；位置在组标题行右侧；点了带词去对应列表。
 * 搜索动作用桩（服务端范围、超上限的判定见 ent-gsearch-all-db.test.ts）。
 */
import { beforeAll, afterAll, it, expect } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";
import { 读全局样式 } from "./css-read";

let browser: Browser; let bundle: string;
const plugin: Plugin = { name: "navigation", setup(b) {
  b.onResolve({ filter: /^next\/navigation$/ }, (a) => ({ path: a.path, namespace: "stub" }));
  b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: "export const useRouter=()=>({push:p=>window.__route=p,prefetch:()=>{}});export const usePathname=()=>'/dashboard';" }));
} };
beforeAll(async () => {
  const r = await build({ stdin: { contents: `import React from 'react';import {createRoot} from 'react-dom/client';
    import {BusinessProvider} from '@/lib/business-client';import {BUSINESS_PRESETS} from '@/lib/business-config';import C from '@/components/CommandBar';
    const 一条=(组,i)=>({id:组+i,name:组+'名'+i,附注:null,去:'/customers/'+组+i});
    const 搜=async(q)=>{const 超=window.__超||{};return {客户:[一条('客户',1)],项目:[一条('项目',1)],联系人:[一条('联系人',1)],超:{客户:!!超.客户,项目:!!超.项目,联系人:!!超.联系人}}};
    createRoot(document.getElementById('root')).render(<BusinessProvider value={BUSINESS_PRESETS['通用销售']}><i id="ready"/><C 有AI={true} 企业版项目={true} 左栏={window.__左栏} 全局搜索={搜}/></BusinessProvider>);`, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" });
  bundle = r.outputFiles[0].text; browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(超: Record<string, boolean>, 存看法?: string, 左栏?: { key: string; label: string }[]) {
  const page = await browser.newPage(); page.setDefaultTimeout(5000);
  await page.route("http://gs.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://gs.test");
  await page.evaluate(([c, v, 栏]) => { Object.assign(window, { __route: "", __超: c, __左栏: 栏 }); if (v) localStorage.setItem("projects-view", v); else localStorage.removeItem("projects-view"); }, [超, 存看法, 左栏] as const);
  await page.addStyleTag({ content: 读全局样式() });
  await page.addScriptTag({ content: bundle });
  await page.locator("#ready").waitFor({ state: "attached" });
  await page.keyboard.press("Meta+k");
  const dialog = page.getByRole("dialog"); await dialog.waitFor();
  await dialog.locator("input").fill("搜词");
  await dialog.locator(".cmdk-hit").first().waitFor();
  return { page, dialog };
}

it("三组都没超上限：一个「看全部」都不出", async () => {
  const { page, dialog } = await 开({});
  expect(await dialog.getByText("看全部").count()).toBe(0);
  await page.close();
});

it("只有超上限的那一组出，在该组标题行右侧；点了带词去列表并关浮层", async () => {
  const { page, dialog } = await 开({ 客户: true });
  const 钮 = dialog.getByRole("button", { name: "看全部" });
  expect(await 钮.count()).toBe(1);
  const 标题行 = dialog.locator(".cmdk-sec-h").filter({ hasText: "客户" }).first();
  const a = await 标题行.boundingBox(); const b = await 钮.boundingBox();
  expect(a && b && b.x > a.x + a.width / 2 && b.y >= a.y - 1 && b.y + b.height <= a.y + a.height + 1).toBe(true);
  await 钮.click();
  expect(await page.evaluate(() => Reflect.get(window, "__route"))).toBe("/customers?keyword=%E6%90%9C%E8%AF%8D");
  await expect.poll(() => page.getByRole("dialog").isVisible()).toBe(false);
  await page.close();
});

it("三组都超：各组各去各的列表；项目没记过看法进列表视图，记过看板就不带参数", async () => {
  const 去 = async (组: string, 存?: string) => {
    const { page, dialog } = await 开({ 客户: true, 项目: true, 联系人: true }, 存);
    expect(await dialog.getByRole("button", { name: "看全部" }).count()).toBe(3);
    await dialog.locator(".cmdk-sec-h").filter({ hasText: 组 }).getByRole("button", { name: "看全部" }).click();
    const r = await page.evaluate(() => Reflect.get(window, "__route")); await page.close(); return r;
  };
  expect(await 去("联系人")).toBe("/contacts?keyword=%E6%90%9C%E8%AF%8D");
  expect(await 去("项目")).toBe("/projects?keyword=%E6%90%9C%E8%AF%8D&vw=list");
  expect(await 去("项目", JSON.stringify("看板"))).toBe("/projects?keyword=%E6%90%9C%E8%AF%8D");
  expect(await 去("项目", JSON.stringify("列表"))).toBe("/projects?keyword=%E6%90%9C%E8%AF%8D");
});

it("左栏给了财务才搜得到财务页，点了去得到；已有的页不重复（T-1727）", async () => {
  const 有 = await 开({}, undefined, [{ key: "/overview", label: "复盘" }, { key: "/invoicing", label: "财务" }]);
  const 行 = (d: typeof 有.dialog, 名: string) => d.locator(".cmdk-row:not(.cmdk-hit) b").getByText(名, { exact: true });
  await 有.dialog.locator("input").fill("复盘");
  await expect.poll(() => 行(有.dialog, "复盘").count()).toBe(1);
  await 有.dialog.locator("input").fill("财务");
  await 行(有.dialog, "财务").click();
  await expect.poll(() => 有.page.evaluate(() => (window as unknown as { __route: string }).__route)).toBe("/invoicing");
  await 有.page.close();
  const 没 = await 开({});
  await 没.dialog.locator("input").fill("财务");
  await 没.dialog.locator(".cmdk-hit").first().waitFor();
  expect(await 行(没.dialog, "财务").count()).toBe(0);
  await 没.page.close();
});
