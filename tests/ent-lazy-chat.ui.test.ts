/**
 * 全局 AI 面板的对话分包加载兜底（LazyChat，12-10 速度闸门 opus 审查必改）。
 * 真浏览器 + 真 React：模拟分包 import 失败，只面板显示「对话加载失败」，页面其余照常；点重试成功后出对话；仍失败提示刷新。
 */
import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { build } from "esbuild";
import path from "node:path";
import { readFileSync } from "node:fs";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser;
let 包: string;

beforeAll(async () => {
  const r = await build({ bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, logLevel: "silent", stdin: { loader: "tsx", resolveDir: process.cwd(), contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';
    import LazyChat from '@/components/LazyChat';
    declare global { interface Window { __失败: number; __载入次数: number } }
    window.__载入次数 = 0;
    const 加载 = () => { window.__载入次数++; return window.__失败-- > 0 ? Promise.reject(new Error('ChunkLoadError')) : Promise.resolve({ default: (p: {名: string}) => <div>对话已出来：{p.名}</div> }); };
    createRoot(document.getElementById('root')!).render(<div><p>页面其余部分</p><aside className="dock"><div className="dock-body"><LazyChat 加载={加载} 属性={{名: '甲'}} /></div></aside></div>);` } });
  包 = r.outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(失败: number): Promise<{ page: Page; errors: string[] }> {
  const page = await (await browser.newContext()).newPage();
  page.setDefaultTimeout(5000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://ent.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://ent.test/customers");
  await page.addStyleTag({ path: path.resolve("src/app/globals.css") });
  await page.addScriptTag({ content: `window.__失败=${失败};` });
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
  it("接线（源码）：AiDock 用 LazyChat 包 HomeChat，不再裸 dynamic；有「正在打开…」占位", () => {
    const dock = readFileSync(path.resolve("src/components/AiDock.tsx"), "utf8");
    expect(dock).toContain("<LazyChat");
    expect(dock).not.toMatch(/next\/dynamic/);
    expect(readFileSync(path.resolve("src/components/LazyChat.tsx"), "utf8")).toContain("正在打开…");
  });
});
