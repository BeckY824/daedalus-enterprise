/**
 * 全局 AI 面板的对话分包加载兜底（LazyChat，12-10 速度闸门 opus 审查必改）。
 * 真浏览器 + 真 React：模拟分包 import 失败，只面板显示「对话加载失败」，页面其余照常；点重试成功后出对话；仍失败提示刷新。
 */
import { 读全局样式 } from "./css-read";
import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { build } from "esbuild";
import path from "node:path";
import { readFileSync } from "node:fs";
import { chromium, type Browser, type Page } from "playwright";

type W = { __载入次数: number; __就绪: number; __放行?: () => void; __收拢?: boolean };
let browser: Browser;
let 包: string;

beforeAll(async () => {
  const r = await build({ bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, logLevel: "silent", stdin: { loader: "tsx", resolveDir: process.cwd(), contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';
    import LazyChat from '@/components/LazyChat';
    import { 可放光标 } from '@/components/ai-dock-focus';
    declare global { interface Window { __失败: number; __载入次数: number; __就绪: number; __挂起?: boolean; __放行?: () => void; __收拢?: boolean } }
    window.__载入次数 = 0; window.__就绪 = 0;
    const 加载 = () => { window.__载入次数++; if (window.__挂起) return new Promise<{ default: React.ComponentType<{名: string}> }>((ok) => { window.__放行 = () => ok({ default: (p: {名: string}) => <div>对话已出来：{p.名}</div> }); }); return window.__失败-- > 0 ? Promise.reject(new Error('ChunkLoadError')) : Promise.resolve({ default: (p: {名: string}) => <div>对话已出来：{p.名}</div> }); };
    createRoot(document.getElementById('root')!).render(<div><p>页面其余部分</p><input id="搜" /><aside id="框" className="dock"><div className="dock-body"><LazyChat 加载={加载} 属性={{名: '甲'}} 就绪={() => { window.__就绪++; const 框 = document.getElementById('框') as HTMLElement; if (可放光标(框, !!window.__收拢, document.activeElement)) 框.querySelector('textarea')?.focus(); }} /><textarea id="框内" /></div></aside></div>);` } });
  包 = r.outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(失败: number, 挂起 = false): Promise<{ page: Page; errors: string[] }> {
  const page = await (await browser.newContext()).newPage();
  page.setDefaultTimeout(5000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://ent.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://ent.test/customers");
  await page.addStyleTag({ content: 读全局样式() });
  await page.addScriptTag({ content: `window.__失败=${失败};window.__挂起=${挂起};` });
  await page.addScriptTag({ content: 包 });
  return { page, errors };
}

describe("LazyChat：分包加载失败只影响面板", () => {
  it("失败一次：面板显示失败文案、页面其余照常；点重试后出对话", async () => {
    const { page, errors } = await 开(1);
    await page.getByRole("alert").getByText("对话加载失败").waitFor();
    expect(await page.getByText("页面其余部分").isVisible()).toBe(true);
    expect(await page.getByText("对话已出来：甲").count()).toBe(0);
    expect(await page.getByText("仍未成功，请刷新页面").count()).toBe(0);
    await page.getByRole("button", { name: "重试" }).click();
    await page.getByText("对话已出来：甲").waitFor();
    expect(await page.getByRole("alert").count()).toBe(0);
    expect(await page.getByText("对话已出来：甲").count()).toBe(1);
    expect(await page.evaluate(() => (window as unknown as W).__载入次数)).toBe(2);
    expect(await page.getByText("页面其余部分").isVisible()).toBe(true);
    expect(errors).toEqual([]);
  });
  it("重试仍失败：提示刷新页面，再点重试还能继续试", async () => {
    const { page } = await 开(2);
    await page.getByText("对话加载失败").waitFor();
    await page.getByRole("button", { name: "重试" }).click();
    await page.getByText("仍未成功，请刷新页面").waitFor();
    expect(await page.getByText("页面其余部分").isVisible()).toBe(true);
    await page.getByRole("button", { name: "重试" }).click();
    await page.getByText("对话已出来：甲").waitFor();
  });
  it("加载挂起：先见 role=status 占位；到了以后就绪回调只调一次", async () => {
    const { page } = await 开(0, true);
    await page.getByRole("status").getByText("正在打开…").waitFor();
    expect(await page.evaluate(() => (window as unknown as W).__就绪)).toBe(0);
    await page.evaluate(() => (window as unknown as W).__放行!());
    await page.getByText("对话已出来：甲").waitFor();
    expect(await page.getByRole("status").count()).toBe(0);
    expect(await page.evaluate(() => (window as unknown as W).__就绪)).toBe(1);
  });
  async function 晚到(焦: string | null, 前置 = "") {
    const { page } = await 开(0, true);
    await page.getByRole("status").waitFor();
    if (焦) await page.locator(焦).focus(); else await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    if (前置) await page.evaluate(前置);
    await page.evaluate(() => (window as unknown as W).__放行!());
    await page.getByText("对话已出来：甲").waitFor();
    return page;
  }
  const 当前 = (page: Page) => page.evaluate(() => document.activeElement?.id || document.activeElement?.tagName);
  it("焦点在页面输入框：对话到了后仍在该输入框", async () => {
    expect(await 当前(await 晚到("#搜"))).toBe("搜");
  });
  it("焦点在 body：对话到了后进框内 textarea", async () => {
    expect(await 当前(await 晚到(null))).toBe("框内");
  });
  it("浮窗收拢：到了后不进框", async () => {
    expect(await 当前(await 晚到(null, "window.__收拢 = true"))).toBe("BODY");
  });
  it("框 inert：到了后不进框", async () => {
    expect(await 当前(await 晚到(null, "document.getElementById('框').inert = true"))).toBe("BODY");
  });
  it("接线（源码）：AiDock 用 LazyChat 包 HomeChat，不再裸 dynamic；有「正在打开…」占位", () => {
    const dock = readFileSync(path.resolve("src/components/AiDock.tsx"), "utf8");
    expect(dock).toContain("<LazyChat");
    expect(dock).not.toMatch(/next\/dynamic/);
    expect(dock).toContain("可放光标(浮窗框.current, 收拢, document.activeElement)");
    expect(readFileSync(path.resolve("src/components/LazyChat.tsx"), "utf8")).toContain("正在打开…");
  });
  it("接线（源码）：组件不引页面文件，页面件在外壳之前登记；没登记时对话走加载失败", () => {
    const 读 = (f: string) => readFileSync(path.resolve("src", f), "utf8");
    for (const f of ["components/AiDock.tsx", "components/AppShell.tsx"]) {
      expect(读(f)).not.toMatch(/["']@\/app\/\(app\)\/(dashboard\/HomeChat|customers\/\[id\]|projects\/\[id\])/);
    }
    expect(读("components/AiDock.tsx")).toContain("取页面件()?.对话() ?? Promise.reject(");
    const 壳 = 读("app/(app)/layout.tsx");
    expect(壳.indexOf("<PageParts />")).toBeGreaterThan(-1);
    expect(壳.indexOf("<PageParts />")).toBeLessThan(壳.indexOf("<AppShell\n"));
  });
});
