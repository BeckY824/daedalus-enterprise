/**
 * 项目页「退款」卡在真浏览器里量（T-1056）：390 宽不横滚、确认钮和登记框的钮高 ≥44、原因很长时仍点得到。
 * 动作换成记录调用的假件，数据都是编的。CRM_SHOT_DIR 有值时顺手存图。
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { readFileSync } from "node:fs";
import { chromium, type Browser, type Page } from "playwright";
import { 读全局样式 } from "./css-read";

let browser: Browser, bundle: string;
const 动作 = ["确认退款", "作废退款单", "撤销退款确认", "发起退款Action", "退回退款Action", "撤回退款Action", "确认取消Action", "改留下金额Action"];
const 假件: Plugin = { name: "stub", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({push(){},refresh(){return window.__刷?.()??new Promise((r)=>setTimeout(r,80))}});export const usePathname=()=>'/';export const useSearchParams=()=>new URLSearchParams();");
  stub(/refund-actions$/, 动作.map((n) => `export const ${n}=async(...a)=>{(window.__调||=[]).push('${n}');(window.__参||=[]).push(a);return window.__回?.shift()??{ok:true}};`).join(""));
  b.onLoad({ filter: /\.css$/ }, () => ({ contents: "", loader: "js" }));
  b.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({ contents: a.pluginData as string, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  const 入口 = `import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';import C from '@/packs/finance/ui/projects/id/finance/RefundCard';import {我Provider} from '@/lib/me-client';
  createRoot(document.getElementById('root')).render(<App><我Provider value={{id:'u1',name:'甲'}}><C projectId="p1" 数据={window.__数}/></我Provider></App>);`;
  bundle = (await build({ stdin: { contents: 入口, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [假件], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 长 = "编造的很长的退款原因".repeat(8);
const 条 = (id: string, 补: object = {}) => ({ id, kind: "退多付", amount: 1234567.89, currency: "CNY", reason: 长, status: "待确认", returnReason: null, 到账日: "2000-01-01", 能确认: true, 能作废: true, 能退回: true, 能撤回: true, 能撤销: false, ...补 });
const 数 = (补: object = {}) => ({ 退款们: [条("r1"), 条("r2", { status: "已退回", returnReason: 长, 能确认: false, 能作废: false, 能退回: false, 能撤回: false }), 条("r3")], 能登记: true, 可退: [{ paymentId: "m1", 到账日: "2000-01-01", 到账额: 2345678.9, 付款方: "编造很长很长很长的付款方有限公司", currency: "CNY", max: 1234567.89, 转抵: false }], 缺: null, 变更们: [], 取消: { 已核: false, 留下: null, 币: "CNY", 能确认: true, 能改: false }, ...补 });

const 页 = async (数据: object, 宽: number): Promise<Page> => {
  const p = await browser.newPage({ viewport: { width: 宽, height: 844 } });
  p.setDefaultTimeout(5000);
  await p.route("http://t.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><div id='root' style='padding:12px'></div>" }));
  await p.goto("http://t.test/x");
  await p.addStyleTag({ content: 读全局样式() + readFileSync("src/packs/finance/ui/projects/id/finance/finance.css", "utf8") + readFileSync("src/packs/finance/ui/projects/id/finance/RefundCard.css", "utf8") });
  await p.evaluate((x) => { (window as unknown as { __数: unknown }).__数 = x; }, 数据);
  await p.addScriptTag({ content: bundle });
  await p.getByTestId("refund-card").waitFor();
  return p;
};
const 存图 = async (p: Page, 名: string) => { if (process.env.CRM_SHOT_DIR) await p.screenshot({ path: path.join(process.env.CRM_SHOT_DIR, `T-1056-退款卡-${名}.png`), fullPage: true }); };
const 不横滚 = async (p: Page) => expect(await p.evaluate(() => {
  const 卡 = document.querySelector('[data-testid="refund-card"] .ant-card-body')!;
  return [document.documentElement.scrollWidth - innerWidth, 卡.scrollWidth - 卡.clientWidth];
})).toEqual([0, 0]);
const 钮都够高 = async (p: Page, 选: string) => {
  const 高 = await p.locator(选).evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
  expect(高.length).toBeGreaterThan(0);
  for (const h of 高) expect(h).toBeGreaterThanOrEqual(44);
};
const 调 = (p: Page) => p.evaluate(() => (window as unknown as { __调?: string[] }).__调 ?? []);

const 左到右 = (l: import("playwright").Locator) => l.locator(".ant-btn").evaluateAll((els) => els.map((e) => ({ r: e.getBoundingClientRect(), 字: e.textContent!.replace(/\s/g, "") })).sort((a, b) => a.r.top - b.r.top || a.r.left - b.r.left).map((x) => x.字));

describe("状态字", () => {
  it("财务作废的写「已作废」带原因，自己撤回的写「已撤回」（T-1530）", async () => {
    const 收 = { status: "已撤回", 能确认: false, 能作废: false, 能退回: false, 能撤回: false };
    const p = await 页(数({ 退款们: [条("r1", { ...收, returnReason: "编造：金额填错" }), 条("r2", 收)] }), 1280);
    const 行 = await p.getByTestId("refund-card").innerText();
    expect(行.match(/已作废/g)).toHaveLength(1);
    expect(行).toContain("作废原因：编造：金额填错");
    expect(行.match(/已撤回/g)).toHaveLength(1);
    await p.close();
  });
});

describe("钮序", () => {
  it("次钮在左、主钮在右：单行操作、原因框、确认取消框、登记框", async () => {
    const p = await 页(数({ 退款们: [条("r1")] }), 1280);
    const 行 = p.locator(".rf-acts").filter({ has: p.getByRole("button", { name: /^作\s?废$/ }) });
    expect(await 左到右(行)).toEqual(["退回", "作废", "撤回", "附一句", expect.stringMatching(/^确认退款/)]);
    await 行.getByRole("button", { name: /^作\s?废$/ }).click();
    expect(await 左到右(p.locator(".rf-acts").filter({ has: p.getByRole("button", { name: /^返\s?回$/ }) }))).toEqual(["返回", "作废"]);
    await p.getByRole("button", { name: /^返\s?回$/ }).click();
    await p.getByRole("button", { name: "确认取消" }).click();
    expect(await 左到右(p.getByTestId("refund-form").locator(".rf-acts"))).toEqual(["返回", "确认取消"]);
    await p.close();
    const q = await 页(数({ 取消: null }), 1280);
    await q.getByRole("button", { name: "登记退款" }).click();
    expect(await 左到右(q.getByTestId("refund-form").locator(".rf-acts"))).toEqual(["返回", "登记退款"]);
    await q.close();
  });
});

describe("390 宽", () => {
  it("不横滚、卡上的钮 ≥44、长原因时确认点得到", async () => {
    const p = await 页(数(), 390);
    await 不横滚(p);
    await 钮都够高(p, ".rf-acts .ant-btn");
    await 存图(p, "390");
    await p.getByRole("button", { name: /^确认退款/ }).last().click();
    await expect.poll(() => 调(p)).toEqual(["确认退款"]);
    await p.close();
  });
  it("登记退款框和确认取消框的钮 ≥44、点得到", async () => {
    const p = await 页(数({ 取消: null }), 390);
    await p.getByRole("button", { name: "登记退款" }).click();
    await 钮都够高(p, '[data-testid="refund-form"] .ant-btn');
    await 不横滚(p);
    await 存图(p, "390-登记框");
    await p.close();
    const q = await 页(数(), 390);
    await q.getByRole("button", { name: "确认取消" }).click();
    await 钮都够高(q, '[data-testid="refund-form"] .ant-btn');
    await q.getByTestId("refund-form").getByRole("button", { name: "确认取消" }).click();
    await expect.poll(() => 调(q)).toEqual(["确认取消Action"]);
    await q.close();
  });
  it("同一天几笔、可退一样：选项带到账金额和付款方，分得开，390 不横滚", async () => {
    const 笔 = (paymentId: string, 到账额: number, 付款方: string | null) => ({ paymentId, 到账日: "2000-01-01", 到账额, 付款方, currency: "CNY", max: 500, 转抵: false });
    const p = await 页(数({ 退款们: [], 可退: [笔("m1", 5000, "编造甲公司"), 笔("m2", 1000, "编造甲公司"), 笔("m3", 1000, null)], 取消: null }), 390);
    await p.getByTestId("refund-card").getByRole("button", { name: /退款/ }).first().click();
    await p.getByRole("combobox", { name: "退哪笔到账" }).click();
    const 项 = p.locator(".ant-select-item-option-content");
    await expect.poll(() => 项.count()).toBe(3);
    const 字 = await 项.allInnerTexts();
    expect(new Set(字).size).toBe(3);
    expect(字[0]).toContain("5,000");
    for (const x of 字) expect(x, "可退放最前，手机上截断也看得到").toMatch(/^可退 .*500/);
    await 不横滚(p);
    await 存图(p, "390-选哪笔");
    await p.close();
  });
  it("有到账没多收：一行短字、没有按钮", async () => {
    const p = await 页(数({ 退款们: [], 可退: [], 取消: null }), 390);
    const 卡 = p.getByTestId("refund-card");
    expect(await 卡.innerText()).toContain("现在没有多收，不用退");
    expect(await 卡.locator("button").count()).toBe(0);
    await 存图(p, "390-没多收");
    await p.close();
  });
});

describe("1366 宽", () => {
  it("不横滚", async () => {
    const p = await 页(数(), 1366);
    await 不横滚(p);
    await 存图(p, "1366");
    await p.close();
  });
});

describe("改留下金额", () => {
  it("本来没约定、空着保存 = 没改：直接收框、不写库、不报错", async () => {
    const p = await 页(数({ 退款们: [], 取消: { 已核: true, 留下: null, 币: "CNY", 能确认: false, 能改: true } }), 1280);
    await p.getByRole("button", { name: "改留下金额" }).click();
    await p.getByTestId("refund-form").getByRole("button", { name: /保\s*存/ }).click();
    await expect.poll(() => p.getByTestId("refund-form").count()).toBe(0);
    expect(await 调(p)).toEqual([]);
    expect(await p.getByRole("alert").count()).toBe(0);
    await p.close();
  });
});

describe("点完等新样子", () => {
  it("登记退款成了、新样子还没回来：钮一直转、再点不发第二次；回来才收框", async () => {
    const p = await 页(数({ 取消: null }), 1280);
    await p.getByRole("button", { name: "登记退款" }).click();
    await p.getByLabel("退款原因").fill("编造原因");
    await p.getByLabel("退款金额").fill("200");
    await p.evaluate(() => { const w = window as unknown as { __刷: () => Promise<void>; __放: () => void }; w.__刷 = () => new Promise((r) => { w.__放 = r; }); });
    await p.getByTestId("refund-form").getByRole("button", { name: /登记退款/ }).click();
    await p.waitForFunction(() => !!(window as unknown as { __放?: unknown }).__放);
    const 转着 = () => p.getByTestId("refund-form").getByRole("button", { name: /登记退款/ }).evaluate((el) => el.classList.contains("ant-btn-loading"));
    expect(await 转着()).toBe(true);
    await p.getByTestId("refund-form").getByRole("button", { name: /登记退款/ }).click({ force: true });
    expect(await 调(p).then((x) => x.length)).toBe(1);
    await p.evaluate(() => (window as unknown as { __放: () => void }).__放());
    await expect.poll(() => p.getByTestId("refund-form").count()).toBe(0);
    await p.close();
  });
});

describe("同款退款（T-1310）", () => {
  it.each([["照记", 2], ["不记了", 1]] as const)("弹框点「%s」", async (钮, 次) => {
    const p = await 页(数({ 取消: null, 退款们: [] }), 390);
    await p.evaluate(() => { (window as unknown as { __回: object[] }).__回 = [{ ok: false, error: "同款", 同款: { ids: ["r9"], 笔: ["甲 登记的那一张"] } }]; });
    await p.getByRole("button", { name: "登记退款" }).click();
    await p.getByLabel("退款金额").and(p.locator("input")).fill("100");
    await p.getByRole("textbox", { name: "退款原因" }).fill("多付");
    await p.getByRole("button", { name: "登记退款" }).click();
    await p.getByRole("button", { name: new RegExp(`^${钮.split("").join(" ?")}$`) }).click();
    await expect.poll(() => 调(p)).toHaveLength(次);
    if (次 === 2) expect(await p.evaluate(() => (window as unknown as { __参: [string, { 照记?: string[] }][] }).__参[1][1].照记)).toEqual(["r9"]);
    else await p.getByText("没有登记：这笔到账已经有同样金额的退款单在等，你选了不记").waitFor();
    await p.close();
  });
});

describe("取消后发票比留下的多（T-1526）", () => {
  const 取消 = (票?: { 张: number; 能去: boolean }) => 数({ 退款们: [], 取消: { 已核: true, 留下: 1000, 币: "CNY", 能确认: false, 能改: true, 票 } });
  const 句 = "有 2 张发票没作废，金额超过留下的钱，请财务作废或开红字";
  it("整句在卡上、390 宽能换行不横滚；看得到发票卡给链接", async () => {
    const p = await 页(取消({ 张: 2, 能去: true }), 390);
    expect(await p.getByTestId("refund-cancel-invoice").innerText()).toContain(句);
    await 不横滚(p);
    expect(await p.getByRole("button", { name: "去发票卡" }).count()).toBe(1);
    await p.close();
  });
  it("看不到发票卡只写数；没有超出的不出那句", async () => {
    const p = await 页(取消({ 张: 2, 能去: false }), 1280);
    expect((await p.getByTestId("refund-cancel-invoice").innerText()).trim()).toBe(句);
    expect(await p.getByRole("button", { name: "去发票卡" }).count()).toBe(0);
    await p.close();
    const q = await 页(取消(), 1280);
    expect(await q.getByTestId("refund-cancel-invoice").count()).toBe(0);
    await q.close();
  });
});
