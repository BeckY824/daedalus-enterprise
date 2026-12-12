/**
 * 教练范围收窄（E-1220）：点进范围外的项目 / 客户出的提示页（OutOfCoachScope）。
 * 钉：标题是「不在你负责的范围」、有返回按钮（回列表）、页面上没有任何名字（只有这两样文字）、手机宽 390 不横向滚动。
 * 判定（谁、什么时候出这页）见 tests/ent-coach-scope-db.test.ts；这里只管页面本身的结构。
 */
import { beforeAll, afterAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";
import { 读全局样式 } from "./css-read";

let browser: Browser; let bundle: string;
const plugin: Plugin = { name: "coach-out-of-scope", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/link$/, "import React from 'react';export default function L({href,prefetch,...p}){return <a href={href} {...p}/>}");
  stub(/^next\/navigation$/, "export const useRouter=()=>({push(){},refresh(){},replace(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);");
  b.onLoad({ filter: /.*/, namespace: "stub" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import OutOfCoachScope from '@/app/(app)/projects/[id]/OutOfCoachScope';
    createRoot(document.getElementById('root')).render(<BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}><OutOfCoachScope /></BusinessProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, loader: { ".css": "empty" }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" });
  bundle = r.outputFiles[0].text; browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(宽: number) {
  const page = await browser.newPage({ viewport: { width: 宽, height: 800 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://coach.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://coach.test/projects/p1");
  await page.addStyleTag({ content: 读全局样式() });
  await page.addScriptTag({ content: bundle });
  await page.getByTestId("coach-out-of-scope").waitFor();
  return { page, errors };
}

it("标题「不在你负责的范围」+ 返回按钮；页面上只有这两样文字，没有任何名字", async () => {
  const { page, errors } = await 开(1280);
  expect((await page.locator("h1").allInnerTexts()).map((t) => t.trim())).toEqual(["不在你负责的范围"]);
  const 返回 = page.getByTestId("back-to-list");
  expect(await 返回.count()).toBe(1);
  expect(await 返回.getAttribute("href")).toBeTruthy();
  const 返回字 = ((await 返回.textContent()) ?? "").trim();
  const 全文 = ((await page.getByTestId("coach-out-of-scope").innerText()) ?? "").replace(/\s+/g, "");
  expect(全文).toBe(`${返回字}不在你负责的范围`.replace(/\s+/g, ""));
  expect(errors).toEqual([]);
  await page.close();
});

it("手机宽 390：不横向滚动，标题和返回都在可视宽度内", async () => {
  const { page, errors } = await 开(390);
  const m = await page.evaluate(() => ({ 滚: document.documentElement.scrollWidth, 宽: document.documentElement.clientWidth }));
  expect(m.滚).toBeLessThanOrEqual(m.宽);
  for (const sel of ["h1", "[data-testid=back-to-list]"]) {
    const b = await page.locator(sel).boundingBox();
    // 返回键自带 -6px 左外边距（贴齐页边距，真页面外面有内边距）；这里没有外壳，所以左边放 8px 的余量，右边必须在 390 以内
    expect(b && b.x >= -8 && b.x + b.width <= 390, `${sel} ${JSON.stringify(b)}`).toBe(true);
  }
  expect(errors).toEqual([]);
  await page.close();
});
