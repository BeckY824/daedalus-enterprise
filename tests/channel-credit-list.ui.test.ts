/** T-1629 癸：渠道归属抽屉的名单界面。数据全是编造的，时刻用固定时钟 */
import { 选到 } from "./helpers/pick-option";
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { readFileSync } from "node:fs";
import { 读xlsx } from "@/lib/import/xlsx";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "credit-list", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/^@\/components\/ViewAsContext$/, "export const useViewAs=()=>!!window.__看别人");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import CreditList from '@/packs/channels/ui/CreditList';
    createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><CreditList 取={async()=>window.__取()} 导={window.__导&&(async(k)=>window.__导(k))} 定={window.__定&&((...a)=>window.__定(...a))} 钱={window.__读钱&&{读:async()=>window.__读钱(),存:async(v)=>window.__存钱(v)}}/></App></ConfigProvider>);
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
    行(7, { 种类: "协助奖", 要市场管理确认: true, customerId: null, 客户名: null, 项目名: null, 金额: null }),
  ] }]);
  await page.locator("[data-credit-row]").first().waitFor();
  const 字 = await page.locator("[data-credit-row]").allInnerTexts();
  expect(字).toHaveLength(7);
  expect(字[6]).toContain("待确认，由看得到这位客户的市场管理或系统管理员定");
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
  await 选到(page, page.getByRole("combobox", { name: "哪一种" }), "贡献奖");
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

type 钱样 = { 现?: Record<string, number | null>; 能改?: boolean; 存错?: string; 看别人?: boolean };
const 没填 = { 提成比例: null, 贡献奖: null, 协助奖: null, 小额奖: null };
const 给 = (数: number) => [{ 币种: "CNY", 数 }];

/** 假的服务端：存下来的值记在 __存过；名单第二次起读到重算后的「该给」 */
async function 打开钱(样: 钱样, width = 1280) {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  page.setDefaultTimeout(5000);
  await page.route("http://credit.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><div id='root'></div>" }));
  await page.goto("http://credit.test/channels");
  await page.addStyleTag({ content: 读全局样式() });
  await page.evaluate(({ 样, 现, 一, 二 }) => {
    const w = window as unknown as Record<string, unknown>;
    let n = 0;
    const 存过: unknown[] = [];
    w.__存过 = 存过;
    w.__看别人 = !!样.看别人;
    w.__取 = () => ({ ok: true, 行: n++ ? 二 : 一 });
    w.__读钱 = () => ({ ok: true, 设置: 现, 能改: 样.能改 ?? true });
    w.__存钱 = async (v: unknown) => {
      存过.push(v);
      await new Promise((r) => setTimeout(r, 300));
      return 样.存错 ? { ok: false, error: 样.存错 } : { ok: true };
    };
  }, {
    样, 现: { ...没填, ...样.现 },
    一: [行(1, { 该给: 给(200) }), 行(2, { 种类: "协助奖", 要市场管理确认: true, 金额: null, 该给: 给(50) }), 行(3, { 该给: null })],
    二: [行(1, { 该给: 给(360) }), 行(2, { 种类: "协助奖", 要市场管理确认: true, 金额: null, 该给: null }), 行(3, { 该给: null })],
  });
  await page.addScriptTag({ content: bundle });
  await page.getByRole("button", { name: "渠道归属" }).click();
  await page.locator("[data-credit-row]").first().waitFor();
  return page;
}
const 设钮 = (page: Page) => page.getByRole("button", { name: "设比例和金额" });
const 弹窗 = (page: Page) => page.getByRole("dialog", { name: "设比例和金额" });
const 存过 = (page: Page) => page.evaluate(() => (window as unknown as { __存过: unknown[] }).__存过);
const 行字 = (page: Page) => page.locator("[data-credit-row]").allInnerTexts();

