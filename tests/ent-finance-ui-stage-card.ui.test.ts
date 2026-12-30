/**
 * 项目页「付款阶段」卡（界面-04）：动作换成假件，在真浏览器里看 390 宽不横滚、手机确认钮够高、服务端话原样显示、填过的不清。
 * 数据都是编的；对不对由 ent-finance-ui-stage.test.ts 在服务端核。
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 读全局样式 } from "./css-read";
import { readFileSync } from "node:fs";

let browser: Browser, bundle: string;
const 假件: Plugin = { name: "stub", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({push(){},refresh(){return window.__刷?.()??new Promise((r)=>setTimeout(r,80))}});export const usePathname=()=>'/';export const useSearchParams=()=>new URLSearchParams();");
  stub(/stage-actions$/, "export const 存付款阶段Action=async(...a)=>{(window.__调||=[]).push(['存',...a]);if(window.__存成)return {ok:true};return {ok:false,error:'各段合计 800 CNY，应收 1,000 CNY，还差 200 CNY'}};export const 改冲抵Action=async()=>window.__回??{ok:true};");
  stub(/surplus-actions$/, "export const 转抵多收=async()=>window.__回??{ok:true};");
  stub(/refund-actions$/, "export const 发起退款Action=async(...a)=>{(window.__调||=[]).push(['退',...a]);return window.__回??{ok:true}};export const 确认退款=async()=>({ok:true});export const 作废退款单=确认退款,撤销退款确认=确认退款,退回退款Action=确认退款,撤回退款Action=确认退款,确认取消Action=确认退款,改留下金额Action=确认退款;");
  b.onLoad({ filter: /\.css$/ }, () => ({ contents: "", loader: "js" }));
  b.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({ contents: a.pluginData as string, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  const 入口 = `import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';import C from '@/packs/finance/ui/projects/id/finance/StageCard';import R from '@/packs/finance/ui/projects/id/finance/RefundCard';import {我Provider} from '@/lib/me-client';
  const 根=createRoot(document.getElementById('root'));const 画=()=>根.render(<App><我Provider value={{id:'u1',name:'甲'}}><C projectId="p1" 数据={window.__数}/>{window.__退 && <R projectId="p1" 数据={window.__退}/>}</我Provider></App>);window.__画=画;画();`;
  bundle = (await build({ stdin: { contents: 入口, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [假件], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 段 = (id: string, name: string, amount: number, percent: number) => ({ id, name, amount, percent, currency: "CNY", part: null, triggerEvent: "发货", days: 30, dayKind: "工作日", dueDate: "2000-01-01", 手填日: false, retention: true, beforeShip: true, 已冲: 100, 到账: "部分", 开票: "部分开" });
const 可退 = [{ paymentId: "r", 到账日: "2000-01-01", 到账额: 1000, 付款方: null, currency: "CNY", max: 200, 转抵: false }];
const 退卡 = { 退款们: [{ id: "t", kind: "退多付", amount: 123456789.12, currency: "CNY", reason: "编造很长很长很长很长很长很长很长很长的退款原因", status: "待确认", returnReason: null, 到账日: "2000-01-01", 能确认: true, 能作废: true, 能退回: true, 能撤回: false, 能撤销: false }], 能登记: true, 可退, 缺: null, 变更们: [], 取消: null };
const 数 = { 旧开票: null, 退款: { 可退, 变更们: [] }, 版: "v", 能改: true, 能冲: true, 能选多收: true, 要原因: true, 老单: false, 段们: [段("a", "编造很长很长很长很长的预付款段名称", 123456789.12, 30), 段("b", "尾款", 700, 70)], 币们: [{ 币种: "CNY", 多收: { 金额: 200, 话: "多收，待财务处理" } }], 追加款欠: [], 提示: null, 不自动判: null, 回款: [{ id: "r", 日: "2000-01-01", amount: 300, currency: "CNY", part: null, 冲: [{ stageId: "a", amount: 300 }] }] };
const 图 = path.join(process.env.HOME!, "CRM/wt/scratch/财务界面-04");

const 图2 = path.join(process.env.HOME!, "CRM/wt/scratch/财务界面-04加05");
const 页 = async (x: object = 数, 退: object | null = null): Promise<Page> => {
  const p = await browser.newPage({ viewport: { width: 390, height: 844 } });
  p.setDefaultTimeout(5000);
  await p.route("http://t.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><meta name='viewport' content='width=device-width'><div id='root'></div>" }));
  await p.goto("http://t.test/x");
  await p.addStyleTag({ content: 读全局样式() + ["StageCard", "RefundCard", "finance"].map((n) => readFileSync(`src/packs/finance/ui/projects/id/finance/${n}.css`, "utf8")).join("") });
  await p.evaluate(([v, r]) => { Object.assign(window, { __数: v, __退: r }); }, [x, 退] as const);
  await p.addScriptTag({ content: bundle });
  await p.getByTestId("stage-card").waitFor();
  return p;
};
const 不横滚 = async (p: Page) => expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
const 够高 = async (p: Page, 名: string) => expect((await p.getByRole("button", { name: 名, exact: true }).first().boundingBox())!.height).toBeGreaterThanOrEqual(44);
const 名 = (s: string) => new RegExp(`^${s.split("").join("\\s?")}$`);

const 左到右 = (l: import("playwright").Locator) => l.locator(".ant-btn").evaluateAll((els) => els.map((e) => ({ r: e.getBoundingClientRect(), 字: e.textContent!.replace(/\s/g, "") })).sort((a, b) => a.r.top - b.r.top || a.r.left - b.r.left).map((x) => x.字));

describe("钮序", () => {
  it("次钮在左、主钮在右：改阶段和改冲抵", async () => {
    const p = await 页();
    await p.getByRole("button", { name: 名("编辑") }).click();
    expect(await 左到右(p.getByTestId("stage-form").locator(".stg-acts").last())).toEqual(["取消", "保存"]);
    await p.getByRole("button", { name: 名("取消") }).click();
    await p.getByRole("button", { name: "改冲抵" }).click();
    expect(await 左到右(p.getByTestId("alloc-form").locator(".stg-acts"))).toEqual(["取消", "交回自动冲", "保存"]);
    await p.close();
  });
});

describe("付款阶段卡 390 宽", () => {
  it("1366 宽截图", async () => {
    const p = await 页();
    await p.setViewportSize({ width: 1366, height: 900 });
    await p.screenshot({ path: `${图}/看-1366.png`, fullPage: true });
    await p.getByRole("button", { name: 名("编辑") }).click();
    await p.screenshot({ path: `${图}/改-1366.png`, fullPage: true });
    await p.close();
  });
  it("看、改、改冲抵都不横滚，确认钮够高；服务端话原样、填过的不清", async () => {
    const p = await 页();
    await 不横滚(p);
    for (const n of ["改冲抵", "转去抵原来的"]) await 够高(p, n);
    // 段名再长，金额、到没到、开没开一个字不截；应收日整个看得到
    for (const 话 of ["123,456,789.12", "部分到账", "部分开票"]) {
      const 格 = p.getByTestId("stage-head").first().locator(".stg-fact", { hasText: 话 });
      expect(await 格.evaluate((e) => { const r = e.getBoundingClientRect(), 卡 = e.closest(".ant-card-body")!.getBoundingClientRect(); return e.scrollWidth <= e.clientWidth + 1 && r.right <= 卡.right && r.width > 0; })).toBe(true);
    }
    expect(await p.getByText("应收 2000-01-01").first().evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
    await p.getByRole("button", { name: 名("退款") }).click();
    expect(await p.evaluate(() => (window as unknown as { __调?: unknown[] }).__调 ?? [])).toEqual([]);
    await p.getByLabel("退款原因").fill("编造原因");
    await p.getByLabel("退款金额").fill("200");
    await 够高(p, "登记退款");
    await p.screenshot({ path: `${图}/退款框-390.png`, fullPage: true });
    await p.getByRole("button", { name: "登记退款" }).click();
    expect(await p.evaluate(() => (window as unknown as { __调: unknown[] }).__调)).toEqual([["退", "p1", { paymentId: "r", amount: 200, currency: "CNY", reason: "编造原因", contractChangeId: null }]]);
    await p.screenshot({ path: `${图}/看-390.png`, fullPage: true });
    await p.getByRole("button", { name: "改冲抵" }).click();
    await 不横滚(p);
    expect((await p.getByRole("button", { name: 名("保存") }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await p.getByRole("button", { name: 名("取消") }).click();
    await p.getByRole("button", { name: 名("编辑") }).click();
    await p.getByLabel("第 2 段名称").fill("改过的尾款");
    expect(await p.getByLabel("改应收日原因").count()).toBe(0);
    expect(await p.getByLabel("第 2 段应收日").getAttribute("type")).not.toBe("date");
    await p.getByLabel("第 2 段应收日").fill("2000-02-01");
    await p.getByLabel("第 2 段应收日").press("Enter");
    expect(await p.getByLabel("第 2 段应收日").inputValue()).toBe("2000-02-01");
    await p.getByLabel("改应收日原因").fill("编造原因");
    await p.getByRole("button", { name: 名("保存") }).click();
    expect(await p.getByRole("alert").textContent()).toBe("各段合计 800 CNY，应收 1,000 CNY，还差 200 CNY");
    expect(await p.getByLabel("第 2 段名称").inputValue()).toBe("改过的尾款");
    await expect.poll(() => p.getByTestId("stage-form").locator("input:disabled, textarea:disabled").count()).toBe(0); // 没存成就能改
    await 不横滚(p);
    expect((await p.getByRole("button", { name: 名("保存") }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await p.screenshot({ path: `${图}/改-390.png`, fullPage: true });
    await p.close();
  });
  it("两张卡挨着：390、1366 不横滚、钮够高；没有可退的不给退款钮；旧登记一行", async () => {
    const p = await 页({ ...数, 退款: null, 旧开票: { 金额: 400, 币种: "CNY" }, 段们: 数.段们.map((s) => ({ ...s, 开票: null })) });
    expect(await p.getByRole("button", { name: 名("退款") }).count()).toBe(0);
    expect(await p.getByTestId("stage-old-invoice").textContent()).toContain("没有发票明细");
    expect(await p.getByTestId("stage-card").textContent()).not.toMatch(/没开票|开票 —|部分开票/);
    await p.close();
    const q = await 页(数, 退卡);
    await 不横滚(q);
    expect((await q.getByRole("button", { name: 名("退款") }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
    for (const n of ["登记退款", "转去抵原来的"]) await 够高(q, n);
    await q.screenshot({ path: `${图2}/两卡-390.png`, fullPage: true });
    await q.setViewportSize({ width: 1366, height: 900 });
    expect(await q.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1366);
    await q.screenshot({ path: `${图2}/两卡-1366.png`, fullPage: true });
    await q.close();
  });
  it("登记退款成了、新样子还没回来：钮一直转、再点不发第二次；回来才收框", async () => {
    const p = await 页();
    await p.getByRole("button", { name: 名("退款") }).click();
    await p.getByLabel("退款原因").fill("编造原因");
    await p.getByLabel("退款金额").fill("200");
    await p.evaluate(() => { const w = window as unknown as { __刷: () => Promise<void>; __放: () => void }; w.__刷 = () => new Promise((r) => { w.__放 = r; }); });
    await p.getByTestId("refund-form").getByRole("button", { name: /登记退款/ }).click();
    await p.waitForFunction(() => !!(window as unknown as { __放?: unknown }).__放);
    const 转着 = () => p.getByTestId("refund-form").getByRole("button", { name: /登记退款/ }).evaluate((el) => el.classList.contains("ant-btn-loading"));
    expect(await 转着()).toBe(true);
    await p.getByTestId("refund-form").getByRole("button", { name: /登记退款/ }).click({ force: true });
    expect(await p.evaluate(() => (window as unknown as { __调?: unknown[] }).__调?.length ?? 0)).toBe(1);
    await p.evaluate(() => (window as unknown as { __放: () => void }).__放());
    await expect.poll(() => p.getByTestId("refund-form").count()).toBe(0);
    await p.close();
  });
  // 保存成了、刷新还没回来：框不收（收了马上再开就是旧数）
  const 存着 = async (p: Page, 开: string | RegExp, 框: string) => {
    await p.evaluate(() => { const w = window as unknown as { __回: object; __存成: boolean; __刷: () => Promise<void>; __放: () => void }; w.__回 = { ok: true }; w.__存成 = true; w.__刷 = () => new Promise((r) => { w.__放 = r; }); });
    await p.getByRole("button", { name: 开 }).click();
    await p.getByTestId(框).getByRole("button", { name: 名("保存") }).click();
    await p.waitForFunction(() => !!(window as unknown as { __放?: unknown }).__放);
    await p.waitForTimeout(200);
    expect(await p.getByTestId(框).count()).toBe(1);
    expect(await p.getByTestId(框).getByRole("button", { name: 名("取消") }).isDisabled()).toBe(true);
    // 等新数这几秒改了也存不进去：格子和增删行的钮都锁住，保存钮照旧转圈（T-1367）
    expect(await 能改的(p, 框)).toEqual([]);
    for (const n of ["删掉", "加一段"]) for (const 钮 of await p.getByTestId(框).getByRole("button", { name: 名(n) }).all()) expect(await 钮.isDisabled()).toBe(true);
    expect(await p.getByTestId(框).getByRole("button", { name: /保\s?存$/ }).evaluate((el) => el.classList.contains("ant-btn-loading"))).toBe(true);
  };
  const 能改的 = (p: Page, 框: string) => p.getByTestId(框).locator("input, textarea").evaluateAll((els) => (els as HTMLInputElement[]).filter((e) => !e.disabled).map((e) => e.getAttribute("aria-label") ?? e.type));
  for (const [话, 开, 框] of [["改冲抵", "改冲抵", "alloc-form"], ["付款阶段", 名("编辑"), "stage-form"]] as const) {
    it(`${话}保存：新数回来才收框`, async () => {
      const p = await 页();
      await 存着(p, 开, 框);
      await p.evaluate(() => (window as unknown as { __放: () => void }).__放());
      await expect.poll(() => p.getByTestId(框).count()).toBe(0);
      expect(await p.getByText("请刷新页面").count()).toBe(0);
      await p.close();
    });
    it(`${话}保存：刷新一直不回来，超时收框并提示刷新`, async () => {
      const p = await 页();
      await p.clock.install({ time: 0 });
      await 存着(p, 开, 框);
      await p.clock.fastForward(30_000);
      await expect.poll(() => p.getByTestId(框).count()).toBe(0);
      expect(await p.getByText("请刷新页面").count()).toBe(1);
      await p.close();
    });
  }
  // 被拒后照样刷新；刷回来的新数里多收和那笔回款都没了，框和原话得留着（T-1300）
  const 被拒 = (p: Page, 话: string) => p.evaluate(([话, 新]) => {
    const w = window as unknown as { __回: object; __数: object; __画: () => void; __刷: () => void; __刷过?: true };
    w.__回 = { ok: false, error: 话 };
    w.__刷 = () => { w.__数 = 新 as object; w.__画(); w.__刷过 = true; };
  }, [话, { ...数, 退款: null, 币们: [{ 币种: "CNY", 多收: null }], 回款: [] }] as const);
  const 留着 = async (p: Page, 话: string) => {
    await p.waitForFunction(() => !!(window as unknown as { __刷过?: true }).__刷过);
    await expect.poll(() => p.getByText("待财务处理", { exact: false }).count()).toBe(0); // 新数已经画上
    expect(await p.getByRole("alert").textContent()).toBe(话);
  };
  it("退款框被拒：框和原话不跟着刷新消失", async () => {
    const p = await 页();
    await p.getByRole("button", { name: 名("退款") }).click();
    await p.getByLabel("退款原因").fill("编造原因");
    await p.getByLabel("退款金额").fill("200");
    await 被拒(p, "编造的拒绝话");
    await p.getByRole("button", { name: "登记退款" }).click();
    await 留着(p, "编造的拒绝话");
    expect(await p.getByLabel("退款原因").inputValue()).toBe("编造原因");
    await p.getByRole("button", { name: 名("返回") }).click();
    await expect.poll(() => p.getByTestId("stage-surplus").getByTestId("refund-form").count()).toBe(0);
    await p.close();
  });
  it("转去抵原来的被拒：原话不跟着多收消失", async () => {
    const p = await 页();
    await 被拒(p, "编造的拒绝话");
    await p.getByRole("button", { name: "转去抵原来的" }).click();
    await 留着(p, "编造的拒绝话");
    await p.close();
  });
  it("改冲抵框被拒：那笔回款从新数里没了，框和原话也留着", async () => {
    const p = await 页();
    await p.getByRole("button", { name: "改冲抵" }).click();
    await 被拒(p, "编造的拒绝话");
    await p.getByRole("button", { name: 名("保存") }).click();
    await 留着(p, "编造的拒绝话");
    expect(await p.getByTestId("alloc-form").count()).toBe(1);
    expect(await p.getByTestId("alloc-form").locator("input:disabled").count()).toBe(0); // 没存成立刻能改
    await p.getByRole("button", { name: 名("取消") }).click();
    await expect.poll(() => p.getByTestId("alloc-form").count()).toBe(0);
    await p.close();
  });
  it("老单没有阶段：一句话加一颗补", async () => {
    const p = await 页({ ...数, 老单: true, 段们: [], 币们: [], 回款: [] });
    expect(await p.getByText("没有付款阶段，补录后才提醒").count()).toBe(1);
    await 够高(p, "补付款阶段");
    await p.close();
  });
});

describe("合同已付足的话（T-1440）", () => {
  const 多 = (还多: boolean) => ({ ...数, 币们: [{ 币种: "CNY", 多收: { 金额: 200, 折算: null }, 合同付足: { 额: 100, 还多 } }] });
  it("多收行和退款卡都写一句，登记框顶上写要退再登记，按钮照常能点", async () => {
    const 合同付足 = { CNY: { 额: 100, 还多: false } };
    const p = await 页({ ...多(false), 退款: { 可退, 变更们: [], 合同付足 } }, { ...退卡, 能登记: true, 可退, 合同付足 });
    expect(await p.getByText("合同已付足，不是客户多付", { exact: true }).count()).toBe(2);
    await p.getByTestId("stage-surplus").getByRole("button", { name: /退\s*款/ }).click();
    await p.getByTestId("stage-refund").getByText("合同已付足，不是客户多付，确定要退再登记").waitFor();
    await p.locator(".rf-acts button:not(.ant-btn-primary)", { hasText: "登记退款" }).click();
    expect(await p.getByText("合同已付足，不是客户多付，确定要退再登记").count()).toBe(2);
    await p.close();
  });
  it("付得比合同还多：写明其中多少是合同付足", async () => {
    const p = await 页(多(true));
    await p.getByTestId("stage-surplus").getByText(/其中 .*100.* 是合同已付足，不是客户多付/).waitFor();
    await p.close();
  });
  it("没付足：不写", async () => {
    const p = await 页({ ...数, 币们: [{ 币种: "CNY", 多收: { 金额: 200, 折算: null } }] });
    await p.getByTestId("stage-surplus").waitFor();
    expect(await p.getByText(/合同已付足/).count()).toBe(0);
    await p.close();
  });
});
