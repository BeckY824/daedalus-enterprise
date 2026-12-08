/**
 * 操作反馈在上方（12-08 用户：撤销之类的通知都应该在上方显示更醒目，不要在下方）。
 *   撤销条    1366 / 390 两档都贴顶（量 top 值、在视口上半）、手机避开 48px 顶栏；带撤销默认停 ≥ 8 秒；悬停不消失；点撤销生效；撤销键点击区 ≥ 32
 *   antd message  全局配置顶部（layout.tsx 的 App message、AntdConfig 的 message.config 都给 var(--fb-top)）；错误类调用处停 10 秒
 * 样式用真的 globals.css，组件用真的 UndoBar。
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { build } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { chromium, type Browser } from "playwright";

let browser: Browser, bundle: string;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type W = Record<string, any>;

beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import { showUndo } from '@/components/UndoBar';
    const W = window;
    W.__撤次 = 0;
    W.__弹 = (毫秒) => showUndo({ 话: '已退回「华东展具」', ...(毫秒 ? { 毫秒 } : {}), 撤销: async () => { W.__撤次++; } });
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function open(width: number, height = 800) {
  const page = await browser.newPage({ viewport: { width, height } });
  page.setDefaultTimeout(5000);
  await page.route("http://fb.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<!doctype html><meta charset='utf-8'><div id='root' style='height:2000px'></div>" }));
  await page.goto("http://fb.test");
  await page.addStyleTag({ path: path.resolve("src/app/globals.css") });
  await page.addScriptTag({ content: bundle });
  return page;
}

describe("撤销条在顶部", () => {
  for (const [宽, 高, 最小top, 最大top] of [[1366, 768, 8, 24], [390, 844, 48, 80]] as const) {
    it(`${宽} 宽：贴顶、不在下半屏、撤销键 ≥32`, async () => {
      const page = await open(宽, 高);
      await page.evaluate(() => (window as unknown as W).__弹());
      const 条 = page.locator(".undo-bar");
      await 条.waitFor();
      await page.waitForTimeout(500); // 入场动画放完
      const 框 = (await 条.boundingBox())!;
      expect(框.y).toBeGreaterThanOrEqual(最小top);
      expect(框.y).toBeLessThanOrEqual(最大top);
      expect(框.y + 框.height).toBeLessThan(高 / 2);
      expect(框.x).toBeGreaterThanOrEqual(0);
      expect(框.x + 框.width).toBeLessThanOrEqual(宽);
      const 键 = (await 条.getByRole("button", { name: "撤销" }).boundingBox())!;
      expect(键.height).toBeGreaterThanOrEqual(32);
      expect(键.width).toBeGreaterThanOrEqual(32);
      // 方案 C：纯白柔影、无硬边
      const 样 = await 条.evaluate((el) => { const c = getComputedStyle(el); return { border: c.borderTopWidth, shadow: c.boxShadow }; });
      expect(样.border).toBe("0px");
      expect(样.shadow).not.toBe("none");
      await page.close();
    });
  }

  it("悬停不消失（超过默认时长后仍在）、点撤销生效", async () => {
    const page = await open(1366);
    await page.evaluate(() => (window as unknown as W).__弹(1200));
    const 条 = page.locator(".undo-bar");
    await 条.waitFor();
    await 条.hover();
    await page.waitForTimeout(2200);
    expect(await 条.count()).toBe(1);
    await 条.getByRole("button", { name: "撤销" }).click();
    await page.waitForFunction(() => (window as unknown as W).__撤次 === 1);
    await page.close();
  });

  it("不传毫秒默认停 ≥ 8 秒（环的动画时长）", async () => {
    const page = await open(1366);
    await page.evaluate(() => (window as unknown as W).__弹());
    const 时长 = await page.locator(".undo-ring-fg").evaluate((el) => getComputedStyle(el).animationDuration);
    expect(parseFloat(时长)).toBeGreaterThanOrEqual(8);
    await page.close();
  });
});

describe("antd message 全局在顶部", () => {
  it("layout 的 App 与 AntdConfig 都把 message 顶到 var(--fb-top)，并只留一条", () => {
    const 布局 = fs.readFileSync("src/app/layout.tsx", "utf8");
    const 配置 = fs.readFileSync("src/components/AntdConfig.tsx", "utf8");
    expect(布局).toMatch(/<AntdApp message=\{\{[^}]*top: "var\(--fb-top\)"[^}]*maxCount: 1/);
    expect(配置).toMatch(/message\.config\(\{[^}]*top: "var\(--fb-top\)"/);
  });
  it("没有任何反馈条再钉在窗口下方（撤销条 / copy-tip 兜底）", () => {
    const css = fs.readFileSync("src/app/globals.css", "utf8");
    expect(css).toMatch(/\.undo-bar \{ position: fixed; left: 50%; top: var\(--fb-top\)/);
    expect(css).not.toMatch(/\.undo-bar \{[^}]*bottom:/);
    expect(css).toMatch(/\.copy-tip\.is-free \{[^}]*top: var\(--fb-top/);
  });
});