it("能改的人：有按钮，弹窗里是现值；每行写该给，待确认的跟「待确认」，没有的不写 0", async () => {
  const page = await 打开钱({ 现: { 提成比例: 5, 贡献奖: 200 } });
  const 字 = await 行字(page);
  expect(字[0]).toMatch(/该给 ¥\s?200/);
  expect(字[0]).not.toContain("待确认");
  expect(字[1]).toMatch(/该给 ¥\s?50 待确认/);
  expect(字[2]).not.toContain("该给");
  await 设钮(page).click();
  expect(await 弹窗(page).getByLabel("渠道提成比例（%）").inputValue()).toBe("5");
  expect(await 弹窗(page).getByLabel("贡献奖（元）").inputValue()).toBe("200");
  expect(await 弹窗(page).getByLabel("协助奖（元）").inputValue()).toBe("");
  await page.close();
}, 30_000);

it("只能看的人：没有按钮，看得到现值；四格都没填写那一句", async () => {
  const page = await 打开钱({ 能改: false, 现: { 提成比例: 5, 协助奖: 50 } });
  await page.getByText(/渠道提成 5% · 贡献奖 — · 协助奖 ¥\s?50 · 小额奖 —/).waitFor();
  expect(await 设钮(page).count()).toBe(0);
  await page.close();
  const 空页 = await 打开钱({ 能改: false });
  await 空页.getByText("还没填比例和金额，只出名单、不算钱").waitFor();
  expect(await 设钮(空页).count()).toBe(0);
  await 空页.close();
}, 30_000);

it("存成功：连点只存一次，清空的格按没填存，弹窗关，名单按新数重算", async () => {
  const page = await 打开钱({ 现: { 提成比例: 5, 协助奖: 50 } });
  await 设钮(page).click();
  await 弹窗(page).getByLabel("渠道提成比例（%）").fill("9");
  await 弹窗(page).getByLabel("协助奖（元）").fill("");
  const 保存 = 弹窗(page).locator(".save-btn");
  await 保存.click();
  await 保存.click({ force: true });
  await 弹窗(page).waitFor({ state: "hidden" });
  expect(await 存过(page)).toEqual([{ ...没填, 提成比例: 9 }]);
  const 字 = await 行字(page);
  expect(字[0]).toMatch(/该给 ¥\s?360/);
  expect(字[1]).not.toContain("该给");
  await page.close();
}, 30_000);

it("存失败：弹窗不关，原因写在框里，填的字还在", async () => {
  const page = await 打开钱({ 存错: "提成比例要填 0 到 100，最多两位小数" });
  await 设钮(page).click();
  await 弹窗(page).getByLabel("渠道提成比例（%）").fill("120");
  await 弹窗(page).locator(".save-btn").click();
  await 弹窗(page).getByRole("alert").getByText("提成比例要填 0 到 100").waitFor();
  expect(await 弹窗(page).getByLabel("渠道提成比例（%）").inputValue()).toBe("120");
  await page.close();
}, 30_000);

it("切换视图看别人：没有按钮，看得到现值", async () => {
  const page = await 打开钱({ 看别人: true, 现: { 贡献奖: 200 } });
  await page.getByText(/贡献奖 ¥\s?200/).waitFor();
  expect(await 设钮(page).count()).toBe(0);
  await page.close();
}, 30_000);

it("390 宽：名单和弹窗不横滚，按钮够得着", async () => {
  const page = await 打开钱({ 现: { 提成比例: 5 } }, 390);
  const 溢 = (选: string) => page.locator(选).evaluate((e) => e.scrollWidth - e.clientWidth);
  expect(await 溢(".ant-drawer-body")).toBeLessThanOrEqual(0);
  await 设钮(page).click();
  await 弹窗(page).locator(".save-btn").click({ trial: true });
  expect(await 溢(".ant-modal-body")).toBeLessThanOrEqual(0);
  const 框 = (await page.locator(".ant-modal").boundingBox())!;
  expect(框.x).toBeGreaterThanOrEqual(0);
  expect(框.x + 框.width).toBeLessThanOrEqual(390);
  await page.close();
}, 30_000);

