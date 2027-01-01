/**
 * T-0670：话术库「打法」页签。真组件 + 真 antd，只桩服务端动作（记下调了什么、按 window 里给的回）。时刻是固定值。
 */
import { 选到 } from "./helpers/pick-option";
import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import { chromium, type Browser, type Page } from "playwright";
import { 导出名 } from "./helpers/action-stubs";

let browser: Browser, 包: string;
const 桩: Plugin = { name: "playbook-stub", setup(b) {
  b.onResolve({ filter: /^next\/(link|navigation)$/ }, (a) => ({ path: a.path, namespace: "stub" }));
  b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: "export default function L(){return null};export const useRouter=()=>({refresh(){},push(){},replace(){},prefetch(){}});export const usePathname=()=>'/x';export const useSearchParams=()=>new URLSearchParams()", loader: "js" }));
  b.onLoad({ filter: /[\\/]src[\\/].*\.tsx?$/ }, (a) => {
    const 源 = fs.readFileSync(a.path, "utf8");
    if (!/^\s*(\/\*[\s\S]*?\*\/\s*|\/\/[^\n]*\n\s*)*["']use server["']/.test(源)) return undefined;
    return { contents: 导出名(源).filter((n) => n !== "default").map((n) => `export const ${n}=(...a)=>window.__动作(${JSON.stringify(n)},a);`).join("\n"), loader: "js" };
  });
} };

beforeAll(async () => {
  包 = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';
    import Tab from '@/packs/coach/ui/script-library/PlaybookTab';import {切换视图Provider} from '@/components/ViewAsContext';
    window.__画=(p,看)=>createRoot(document.getElementById('root')).render(<ConfigProvider button={{autoInsertSpace:false}}><App><切换视图Provider value={看}><Tab {...p}/></切换视图Provider></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, logLevel: "silent",
  plugins: [桩] })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 时 = new Date(1e12).toISOString();
const 版 = (状态: string, 加: object = {}) => ({ id: "v1", 第几版: 1, 状态, 怎么判断: "先分清原因", 怎么说: "先问预算", 不许说: "不许贬低同行", 审人: null, 审于: null, 自己写的: false, 送审于: 时, 退回意见: null, ...加 });
const 条 = (版本: object[], 加: object = {}) => ({ id: "p1", 层: "教练", 标题: "嫌价格高", 业务线: null, 阶段: null, 信号: "客户说贵", 作者id: "c1", 作者: "编造教练", 生效版: null, 版本, ...加 });
type 设 = { 行?: object[]; 回?: Record<string, unknown>; 视图?: boolean; 宽?: number; 慢?: boolean; 参?: object };

async function 开({ 行 = [], 回 = {}, 视图 = false, 宽 = 1280, 慢 = false, 参 = {} }: 设) {
  const page = await browser.newPage({ viewport: { width: 宽, height: 800 } });
  page.setDefaultTimeout(5000);
  await page.route("http://pb.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><meta name='viewport' content='width=device-width'><style>body{margin:0}</style><div id='root'></div>" }));
  await page.goto("http://pb.test");
  await page.addStyleTag({ content: fs.readFileSync("src/packs/coach/ui/script-library/playbook.css", "utf8") });
  await page.addScriptTag({ content: 包 });
  await page.evaluate(([行, 回, 视图, 慢, 参]) => {
    const w = window as unknown as { __调: [string, unknown[]][]; __动作: unknown; __画: (p: object, v: unknown) => void };
    w.__调 = [];
    (window as unknown as { __读: number }).__读 = 0;
    w.__动作 = async (n: string, a: unknown[]) => {
      if (n === "列打法") { (window as unknown as { __读: number }).__读++; return { ok: true, 打法: 行 }; }
      w.__调.push([n, a]);
      if (慢) await new Promise((r) => setTimeout(r, 300));
      return (回 as Record<string, unknown>)[n] ?? { ok: true, id: "p1" };
    };
    w.__画({ 我: "c1", 能写行业: false, 能写教练: true, 能审: false, 销售: false, 跟谁: "", ...(参 as object) }, 视图);
  }, [行, 回, 视图, 慢, 参] as const);
  await page.getByTestId("pb-tab").waitFor();
  return page;
}
const 调了 = (p: Page) => p.evaluate(() => (window as unknown as { __调: [string, unknown[]][] }).__调);
const 点开 = async (p: Page) => { await p.getByTestId("pb-row").click(); await p.getByTestId("pb-detail").waitFor(); };
const 钮 = (p: Page, 名: string) => p.getByRole("button", { name: new RegExp(`(^|\\s)${名}$`) }); // 转圈图标退场前名字前头带 loading，慢机器上退得晚
async function 跑(设: 设, f: (p: Page) => Promise<void>) {
  const p = await 开(设);
  try { await f(p); } finally { await p.close(); }
}

