/** T-1025 删除申请处理页和首页进口：谁有键、失效和自己提的、批量、没成的逐条、拒绝必写理由、390 不撑破 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "ent-delete-page", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/link$/, "import React from 'react';export default function L({href,prefetch,...p}){return <a href={href} {...p}/>}");
  stub(/^next\/navigation$/, "export const useRouter=()=>({push(){},replace(){},refresh(){window.__刷=(window.__刷||0)+1}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);");
  stub(/reason-class-actions$/, "export const 改原因类别=async(入,类)=>{window.__调.push(['改类别',入.sourceId,类]);return {ok:true}};export const 确认重复线索=async()=>({ok:true});");
  b.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = "window.process = { env: {} };\n" + (await build({ stdin: { contents: `
    import React from 'react'; import { createRoot } from 'react-dom/client'; import { App } from 'antd';
    import DeleteRequestsView from '@/app/(app)/delete-requests/DeleteRequestsView';
    import DeletePendingLine from '@/components/DeletePendingLine';
    import DeleteRequestHomeTodo from '@/app/(app)/dashboard/DeleteRequestHomeTodo';
    window.__调 = [];
    const 动作 = {
      同意: async (ids) => { window.__调.push(['同意', ids]); return { ok: true, 成的: [{ id: ids[0], kind: 'customer', targetId: 'c1', 名: '甲公司' }], 没成的: ids.slice(1).map((id) => ({ id, 名: '乙项目', 原因: '名下有线索正在验证（没有删除，申请还在）' })) }; },
      拒绝: async (ids, 理由) => { window.__调.push(['拒绝', ids, 理由]); return { ok: true, 成的: ids.map((id) => ({ id, kind: 'customer', targetId: 'c1', 名: '甲公司' })), 没成的: [] }; },
      撤回: async (id) => { window.__调.push(['撤回', id]); return { ok: false, error: '这条申请刚被处理过了，刷新看看' }; },
    };
    let 根; const 画 = (el) => (根 ||= createRoot(document.getElementById('root'))).render(<App>{el}</App>);
    window.__页 = (p) => 画(<DeleteRequestsView {...p} 动作={动作} />);
    window.__行 = (能撤) => 画(<DeletePendingLine 待={{ id: 'r9', ...(能撤 ? { 撤回: 能撤 === '成' ? async (id) => { window.__调.push(['撤回', id]); return { ok: true }; } : 动作.撤回 } : {}) }} />);
    window.__办 = (们) => 画(<><DeleteRequestHomeTodo 们={们} /><p>完</p></>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, loader: { ".css": "empty" }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

/* eslint-disable @typescript-eslint/no-explicit-any */
const 底 = { batchId: "b", 原因: "建档的时候录重复了一条", 状态: "待处理", 说明: null, 提交时间: "提交时刻甲", 处理时间: null, 已失效: null, 类别: null, 公海: false, 并入过客户: false };
const 甲 = { ...底, id: "r1", kind: "customer", targetId: "c1", customerId: "c1", 名: "某某超长名字的智能制造装备与工业自动化系统集成有限公司华东区域销售中心", 申请人: "销售甲", 名下项目数: 2, 金额: { 回款: [{ 币种: "CNY", 合计: 1200 }], 合同: [{ 币种: "CNY", 合计: 5000 }] } };
const 乙 = { ...底, id: "r2", kind: "project", targetId: "p2", customerId: "c2", 名: "乙项目", 申请人: "销售乙", 名下项目数: null, 金额: null };
const 废 = { ...甲, id: "r3", targetId: "c3", customerId: "c3", 名: "丙公司", 已失效: "已并入「丁公司」", 公海: true };
const 己 = { ...甲, id: "r4", targetId: "c4", customerId: "c4", 名: "戊公司", 申请人: "管理甲" };

async function 开(画: "__页" | "__办" | "__行", 参: unknown, width = 1280): Promise<Page> {
  const page = await browser.newPage({ viewport: { width, height: 800 } });
  page.setDefaultTimeout(5000);
  await page.route("http://kit.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<!doctype html><meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://kit.test/delete-requests");
  await page.addStyleTag({ content: 读全局样式() });
  await page.addScriptTag({ content: bundle });
  await page.evaluate(([n, v]) => (window as any)[n as string](v), [画, 参]);
  return page;
}
const 调过 = (page: Page) => page.evaluate(() => (window as any).__调);
const 一行 = (page: Page, id: string) => page.locator(`[data-req="${id}"]`);
const 管页 = { 待处理: [甲, 乙, 废, 己], 我的: [{ ...己, 能撤回: true }], 能处理: true, 能撤: true };

