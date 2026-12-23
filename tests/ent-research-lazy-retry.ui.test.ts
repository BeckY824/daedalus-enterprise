/**
 * 首页背调那三块（背调卡 / 按号码找人 / 挑公司）的代码块拉不下来（T-0946）：说一句 + 「重试」，点了重新载入；
 * 真浏览器 + 真 React + 真 next/dynamic，只把 import() 换成可控的载入
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import { readFileSync } from "node:fs";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, 包: string;
beforeAll(async () => {
  const plugin: Plugin = { name: "research-lazy", setup(b) {
    // 应用里的 next/dynamic 走的是 app-dynamic
    b.onResolve({ filter: /^next\/dynamic$/ }, () => ({ path: path.resolve("node_modules/next/dist/shared/lib/app-dynamic.js") }));
    b.onLoad({ filter: /dashboard\/ResearchLazy\.tsx$/ }, (a) => ({
      contents: readFileSync(a.path, "utf8").replace(/import\("@\/components\/research\/(\w+)"\)/g, 'window.__载("$1")'), loader: "tsx", resolveDir: path.dirname(a.path),
    }));
  } };
  const r = await build({ bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, banner: { js: "globalThis.process={env:{}};" }, plugins: [plugin], logLevel: "silent", stdin: { loader: "jsx", resolveDir: process.cwd(), contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';
    window.__次 = 0;
    window.__载 = async (名) => {
      window.__次++;
      if (window.__失败-- > 0) throw new Error('chunk load failed');
      return { default: (p) => <div>{名}已出来：{p.company ?? p.名}</div>, ResearchPick: (p) => <div>挑公司已出来：{p.待选.公司}</div> };
    };
    import { ResearchRun, ResearchPick, ResearchPerson } from '@/app/(app)/dashboard/ResearchLazy';
    function 页() {
      const [再, set再] = React.useState(false);
      const 块 = { 卡: <ResearchRun jobKey="a" company="甲" />, 人: <ResearchPerson jobKey="b" 名="乙" />, 挑: <ResearchPick 待选={{ 公司: '丙' }} /> }[window.__哪];
      return <div><p>页面其余部分</p>{块}<button onClick={() => set再(true)}>再来一轮</button>{再 && <ResearchRun jobKey="c" company="丁" />}</div>;
    }
    createRoot(document.getElementById('root')).render(React.createElement(页));
  ` } });
  包 = r.outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(哪: string, 失败: number): Promise<{ page: Page; 错: string[] }> {
  const page = await (await browser.newContext()).newPage();
  page.setDefaultTimeout(5000);
  const 错: string[] = [];
  page.on("pageerror", (e) => 错.push(e.message));
  await page.route("http://ent.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://ent.test/dashboard");
  await page.addScriptTag({ content: `window.__哪=${JSON.stringify(哪)};window.__失败=${失败};` });
  await page.addScriptTag({ content: 包 });
  return { page, 错 };
}
const 次数 = (page: Page) => page.evaluate(() => (window as unknown as { __次: number }).__次);

it.each([["卡", "ResearchRun已出来：甲"], ["人", "ResearchPerson已出来：乙"], ["挑", "挑公司已出来：丙"]])("[T-0946] %s：没载入成说一句、给「重试」，点了出来", async (哪, 话) => {
  const { page, 错 } = await 开(哪, 1);
  await page.getByRole("alert").getByText("背调没打开").waitFor();
  expect(await page.getByText("页面其余部分").isVisible()).toBe(true);
  await page.getByRole("button", { name: "重试" }).click();
  await page.getByText(话).waitFor();
  expect(await page.getByRole("alert").count()).toBe(0);
  expect(await 次数(page)).toBe(2);
  expect(错).toEqual([]);
});

it("[T-0946] 重试又失败：还能接着试；试成后下一轮直接出来，不再载入", async () => {
  const { page } = await 开("卡", 2);
  await page.getByRole("button", { name: "重试" }).click();
  await expect.poll(() => 次数(page)).toBe(2);
  await page.getByRole("button", { name: "重试" }).click();
  await page.getByText("ResearchRun已出来：甲").waitFor();
  await page.getByRole("button", { name: "再来一轮" }).click();
  await page.getByText("ResearchRun已出来：丁").waitFor();
  expect(await 次数(page)).toBe(3);
});
