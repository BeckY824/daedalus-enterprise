/**
 * 首页一行小标记「名下 N 人超持有上限」（客户 11-29，dashboard/CapOverMark.tsx）：
 *   - N = 0 / 没数据不画；有人超画一行「名下 N 人超持有上限」+「看名单」，一行不换行、不横滚
 *   - 点「看名单」开弹层：每人 姓名、持有 / 上限、超几个，底下写找系统管理员放宽；不是弹窗式推送（默认不开）
 */
import { 读全局样式 } from "./css-read";
import { beforeAll, afterAll, expect, it } from "vitest";
import { build } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser; let bundle: string;
beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import CapOverMark from '@/app/(app)/dashboard/CapOverMark';
    let 根; window.__画 = (们) => (根 ||= createRoot(document.getElementById('root'))).render(<App>
      <div className="cli cli-empty"><div className="cli-col cli-frame"><CapOverMark 们={们} /></div></div>
    </App>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, loader: { ".css": "empty" }, logLevel: "silent" });
  bundle = "window.process = { env: {} };\n" + r.outputFiles[0].text; browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 长名 = "某某超长名字的智能制造装备与工业自动化系统集成有限公司华东区域销售中心二期扩建负责人";
const 两人 = [
  { id: "a", name: 长名, 有: 9, 上限: 5, 超: 4 },
  { id: "b", name: "销售乙", 有: 6, 上限: 5, 超: 1 },
];

async function 打开(们: unknown[], width: number): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width, height: 800 }, reducedMotion: "reduce" }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://ent.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><main style='padding:16px'><div id='root'></div></main>" }));
  await page.goto("http://ent.test/dashboard");
  await page.addStyleTag({ content: 读全局样式() });
  await page.addScriptTag({ content: bundle });
  await page.evaluate((x) => (window as unknown as { __画: (o: unknown) => void }).__画(x), 们);
  return { page, errors };
}

it("没有人超（0 人 / 没数据）不画", async () => {
  const { page, errors } = await 打开([], 1366);
  try {
    await page.waitForTimeout(200);
    expect(await page.getByTestId("home-cap-over").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

for (const width of [1366, 390]) {
  it(`${width}：画一行「名下 2 人超持有上限」，点看名单列每人 持有 / 上限 / 超几个，不横滚`, async () => {
    const { page, errors } = await 打开(两人, width);
    try {
      const 条 = page.getByTestId("home-cap-over");
      expect(await 条.innerText()).toContain("名下 2 人超持有上限");
      expect((await 条.boundingBox())!.height).toBeLessThan(60);
      expect(await page.getByTestId("home-cap-over-list").count()).toBe(0);
      await page.getByTestId("home-cap-over-open").click();
      const 行们 = page.getByTestId("home-cap-over-row");
      await 行们.first().waitFor();
      expect(await 行们.count()).toBe(2);
      const 一 = await 行们.first().innerText();
      expect(一).toContain("持有 9 / 上限 5");
      expect(一).toContain("超 4 个");
      expect(await page.locator(".cap-over-note").innerText()).toContain("请找系统管理员");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
}