describe("删除申请处理页", () => {
  it("系统管理员：列齐全，金额看不到整格不写，失效的不给同意键，自己提的不给处理键", async () => {
    const page = await 开("__页", 管页);
    await page.getByText("待处理的删除申请").waitFor();
    const 甲行 = await 一行(page, "r1").innerText();
    for (const 字 of ["销售甲", "建档的时候录重复了一条", "名下 2 个项目", "回款", "1,200", "合同", "5,000", "提交时刻甲"]) expect(甲行).toContain(字);
    expect(await 一行(page, "r1").getByRole("link", { name: 甲.名 }).getAttribute("href")).toBe("/customers/c1");
    expect(await 一行(page, "r2").getByRole("link", { name: "乙项目" }).getAttribute("href")).toBe("/projects/p2");
    expect(await 一行(page, "r2").innerText()).not.toMatch(/回款|合同|名下/);
    expect(await 一行(page, "r3").innerText()).toContain("已并入「丁公司」");
    expect(await 一行(page, "r3").innerText()).toContain("已被系统收回公海");
    expect(await 一行(page, "r3").getByRole("button", { name: /同\s*意/ }).count()).toBe(0);
    expect(await 一行(page, "r3").getByRole("button", { name: /拒\s*绝/ }).count()).toBe(1);
    expect(await 一行(page, "r4").getByRole("button").count()).toBe(0);
    expect(await 一行(page, "r4").getByRole("checkbox").count()).toBe(0);
    expect(await 一行(page, "r4").innerText()).toContain("不能处理自己提的，撤回后可直接删");
    await page.close();
  });
  it("服务端给了 自己提的：不靠「我提交的」对号，这行不出处理键、不能勾", async () => {
    const page = await 开("__页", { ...管页, 待处理: [甲, { ...己, 自己提的: true }], 我的: [] });
    await 一行(page, "r4").waitFor();
    expect(await 一行(page, "r4").getByRole("button").count()).toBe(0);
    expect(await 一行(page, "r4").getByRole("checkbox").count()).toBe(0);
    expect(await 一行(page, "r4").innerText()).toContain("不能处理自己提的，撤回后可直接删");
    expect(await 一行(page, "r1").getByRole("button").count()).toBe(2);
    await page.close();
  });
  it("批量同意：失效的不算进去，先确认，没成的逐条列出来", async () => {
    const page = await 开("__页", 管页);
    for (const id of ["r1", "r2", "r3"]) await 一行(page, id).getByRole("checkbox").check();
    await page.getByRole("button", { name: "同意删除（2）" }).click();
    await page.getByRole("dialog").getByRole("button", { name: /删\s*除/ }).click();
    await page.getByText("「乙项目」名下有线索正在验证（没有删除，申请还在）").waitFor();
    expect(await 调过(page)).toEqual([["同意", ["r1", "r2"]]]);
    expect(await page.evaluate(() => (window as any).__刷)).toBe(1);
    await page.close();
  });
  it("批量拒绝：理由必写", async () => {
    const page = await 开("__页", 管页);
    for (const id of ["r1", "r3"]) await 一行(page, id).getByRole("checkbox").check();
    await page.getByRole("button", { name: "拒绝（2）" }).click();
    const 框 = page.getByRole("dialog");
    await 框.getByRole("button", { name: /拒\s*绝/ }).click();
    await 框.getByText("请写拒绝理由").waitFor();
    expect(await 调过(page)).toEqual([]);
    await 框.getByRole("textbox", { name: "拒绝理由" }).fill("还要跟进");
    await 框.getByRole("button", { name: /拒\s*绝/ }).click();
    await 框.waitFor({ state: "hidden" });
    expect(await 调过(page)).toEqual([["拒绝", ["r1", "r3"], "还要跟进"]]);
    await page.close();
  });
  it("只读管理员：看得到，没有任何键", async () => {
    const page = await 开("__页", { ...管页, 我的: [], 能处理: false });
    await 一行(page, "r1").waitFor();
    expect(await page.getByRole("button").count()).toBe(0);
    expect(await page.getByRole("checkbox").count()).toBe(0);
    await page.close();
  });
  it("别人只看到自己提的：状态、拒绝理由，能撤回的给撤回；撤不了写明原因", async () => {
    const 我的 = [{ ...甲, 能撤回: true }, { ...乙, id: "r5", 状态: "已拒绝", 说明: "还要跟进", 能撤回: false }];
    const page = await 开("__页", { 待处理: null, 我的, 能处理: false, 能撤: true });
    await 一行(page, "r1").waitFor();
    expect(await page.getByText("待处理的删除申请").count()).toBe(0);
    expect(await 一行(page, "r5").innerText()).toContain("已拒绝");
    expect(await 一行(page, "r5").innerText()).toContain("还要跟进");
    expect(await 一行(page, "r5").getByRole("button").count()).toBe(0);
    await 一行(page, "r1").getByRole("button", { name: /撤\s*回/ }).click();
    await page.getByText("这条申请刚被处理过了，刷新看看").waitFor();
    expect(await 调过(page)).toEqual([["撤回", "r1"]]);
    await page.close();
  });
  it.each([1280, 390])("%i 宽 能改类别的行有下拉、选了就调改类别；别的行只有类别文字", async (宽) => {
    const 现 = { 来源: "删除", sourceId: "r1", hash: "h", 状态: "已归", 类别: "建错了", 能改: true, 名单: ["建错了", "重复了"] };
    const page = await 开("__页", { ...管页, 待处理: [{ ...甲, 类别: "建错了" }, { ...乙, 类别: "其他" }], 类别现状: { r1: 现 } }, 宽);
    await 一行(page, "r1").waitFor();
    expect((await 一行(page, "r1").innerText()).split("建错了")).toHaveLength(2);
    expect(await 一行(page, "r2").innerText()).toContain("其他");
    expect(await 一行(page, "r2").getByRole("combobox").count()).toBe(0);
    await 一行(page, "r1").getByRole("combobox", { name: "改类别" }).click();
    await page.locator(".ant-select-item-option", { hasText: "重复了" }).click(); // 值由上层给，这里不会显示选上
    await expect.poll(() => 调过(page)).toEqual([["改类别", "r1", "重复了"]]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.close();
  });
  it("390 宽不撑破", async () => {
    const page = await 开("__页", 管页, 390);
    await 一行(page, "r1").waitFor();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const 键 = (await 一行(page, "r1").getByRole("button", { name: /拒\s*绝/ }).boundingBox())!;
    expect(键.x + 键.width).toBeLessThanOrEqual(390);
    await page.close();
  });
  it("首页进口：有待处理才画一行，没有什么都不画", async () => {
    const page = await 开("__办", [甲, 乙]);
    await page.getByText("删除申请 2 条").waitFor();
    expect(await page.getByRole("link", { name: /去处理/ }).getAttribute("href")).toBe("/delete-requests");
    await page.evaluate(() => (window as any).__办([]));
    await page.getByText("删除申请 2 条").waitFor({ state: "detached" });
    expect(await page.locator("#root").innerText()).toBe("完");
    await page.close();
  });
});

describe("详情页头「已申请删除」那一行", () => {
  const 那句 = "已申请删除，等系统管理员处理";
  it.each([1280, 390])("%i 宽 本人：那行可点进处理页，有撤回，撤成后刷新；不撑破", async (width) => {
    const page = await 开("__行", "成", width);
    expect(await page.getByRole("link", { name: 那句 }).getAttribute("href")).toBe("/delete-requests");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.getByRole("button", { name: /撤\s*回/ }).click();
    await page.getByText("已撤回").waitFor();
    expect(await 调过(page)).toEqual([["撤回", "r9"]]);
    expect(await page.evaluate(() => (window as any).__刷)).toBe(1);
    await page.close();
  });
  it("不是本人：只有那行；撤不成照服务端的话说", async () => {
    const 别人 = await 开("__行", false);
    await 别人.getByRole("link", { name: 那句 }).waitFor();
    expect(await 别人.getByRole("button").count()).toBe(0);
    await 别人.close();
    const 本人 = await 开("__行", "败");
    await 本人.getByRole("button", { name: /撤\s*回/ }).click();
    await 本人.getByText("这条申请刚被处理过了，刷新看看").waitFor();
    await 本人.close();
  });
});
