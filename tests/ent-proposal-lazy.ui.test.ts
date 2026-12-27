/**
 * 首页确认卡出卡时才载入（首屏 JS 闸门）：载入中写一句；拉不下来说原因、给「重试」，点一次就出来。
 * 真浏览器 + 真 React + 真 next/dynamic，只把 import() 换成可控的载入
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import { readFileSync } from "node:fs";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, 包: string;
beforeAll(async () => {
  const plugin: Plugin = { name: "proposal-lazy", setup(b) {
    // 应用里的 next/dynamic 走的是 app-dynamic
    b.onResolve({ filter: /^next\/dynamic$/ }, () => ({ path: path.resolve("node_modules/next/dist/shared/lib/app-dynamic.js") }));
    b.onLoad({ filter: /dashboard\/ProposalLazy\.tsx$/ }, (a) => ({
      contents: readFileSync(a.path, "utf8").replace(/import\("@\/components\/(Proposal\w+)"\)\.catch/g, 'window.__载("$1").catch').replace(/void import\("@\/components\/(Proposal\w+)"\)/g, 'void window.__载("$1")'), loader: "tsx", resolveDir: path.dirname(a.path),
    }));
  } };
  const r = await build({ bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, banner: { js: "globalThis.process={env:{}};" }, plugins: [plugin], logLevel: "silent", stdin: { loader: "jsx", resolveDir: process.cwd(), contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';
    window.__载 = async (名) => {
      await new Promise((r) => { window.__放 = r; if (!window.__慢) r(); });
      if (window.__失败-- > 0) throw new Error('chunk load failed');
      return { default: () => <button>{名}确认</button> };
    };
    import { ProposalCard, ProposalBatch } from '@/app/(app)/dashboard/ProposalLazy';
    function 页() {
      return <div><p>页面其余部分</p>{window.__哪 === '单' ? <ProposalCard /> : <ProposalBatch />}</div>;
    }
    createRoot(document.getElementById('root')).render(React.createElement(页));
  ` } });
  包 = r.outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(哪: string, 失败: number, 慢 = false): Promise<{ page: Page; 错: string[] }> {
  const page = await (await browser.newContext()).newPage();
  page.setDefaultTimeout(5000);
  const 错: string[] = [];
  page.on("pageerror", (e) => 错.push(e.message));
  await page.route("http://ent.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://ent.test/dashboard");
  await page.addScriptTag({ content: `window.__哪=${JSON.stringify(哪)};window.__失败=${失败};window.__慢=${慢};` });
  await page.addScriptTag({ content: 包 });
  return { page, 错 };
}

it.each([["单", "ProposalCard确认"], ["多", "ProposalBatch确认"]])("%s：网慢时写着正在打开，到了就出来", async (哪, 话) => {
  const { page } = await 开(哪, 0, true);
  await page.getByRole("status").getByText("正在打开确认卡").waitFor();
  await page.evaluate(() => (window as unknown as { __放: () => void }).__放());
  await page.getByRole("button", { name: 话 }).waitFor();
});

it("拉不下来（换了版）：提示刷新、给重试，点一次就出来，页面不白", async () => {
  const { page, 错 } = await 开("单", 1);
  await page.getByRole("alert").getByText("重试还不行就刷新页面").waitFor();
  expect(await page.getByText("页面其余部分").isVisible()).toBe(true);
  await page.getByRole("button", { name: "重试" }).click();
  await page.getByRole("button", { name: "ProposalCard确认" }).waitFor();
  expect(错).toEqual([]);
});

it("断网时说网络断了，能再点", async () => {
  const { page } = await 开("多", 1, true);
  await page.context().setOffline(true);
  await page.evaluate(() => (window as unknown as { __放: () => void }).__放());
  await page.getByRole("alert").getByText("网络断了").waitFor();
  await page.context().setOffline(false);
  await page.evaluate(() => { (window as unknown as { __慢: boolean }).__慢 = false; });
  await page.getByRole("button", { name: "重试" }).click();
  await page.getByRole("button", { name: "ProposalBatch确认" }).waitFor();
});
