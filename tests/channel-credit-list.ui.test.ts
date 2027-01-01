/** T-1629 癸：渠道归属抽屉的名单界面。数据全是编造的，时刻用固定时钟 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "credit-list", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import CreditList from '@/packs/channels/ui/CreditList';
    createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><CreditList 取={async()=>window.__取()}/></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", plugins: [plugin], alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" } })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 时刻 = 1_700_020_000_000;
const 行 = (i: number, 更多: Record<string, unknown> = {}) => ({
  键: String(i), 种类: "渠道提成", customerId: `k${i}`, 客户名: `编造客户${i}`, 项目名: "编造项目", 给: "u1", 给名: "运营甲", 时刻, 理由: "第一次来访的渠道",
  提示: null, 要市场管理确认: false, 金额: [{ 币种: "CNY", 数: 1200 }], ...更多,
});

async function 打开(结果们: unknown[], width = 1280): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  page.setDefaultTimeout(5000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://credit.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><div id='root'></div>" }));
  await page.goto("http://credit.test/channels");
  await page.addStyleTag({ content: 读全局样式() });
  await page.evaluate((x) => { let n = 0; (window as unknown as { __取: () => unknown }).__取 = () => x[Math.min(n++, x.length - 1)]; }, 结果们);
  await page.addScriptTag({ content: bundle });
  await page.getByRole("button", { name: "渠道归属" }).click();
  return { page, errors };
}
const 抽屉 = (page: Page) => page.locator(".ant-drawer-body").innerText();

it("四种都出；协助奖写待确认；金额只在渠道提成行，看不到金额的空着；看不见的客户不给链接", async () => {
  const { page, errors } = await 打开([{ ok: true, 行: [
    行(1),
    行(2, { 种类: "贡献奖", 项目名: null, 给: null, 给名: null, 金额: null }),
    行(3, { 种类: "协助奖", 要市场管理确认: true, 金额: null }),
    行(4, { 种类: "小额奖", customerId: null, 客户名: null, 项目名: null, 金额: null }),
    行(5, { 金额: null }),
    行(6, { 金额: [] }),
  ] }]);
  await page.locator("[data-credit-row]").first().waitFor();
  const 字 = await page.locator("[data-credit-row]").allInnerTexts();
  expect(字).toHaveLength(6);
  expect(字[0]).toContain("1,200");
  expect(字[0]).toContain("2023-11-15");
  expect(字[1]).toContain("—");
  expect(字[1]).toContain("由部门分配");
  expect(字[2]).toContain("待市场管理确认");
  expect(字[3]).toContain("你看不到这位客户");
  expect(字[4]).not.toContain("1,200");
  expect(字[5]).not.toContain("¥"); // 没填成交金额：不写 0
  expect(await page.locator("[data-credit-row] a").first().getAttribute("href")).toBe("/customers/k1");
  expect(await page.locator("[data-credit-row]").nth(3).locator("a").count()).toBe(0);
  expect(errors).toEqual([]);
  await page.close();
}, 30_000);

it("按种类筛；50 行一页", async () => {
  const { page, errors } = await 打开([{ ok: true, 行: [...Array.from({ length: 60 }, (_, i) => 行(i)), 行(99, { 种类: "贡献奖" })] }]);
  await page.locator("[data-credit-row]").first().waitFor();
  expect(await page.locator("[data-credit-row]").count()).toBe(50);
  await page.getByTitle("2").click();
  expect(await page.locator("[data-credit-row]").count()).toBe(11);
  await page.getByRole("combobox", { name: "哪一种" }).click();
  await page.locator(".ant-select-item-option", { hasText: "贡献奖" }).click();
  expect(await page.locator("[data-credit-row]").count()).toBe(1);
  expect(errors).toEqual([]);
  await page.close();
}, 30_000);

it("一条都没有写「还没有」", async () => {
  const { page } = await 打开([{ ok: true, 行: [] }]);
  await page.getByText("还没有").waitFor();
  await page.close();
}, 30_000);

it("取数出错写「没读出来」，重试能读出来", async () => {
  const { page } = await 打开([{ ok: false, error: "x" }, { ok: true, 行: [行(1)] }]);
  await page.getByText("没读出来").waitFor();
  await page.getByRole("button", { name: /重\s?试/ }).click();
  await page.locator("[data-credit-row]").waitFor();
  expect(await 抽屉(page)).toContain("编造客户1");
  await page.close();
}, 30_000);

it("手机 390 宽不横滚", async () => {
  const { page } = await 打开([{ ok: true, 行: [行(1, { 客户名: "编造超长客户名".repeat(6), 理由: "很长的理由".repeat(12) })] }], 390);
  await page.locator("[data-credit-row]").waitFor();
  const 溢 = await page.locator(".ant-drawer-body").evaluate((e) => e.scrollWidth - e.clientWidth);
  expect(溢).toBeLessThanOrEqual(0);
  await page.close();
}, 30_000);
