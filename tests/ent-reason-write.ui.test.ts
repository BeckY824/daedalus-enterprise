/** T-1041 底座：后果框的「填写」形态（差几个字边写边说、够了才能点、交的是规整好的那句、关了重开清空），点选形态照旧 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { build } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";

let browser: Browser, bundle: string;
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React, { useState } from 'react'; import { createRoot } from 'react-dom/client';
    import ConsequenceDialog from '@/components/ConsequenceDialog';
    window.__做 = [];
    const 填写 = { 叫: '无效原因', 来源: '判无效', 门槛: { 字: 10, 词: 5 }, 草稿键: '判无效:p1' };
    const 点选 = { 叫: '无效原因', 选项: ['需求不存在', '其他'] };
    function 框({ 填 }) { const [开, set开] = useState(true); return <><button type="button" onClick={() => set开(true)}>再打开</button><ConsequenceDialog open={开} onClose={() => set开(false)} 题="判为无效" 后果={[{ 标: '之后', 话: '不再跟进' }]} 是="判无效" {...(填 ? { 填写 } : { 原因: 点选 })} 做={async (...a) => { window.__做.push(a); return window.__坏 ? { ok: false, error: window.__坏 } : { ok: true }; }} /></>; }
    window.__画 = (填) => createRoot(document.getElementById('root')).render(<框 填={填} />);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

/* eslint-disable @typescript-eslint/no-explicit-any */
async function 开框(填: boolean, width = 1280) {
  const page = await browser.newPage({ viewport: { width, height: 800 } });
  page.setDefaultTimeout(5000);
  await page.route("http://kit.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<!doctype html><meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://kit.test");
  await page.addStyleTag({ content: 读全局样式() });
  await page.addScriptTag({ content: bundle });
  await page.evaluate((v) => (window as any).__画(v), 填);
  await page.getByRole("dialog").waitFor();
  return page;
}

describe("后果框 · 填写", () => {
  it.each([1280, 390])("%i 宽：差几个字边写边说，够了才能点，交规整好的那句", async (宽) => {
    const page = await 开框(true, 宽);
    const 格 = page.getByRole("textbox", { name: "无效原因" });
    const 键 = page.getByRole("button", { name: "判无效" });
    expect(await page.getByRole("radio").count()).toBe(0);
    expect(await 键.isDisabled()).toBe(true);
    await 格.fill("对方今年没有预算了");
    await page.getByText("还差 1 个字", { exact: true }).first().waitFor();
    expect(await 键.isDisabled()).toBe(true);
    await 格.fill("无效原因：对方今年没有预算了，明年再说");
    expect(await page.getByText(/还差/).count()).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.evaluate(() => { (window as any).__坏 = "刚有人改过"; });
    await 键.click();
    await page.getByRole("alert").getByText("刚有人改过").waitFor();
    expect(await 格.inputValue()).toContain("对方今年没有预算了"); // 没成，写的还在
    await page.evaluate(() => { (window as any).__坏 = ""; });
    await 键.click();
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    expect(await page.evaluate(() => (window as any).__做.map((a: unknown[]) => a[0]))).toEqual(Array(2).fill("对方今年没有预算了，明年再说"));
    await page.getByRole("button", { name: "再打开" }).click();
    expect(await 格.inputValue()).toBe("");
    await page.close();
  });
  it("没交就关掉、刷新：再打开字还在；交成了不再带回", async () => {
    const page = await 开框(true);
    await page.getByRole("textbox", { name: "无效原因" }).fill("对方今年没有预算了，明年再说");
    await page.getByRole("button", { name: /取\s*消/ }).click();
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    await page.reload();
    await page.addScriptTag({ content: bundle });
    await page.evaluate(() => (window as any).__画(true));
    const 格 = page.getByRole("textbox", { name: "无效原因" });
    await page.getByRole("dialog").waitFor();
    await expect.poll(() => 格.inputValue()).toBe("对方今年没有预算了，明年再说");
    await page.getByRole("button", { name: "判无效" }).click();
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    await page.getByRole("button", { name: "再打开" }).click();
    expect(await 格.inputValue()).toBe("");
    await page.close();
  });
  it("没传 填写 的照旧点选", async () => {
    const page = await 开框(false);
    expect(await page.getByRole("textbox").count()).toBe(0);
    await page.getByRole("radio", { name: "需求不存在" }).click();
    await page.getByRole("button", { name: "判无效" }).click();
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    expect(await page.evaluate(() => (window as any).__做)).toEqual([["需求不存在"]]);
    await page.close();
  });
});
