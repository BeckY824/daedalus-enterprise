/** T-1253：新建表单认出老客户那块提示，状态圆点对齐第一行（提示折行、带说明时原来落在整块中间） */
import { afterAll, beforeAll, expect, it } from "vitest";
import { build } from "esbuild";
import { chromium, type Browser } from "playwright";
import { 读全局样式 } from "./css-read";

let browser: Browser, bundle: string;
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {Alert} from 'antd';
    const {话,说明}=window.__参;
    createRoot(document.getElementById('root')).render(<div className="cr-sheet"><Alert type="error" showIcon className="cr-wide cr-wrap" title={话} description={说明||undefined}/></div>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", define: { "process.env.NODE_ENV": '"production"' }, logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 短 = "系统里已有同名客户";
const 长 = "系统里已有同名客户，这位在别的同事名下，".repeat(5);

it.each([
  ["一行", 1280, 短, "", "light"],
  ["一行带说明", 1280, 短, "可以申请协作。".repeat(20), "light"],
  ["两三行", 640, 长, "", "light"],
  ["两三行带说明", 640, 长, "可以申请协作。", "light"],
  ["手机深色", 390, 长, "可以申请协作。", "dark"],
])("%s（%i 宽）：圆点对齐第一行，不横滚", async (_名, 宽, 话, 说明, 色) => {
  const page = await browser.newPage({ viewport: { width: 宽, height: 700 } });
  try {
    await page.setContent(`<html data-mode="${色}"><body><div id="root"></div></body></html>`);
    await page.addStyleTag({ content: 读全局样式() });
    await page.evaluate((参) => { (window as unknown as { __参: unknown }).__参 = 参; }, { 话, 说明 });
    await page.addScriptTag({ content: bundle });
    await page.locator(".ant-alert-icon").waitFor();
    const 量 = await page.evaluate(() => {
      const 点 = document.querySelector(".ant-alert-icon")!.getBoundingClientRect();
      const r = document.createRange(); r.selectNodeContents(document.querySelector(".ant-alert-title")!);
      const 行 = r.getClientRects();
      return { 差: Math.abs(点.top + 点.height / 2 - (行[0].top + 行[0].height / 2)), 行数: new Set([...行].map((x) => Math.round(x.top))).size, 溢: document.documentElement.scrollWidth - innerWidth };
    });
    if (话 === 长) expect(量.行数).toBeGreaterThan(1);
    expect(量.差).toBeLessThanOrEqual(1.5);
    expect(量.溢).toBeLessThanOrEqual(0);
  } finally { await page.close(); }
});