it("一条都没有：说还没有打法，能写的人有「写一条」；不能写的没有", async () => {
  await 跑({}, async (p) => { await p.getByText("还没有打法").waitFor(); expect(await 钮(p, "写一条").count()).toBe(1); });
  await 跑({ 参: { 能写教练: false } }, async (p) => { await p.getByText("还没有打法").waitFor(); expect(await 钮(p, "写一条").count()).toBe(0); });
}, 30_000);

it("写：四格必填就地说；服务端点名哪格写在哪格下面，填的字不丢", async () => {
  await 跑({ 回: { 存打法草稿: { ok: false, error: "「怎么说」里有手机号，请删掉再存" } } }, async (p) => {
    await 钮(p, "写一条").click();
    await 钮(p, "存草稿").click();
    for (const k of ["标题", "信号", "怎么判断", "怎么说", "不许说"]) await p.getByTestId(`pb-err-${k}`).waitFor();
    expect(await 调了(p)).toEqual([]);
    for (const 名 of ["标题", "什么情况用", "怎么判断", "怎么说", "不许说"]) await p.getByRole("textbox", { name: 名, exact: true }).fill(`编造${名}`);
    await 钮(p, "存草稿").click();
    await p.getByTestId("pb-err-怎么说").getByText("手机号").waitFor();
    expect(await p.getByRole("textbox", { name: "怎么说", exact: true }).inputValue()).toBe("编造怎么说");
  });
}, 30_000);

it("没存就关滑出：问一句；没改过直接关", async () => {
  await 跑({}, async (p) => {
    await 钮(p, "写一条").click();
    await p.getByRole("textbox", { name: "标题", exact: true }).fill("编造");
    await p.getByRole("button", { name: "Close" }).click();
    await p.getByText("写了还没存，要关吗？").waitFor();
  });
  await 跑({}, async (p) => {
    await 钮(p, "写一条").click();
    await p.getByTestId("pb-form").waitFor();
    await p.getByRole("button", { name: "Close" }).click();
    await p.getByTestId("pb-form").waitFor({ state: "hidden" });
  });
}, 30_000);

it("总分落在要改那一档：状态写「要改」，不写「没通过」", async () => {
  await 跑({ 行: [条([版("没通过", { 退回意见: "总分 75，要改：两边都没写意见" })])] }, async (p) => {
    await 点开(p);
    await p.getByText("第 1 版 · 要改").waitFor();
    expect(await p.locator(".pb-tag-warn").innerText()).toBe("要改");
  });
}, 30_000);

it("送审后被退回：作者看到原因，点「改」带着原文接着写", async () => {
  await 跑({ 行: [条([版("没通过", { 退回意见: "判断写得太虚" })])] }, async (p) => {
    await 点开(p);
    await p.getByText("判断写得太虚").waitFor();
    await 钮(p, "改").click();
    expect(await p.getByRole("textbox", { name: "怎么说", exact: true }).inputValue()).toBe("先问预算");
  });
}, 30_000);

it("连点两次送审只发一次", async () => {
  await 跑({ 行: [条([版("草稿")])], 慢: true }, async (p) => {
    await 点开(p);
    await 钮(p, "送审").evaluate((b: HTMLElement) => { b.click(); b.click(); });
    await p.getByText("已送审").waitFor();
    expect((await 调了(p)).map((x) => x[0])).toEqual(["送审打法"]);
  });
}, 30_000);

const 审参 = { 我: "g1", 能写教练: false, 能审: true };
const 交时 = new Date(1_700_020_000_000).toISOString();
const 分 = (边: string, 几分: number, 加: object = {}) => ({ 边, 分: 几分, 意见: `编造${边}意见`, 打分人: `编造${边}打分人`, 时刻: 交时, 本轮: true, ...加 });
const 待审条 = (打分: object[] = [], 加: object = {}) => 条([版("待审", { 打分, ...加 })]);
const 分框 = (p: Page) => p.getByRole("textbox", { name: "分数", exact: true });