type 定样 = { 能定?: boolean; 看别人?: boolean; 错?: string; 行们?: unknown[] };
const 协 = (确认: { ok: boolean; note: string | null } | null = null, 更多: Record<string, unknown> = {}) =>
  行(1, { 种类: "协助奖", 项目Id: "p1", 来访Id: "v1", 金额: null, 确认, 要市场管理确认: !确认, 该给: 确认?.ok === false ? null : 给(50), ...更多 });

/** 假的服务端：定过的记在 __定过；成功后名单读到新结果 */
async function 打开定(样: 定样 = {}, width = 1280) {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  page.setDefaultTimeout(5000);
  await page.route("http://credit.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><div id='root'></div>" }));
  await page.goto("http://credit.test/channels");
  await page.addStyleTag({ content: 读全局样式() });
  await page.evaluate(({ 样, 行们 }) => {
    const w = window as unknown as Record<string, unknown>;
    let 现 = 行们 as Record<string, unknown>[];
    const 定过: unknown[] = [];
    w.__定过 = 定过;
    w.__看别人 = !!样.看别人;
    w.__取 = () => ({ ok: true, 行: 现 });
    if (样.能定 !== false) w.__定 = async (p: string, v: string, ok: boolean, note?: string) => {
      定过.push([p, v, ok, note ?? null]);
      await new Promise((r) => setTimeout(r, 200));
      if (样.错) return { ok: false, error: 样.错 };
      现 = 现.map((r) => (r.来访Id === v ? { ...r, 确认: { ok, note: note ?? null }, 要市场管理确认: false, 该给: ok ? r.该给 : null } : r));
      return { ok: true };
    };
  }, { 样, 行们: 样.行们 ?? [协()] });
  await page.addScriptTag({ content: bundle });
  await page.getByRole("button", { name: "渠道归属" }).click();
  await page.locator("[data-credit-row]").first().waitFor();
  return page;
}
const 钮 = (page: Page, 名: "算" | "不算" | "改" | "确定") => page.locator("[data-credit-row]").getByRole("button", { name: new RegExp(`^${名.split("").join("\\s?")}$`) });
const 定过 = (page: Page) => page.evaluate(() => (window as unknown as { __定过: unknown[] }).__定过);

it("协助奖定了算：去掉待确认、写已算；点改能改成不算，原因必填", async () => {
  const page = await 打开定();
  await 钮(page, "算").click();
  await page.getByText("已算", { exact: true }).waitFor();
  expect((await 行字(page))[0]).not.toContain("确认");
  expect(await 钮(page, "不算").count()).toBe(0);
  await 钮(page, "改").click();
  await 钮(page, "不算").click();
  const 框 = page.getByRole("textbox", { name: "不算的原因" });
  expect(await 钮(page, "确定").isDisabled()).toBe(true);
  await 框.fill("   ");
  expect(await 钮(page, "确定").isDisabled()).toBe(true);
  expect(await 框.getAttribute("maxlength")).toBe("200");
  await 框.fill("同一个人打的");
  await 钮(page, "确定").click();
  await page.getByText("不算：同一个人打的").waitFor();
  expect((await 行字(page))[0]).not.toContain("该给");
  await 钮(page, "改").click();
  await 钮(page, "算").click();
  await page.getByText("已算", { exact: true }).waitFor();
  expect(await 定过(page)).toEqual([["p1", "v1", true, null], ["p1", "v1", false, "同一个人打的"], ["p1", "v1", true, null]]);
  await page.close();
}, 30_000);

it("不能定的人、切换视图、看不到客户的行：没有钮；定过的结果照写，看不到的不露", async () => {
  for (const 样 of [{ 能定: false }, { 看别人: true }]) {
    const page = await 打开定({ ...样, 行们: [协(), 协({ ok: false, note: "重复" }, { 键: "2", 来访Id: "v2" })] });
    const 字 = await 行字(page);
    expect(字[0]).toContain("待市场管理确认");
    expect(字[1]).toContain("不算：重复");
    expect(await page.locator("[data-credit-row] button").count()).toBe(0);
    await page.close();
  }
  const page = await 打开定({ 行们: [协(null, { customerId: null, 客户名: null, 项目名: null, 项目Id: null, 来访Id: null }), 行(2)] });
  expect(await page.locator("[data-credit-row] button").count()).toBe(0);
  expect((await 行字(page)).join()).not.toContain("不算");
  await page.close();
}, 30_000);

