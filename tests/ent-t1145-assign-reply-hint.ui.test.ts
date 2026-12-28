/**
 * T-1145：回复时间那格下面的灰字 —— 填了回复时间就收起，清掉又出来；指定分配还没选接手人照样出字、页面不报错。
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "assign-reply-hint", setup(b) {
  b.onResolve({ filter: /assign-reply-hint-actions$/ }, (a) => ({ path: a.path, namespace: "fixture" }));
  b.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({ contents: "export const 读分配回复提示=async(p)=>{(window.__问??=[]).push(p);return '最晚时刻那句'};", loader: "js" }));
} };
const 入口 = `
import React from "react";
import { createRoot } from "react-dom/client";
import AssignReplyHint from "@/components/AssignReplyHint";
const root = createRoot(document.getElementById("root"));
window.__画 = (p) => root.render(<AssignReplyHint {...p} />);
`;

beforeAll(async () => {
  const r = await build({
    stdin: { contents: 入口, resolveDir: process.cwd(), loader: "tsx" }, bundle: true, write: false, format: "iife", jsx: "automatic",
    plugins: [plugin], alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' },
  });
  bundle = r.outputFiles[0].text;
  browser = await chromium.launch();
}, 60_000);
afterAll(async () => { await browser?.close(); });

it("填了回复时间灰字收起；还没选接手人不报错", async () => {
  const page = await browser.newPage();
  const 错: string[] = [];
  page.on("pageerror", (e) => 错.push(e.message));
  await page.setContent('<div id="root"></div>');
  await page.addScriptTag({ content: bundle });
  const 画 = (p: object) => page.evaluate((x) => (window as unknown as { __画: (p: object) => void }).__画(x), p);
  const 字 = page.getByTestId("assign-reply-hint");

  await 画({ 方式: 0, ownerId: "", 已填: false });
  await 字.waitFor();
  expect(await 字.textContent()).toBe("最晚时刻那句");
  await 画({ 方式: 0, ownerId: "", 已填: true });
  await 字.waitFor({ state: "detached" });
  await 画({ 方式: 0, ownerId: "", 已填: false });
  await 字.waitFor();
  expect(错).toEqual([]);
  await page.close();
}, 30_000);