it("打分取代「审过」：空、小数、超界键灰不发；填对了带着这一版、送审时刻、边、分、意见发", async () => {
  await 跑({ 行: [待审条()], 参: 审参, 回: { 打法打分: { ok: true, 总分: null } } }, async (p) => {
    await 点开(p);
    expect(await 钮(p, "审过").count()).toBe(0);
    expect(await 钮(p, "退回").count()).toBe(1);
    expect(await p.getByRole("combobox", { name: "打的是哪一边" }).count()).toBe(0);
    expect(await 钮(p, "交分").isDisabled()).toBe(true);
    for (const 错 of ["9.5", "101", "-1", "1e2", " ", "九十"]) {
      await 分框(p).fill(错);
      expect(await 钮(p, "交分").isDisabled()).toBe(true);
    }
    for (const 对 of ["0", "100"]) {
      await 分框(p).fill(对);
      expect(await 钮(p, "交分").isDisabled()).toBe(false);
    }
    await 分框(p).fill("88");
    await p.getByRole("textbox", { name: "打分意见", exact: true }).fill("编造意见");
    await 钮(p, "交分").click();
    await p.getByText("已记下，还差另一边").waitFor();
    expect(await 调了(p)).toEqual([["打法打分", ["v1", 时, "把关人", 88, "编造意见"]]]);
    await expect.poll(() => 分框(p).inputValue()).toBe("");
  });
}, 30_000);

it("系统管理员接连打两边：交完把关人，默认换到 Claude，不顶掉刚交的那一分", async () => {
  await 跑({ 行: [待审条()], 参: { ...审参, 是管理员: true }, 回: { 打法打分: { ok: true, 总分: null } } }, async (p) => {
    await 点开(p);
    await 分框(p).fill("95");
    await 钮(p, "交分").click();
    await expect.poll(() => 分框(p).inputValue()).toBe("");
    await p.locator(".ant-btn-loading").waitFor({ state: "detached" }); // 转圈还没收完时点了不算
    await 分框(p).fill("90");
    await p.getByRole("button", { name: /交分$/ }).click(); // 转圈图标退场前，钮的名字前头还带着 loading
    await expect.poll(async () => (await 调了(p)).map((x: unknown[]) => (x[1] as unknown[])[2])).toEqual(["把关人", "Claude"]);
  });
}, 30_000);

it("系统管理员能选代录 Claude 那边；两边齐了按总分说结果", async () => {
  for (const [总分, 话] of [[92, "总分 92，已生效"], [90.5, "总分 90.5，已生效"], [90, "总分 90，已退回去改"], [60, "总分 60，已退回去改"], [59.5, "总分 59.5，没通过"]] as const) {
    await 跑({ 行: [待审条()], 参: { ...审参, 是管理员: true }, 回: { 打法打分: { ok: true, 总分 } } }, async (p) => {
      await 点开(p);
      await 选到(p, p.getByRole("combobox", { name: "打的是哪一边" }), "Claude");
      await 分框(p).fill("92");
      await 钮(p, "交分").click();
      await p.getByText(话).waitFor();
      expect(await 调了(p)).toEqual([["打法打分", ["v1", 时, "Claude", 92, ""]]]);
    });
  }
}, 60_000);

it("看分：一边时写还差谁的；两边写总分；旧一轮的不算、同一边取最后一次", async () => {
  const 看 = async (打分: object[], f: (p: Page) => Promise<void>) => 跑({ 行: [待审条(打分)], 参: 审参 }, async (p) => { await 点开(p); await f(p); });
  await 看([分("把关人", 80), 分("Claude", 11, { 本轮: false })], async (p) => {
    await p.getByText("把关人 80 分 · 编造把关人打分人：编造把关人意见").waitFor();
    await p.getByText("还差 Claude 的分").waitFor();
    expect(await p.getByText("Claude 11 分").count()).toBe(0);
  });
  await 看([分("Claude", 95)], async (p) => { await p.getByText("还差把关人的分").waitFor(); });
  await 看([分("把关人", 10), 分("把关人", 80), 分("Claude", 95)], async (p) => {
    await p.getByText("总分 87.5", { exact: true }).waitFor();
    expect(await p.getByText("把关人 10 分").count()).toBe(0);
    expect(await p.getByText("还差").count()).toBe(0);
  });
}, 30_000);