it("协助奖动作报错：写出那句话，行不变", async () => {
  const page = await 打开定({ 错: "名单上没有这条协助奖，刷新看看" });
  await 钮(page, "算").click();
  await page.locator("[data-credit-row]").getByRole("alert").getByText("名单上没有这条协助奖，刷新看看").waitFor();
  expect((await 行字(page))[0]).toContain("待市场管理确认");
  expect(await 钮(page, "算").count()).toBe(1);
  await page.close();
}, 30_000);

it("协助奖 390 宽：钮和原因框不横滚", async () => {
  const page = await 打开定({}, 390);
  await 钮(page, "不算").click();
  await page.getByRole("textbox", { name: "不算的原因" }).fill("很长的原因".repeat(40));
  await 钮(page, "确定").click({ trial: true });
  expect(await page.locator(".ant-drawer-body").evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
  await page.close();
}, 30_000);

it("导出：只交筛后的全部行（跨页也在），表里看不到的客户只写那句话、没填的金额空着、= 开头不当公式", async () => {
  const 们 = [...Array.from({ length: 60 }, (_, i) => 行(i + 1)), 行(61, { 种类: "小额奖", customerId: null, 客户名: null, 项目名: null, 金额: null }), 行(62, { 种类: "小额奖", 客户名: "=1+1", 金额: [] })];
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.setDefaultTimeout(5000);
  await page.route("http://credit.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://credit.test/channels");
  await page.evaluate((x) => {
    const w = window as unknown as { __取: () => unknown; __导: (k: string[]) => unknown; __键: string[][] };
    w.__键 = [];
    w.__取 = () => ({ ok: true, 行: x });
    w.__导 = (k) => { w.__键.push(k); return { ok: true, 行: x.filter((r) => k.includes(r.键)), 没了: w.__键.length === 2 ? 3 : 0 }; };
  }, 们);
  await page.addScriptTag({ content: bundle });
  await page.getByRole("button", { name: "渠道归属" }).click();
  const 导一次 = async () => {
    const [d] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: /导\s*出/ }).click()]);
    return 读xlsx(readFileSync(await d.path()));
  };
  await 导一次();
  await 选到(page, page.locator(".chan-credit-kind"), "小额奖");
  const 表 = await 导一次();
  const 键 = await page.evaluate(() => (window as unknown as { __键: string[][] }).__键);
  expect(键.map((k) => k.length)).toEqual([62, 2]);
  await page.getByText("另有 3 行名单上已经变了").waitFor();
  const 格 = 表;
  expect(格[1].slice(0, 3)).toEqual(["小额奖", "你看不到这位客户", ""]);
  expect(格[2][1]).toBe("=1+1"); // 当公式读的话这里是空的
  expect(格[2][5] ?? "").toBe("");
  await page.close();
}, 30_000);

it("导出：名单空没有钮；看别人时钮灰着", async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.setDefaultTimeout(5000);
  await page.route("http://credit.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  for (const [行们, 看别人, 几个] of [[[], false, 0], [[行(1)], true, 1]] as const) {
    await page.goto("http://credit.test/channels");
    await page.evaluate(([x, 看]) => Object.assign(window, { __取: () => ({ ok: true, 行: x }), __导: () => ({ ok: true, 行: x }), __看别人: 看 }), [行们, 看别人] as const);
    await page.addScriptTag({ content: bundle });
    await page.getByRole("button", { name: "渠道归属" }).click();
    await (几个 ? page.locator("[data-credit-row]").first() : page.getByText("还没有")).waitFor();
    const 钮 = page.getByRole("button", { name: /导\s*出/ });
    expect(await 钮.count()).toBe(几个);
    if (几个) expect(await 钮.isDisabled()).toBe(true);
  }
  await page.close();
}, 30_000);
