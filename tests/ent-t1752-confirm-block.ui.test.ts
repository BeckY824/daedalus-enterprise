/**
 * T-1752「业务线确认」块：只列原线和接手人线不同的、没选完不给清单、一键全选再改、换一批清掉；390 / 1280、深浅两色不横滚。数据全是编的。
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, 包: string;
beforeAll(async () => {
  包 = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';
    import CrossLineConfirm from '@/app/(app)/customers/CrossLineConfirm';
    const root=createRoot(document.getElementById('root'));
    window.__show=(位们)=>root.render(<CrossLineConfirm 位们={位们} on变={(r)=>{window.__r=r}}/>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

type 对象 = [种: "客户" | "项目", id: string, 原线: string | null];
const 位 = (客户id: string, 接手人线: string | null, 对象们: 对象[], 需确认 = true) => ({
  客户id, 客户名: `名-${客户id}`, 需确认, 四样: { 接手人线 },
  对象: 对象们.map(([种, id, 原线]) => ({ 种, id, 原负责人: "u1", 原线, 名: 种 === "客户" ? `名-${客户id}` : `项-${id}` })),
});
const 条 = (种: string, id: string, 原线: string | null, 新线: string) => ({ 种, id, 原负责人: "u1", 原线, 新线 });

async function 开(位们: unknown, width = 1280, theme = "light") {
  const page = await browser.newPage({ viewport: { width, height: 800 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://cl.test/**", (r) => r.fulfill({ contentType: "text/html", body: `<html data-theme='${theme}'><meta charset='utf-8'><style>body{margin:0;padding:16px}</style><div id='root'></div></html>` }));
  await page.goto("http://cl.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: 包 });
  await 换(page, 位们);
  return { page, errors };
}
const 换 = (page: Page, 位们: unknown) => page.evaluate((x) => (Reflect.get(window, "__show") as (x: unknown) => void)(x), 位们);
const 结果 = (page: Page) => page.evaluate(() => Reflect.get(window, "__r"));
const 行 = (page: Page) => page.getByTestId("cross-line-row");
const 点 = (page: Page, 第: number, 线: string) => 行(page).nth(第).getByRole("radio", { name: 线 }).click();

it("同线的不列、清单里三个都有；没选完报差几处、不给清单；默认不选", async () => {
  const { page, errors } = await 开([位("a", "外贸", [["客户", "a", "内贸"], ["项目", "p1", "外贸"], ["项目", "p2", "内贸"]])]);
  await expect.poll(() => 结果(page)).toEqual({ 确认: null, 还差: 2 });
  expect(await 行(page).count()).toBe(2);
  expect(await page.getByTestId("cross-line").innerText()).not.toContain("项-p1");
  expect(await page.locator('[aria-checked="true"]').count()).toBe(0);
  await 点(page, 0, "外贸");
  await expect.poll(() => 结果(page)).toEqual({ 确认: null, 还差: 1 });
  await 点(page, 1, "内贸");
  await expect.poll(() => 结果(page)).toEqual({ 确认: [条("客户", "a", "内贸", "外贸"), 条("项目", "p1", "外贸", "外贸"), 条("项目", "p2", "内贸", "内贸")], 还差: 0 });
  expect(errors).toEqual([]);
  await page.close();
});

it("三位标签不一致各列各的；没标写「没标」要选；不需确认的不列；一键全选再改一条；换了位们清掉", async () => {
  const 们 = [位("a", "外贸", [["客户", "a", "内贸"]]), 位("b", "外贸", [["客户", "b", null]]), 位("c", "外贸", [["项目", "q", "内贸"]]), 位("d", "外贸", [["客户", "d", "内贸"]], false)];
  const { page, errors } = await 开(们);
  expect(await page.getByTestId("cross-line-group").allInnerTexts()).toHaveLength(3);
  expect(await 行(page).nth(1).innerText()).toContain("现在 没标 → 转后");
  await page.getByRole("button", { name: "全部转后为外贸" }).click();
  await expect.poll(() => 结果(page)).toEqual({ 确认: [条("客户", "a", "内贸", "外贸"), 条("客户", "b", null, "外贸"), 条("项目", "q", "内贸", "外贸")], 还差: 0 });
  await 点(page, 2, "内贸");
  await expect.poll(async () => (await 结果(page) as { 确认: unknown[] }).确认[2]).toEqual(条("项目", "q", "内贸", "内贸"));
  await 换(page, [位("a", "外贸", [["客户", "a", "内贸"]])]);
  await expect.poll(() => 结果(page)).toEqual({ 确认: null, 还差: 1 });
  expect(await page.locator('[aria-checked="true"]').count()).toBe(0);
  expect(errors).toEqual([]);
  await page.close();
});

it("接手人两边都做：没标也要选；两条全选钮都在；没有要确认的什么都不摆", async () => {
  const { page } = await 开([位("a", null, [["客户", "a", null], ["项目", "p", "内贸"]])]);
  await expect.poll(() => 结果(page)).toEqual({ 确认: null, 还差: 2 });
  expect(await page.getByRole("button", { name: /全部转后为/ }).count()).toBe(2);
  await 换(page, [位("a", "内贸", [["客户", "a", "内贸"]], false)]);
  await expect.poll(() => 结果(page)).toEqual({ 确认: [], 还差: 0 });
  expect(await page.getByTestId("cross-line").count()).toBe(0);
  await page.close();
});

it.each([[1280, "light"], [1280, "dark"], [390, "light"], [390, "dark"]] as const)("%i %s：多位能滚、不横滚、选项点得到", async (w, theme) => {
  const 们 = Array.from({ length: 20 }, (_, i) => 位(`某某超长贸易进出口有限公司${i}`.repeat(2), "外贸", [["项目", `很长很长的项目名称很长很长的项目名称${i}`, "内贸"]]));
  const { page, errors } = await 开(们, w, theme);
  const 尺 = await page.locator(".cl-list").evaluate((e) => ({ 滚: e.scrollHeight > e.clientHeight, 横: Math.max(e.scrollWidth - e.clientWidth, document.documentElement.scrollWidth - window.innerWidth), 名宽: e.querySelector(".cl-row .ti-ell")!.clientWidth }));
  expect(尺.滚).toBe(true);
  expect(尺.横).toBeLessThanOrEqual(0);
  expect(尺.名宽).toBeGreaterThan(100);
  await 点(page, 19, "外贸");
  await expect.poll(async () => (await 结果(page) as { 还差: number }).还差).toBe(19);
  expect(errors).toEqual([]);
  await page.close();
});