it("交分时别人先定了：显示服务端那句并重读列表；连点只交一次", async () => {
  await 跑({ 行: [待审条()], 参: 审参, 慢: true, 回: { 打法打分: { ok: false, error: "刚被别人改过，请刷新" } } }, async (p) => {
    await 点开(p);
    await 分框(p).fill("80");
    const 读前 = await p.evaluate(() => (window as unknown as { __读: number }).__读);
    await 钮(p, "交分").evaluate((b: HTMLElement) => { b.click(); b.click(); });
    await p.getByText("刚被别人改过，请刷新").waitFor();
    await expect.poll(() => p.evaluate(() => (window as unknown as { __读: number }).__读)).toBe(读前 + 1);
    expect((await 调了(p)).map((x) => x[0])).toEqual(["打法打分"]);
    expect(await 分框(p).inputValue()).toBe("80");
  });
}, 30_000);

it("自己写的没有打分；不能审的人看不到分", async () => {
  await 跑({ 行: [待审条([], { 自己写的: true })], 参: 审参 }, async (p) => {
    await 点开(p);
    await p.getByText("自己写的由别人审").waitFor();
    expect(await 钮(p, "交分").count()).toBe(0);
    expect(await 分框(p).count()).toBe(0);
  });
  await 跑({ 行: [条([版("待审")])] }, async (p) => {
    await 点开(p);
    expect(await 钮(p, "交分").count()).toBe(0);
    expect(await p.getByText("总分").count()).toBe(0);
    expect(await p.getByText("还差").count()).toBe(0);
  });
}, 30_000);

it("390 宽打分：不横滚，数字框和「交分」够得着", async () => {
  await 跑({ 宽: 390, 行: [待审条([分("把关人", 80, { 意见: "很长的编造意见".repeat(20) })])], 参: { ...审参, 是管理员: true } }, async (p) => {
    await 点开(p);
    await expect.poll(async () => (await p.locator(".ant-drawer-section, .ant-drawer-content").first().boundingBox())?.width).toBe(390);
    await 分框(p).fill("80");
    await 钮(p, "交分").scrollIntoViewIfNeeded();
    const 框 = (await 钮(p, "交分").boundingBox())!;
    expect(框.height).toBeGreaterThanOrEqual(44);
    expect(框.x + 框.width).toBeLessThanOrEqual(390);
    expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    expect(await p.locator(".ant-drawer-body").evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
  });
}, 30_000);

it("切换视图中：钮都不出，只能看", async () => {
  await 跑({ 行: [条([版("待审")])], 视图: true, 参: { 能审: true } }, async (p) => {
    expect(await 钮(p, "写一条").count()).toBe(0);
    await 点开(p);
    for (const 名 of ["改", "送审", "撤回", "交分", "退回"]) expect(await 钮(p, 名).count()).toBe(0);
  });
}, 30_000);

it("390 宽：滑出占满屏、不横滚、钮高 44；长名字看得全", async () => {
  const 长 = "很长的打法标题".repeat(12);
  await 跑({ 宽: 390, 行: [条([版("草稿")], { 标题: 长 })] }, async (p) => {
    expect(await p.locator(".pb-title").evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
    await 点开(p);
    await expect.poll(async () => (await p.locator(".ant-drawer-section, .ant-drawer-content").first().boundingBox())?.width).toBe(390);
    expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    expect((await 钮(p, "送审").boundingBox())!.height).toBeGreaterThanOrEqual(44);
    expect(await p.locator(".ant-drawer-title").evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
  });
}, 30_000);

it("销售选教练：选完就存", async () => {
  await 跑({ 行: [条([版("生效过")], { 生效版: 1 })], 参: { 我: "s1", 能写教练: false, 销售: true } }, async (p) => {
    await 选到(p, p.getByRole("combobox", { name: "你跟哪位教练" }), "编造教练");
    await p.getByText("存好了").waitFor();
    expect(await 调了(p)).toEqual([["选教练打法", ["c1"]]]);
  });
}, 30_000);

it("退回到某版：自己写过的版本不列", async () => {
  const 参 = { 我: "g1", 能写教练: false, 能审: true };
  const 旧 = (n: number, 加: object = {}) => 版("生效过", { id: `v${n}`, 第几版: n, ...加 });
  await 跑({ 行: [条([旧(3), 旧(2, { 自己写的: true }), 旧(1)], { 生效版: 3 })], 参 }, async (p) => {
    await 点开(p);
    await p.getByRole("combobox", { name: "退回到某版" }).click();
    await p.getByTitle("第 1 版").waitFor();
    expect(await p.getByTitle("第 2 版").count()).toBe(0);
  });
}, 30_000);
