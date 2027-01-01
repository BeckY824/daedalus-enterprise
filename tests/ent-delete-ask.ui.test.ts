/** T-1025 删除框：按走法开框（申请 / 直接 / 开关关着），原因手填、差几个字边写边说 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";

let browser: Browser, bundle: string;
// 只为 useDeleteCustomers：服务端动作和路由换成假的
const 假: Plugin = { name: "stub", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({push(){},replace(){},refresh(){}});");
  stub(/customer-detail-actions$|^\.\/actions$/, "export const 客户删除预检=async()=>({ok:true});export const 删除前清点=async()=>({});export const deleteCustomers=async()=>{window.__删过=true;return window.__删回??{ok:true,deleted:1}};");
  b.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({ contents: a.pluginData, loader: "js", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = "window.process = { env: {} };\n" + (await build({ stdin: { contents: `
    import React, { useEffect } from 'react'; import { createRoot } from 'react-dom/client';
    import { useConsequence } from '@/components/ConsequenceDialog';
    import { App } from 'antd';
    import { 问删项目 } from '@/components/DeleteAsk';
    import { 正在离开 } from '@/lib/leaving';
    import { useDeleteCustomers } from '@/app/(app)/customers/useDeleteCustomers';
    window.__调 = [];
    const 门槛 = { 字: 10, 词: 5 };
    const 申请 = async (...a) => { window.__调.push(['申请', ...a]); return { ok: true, batchId: 'b', 成的: [{ id: 'r1', targetId: 'p1', 名: '甲项目' }], 没成的: [{ targetId: 'p2', 名: '乙项目', 原因: '这个项目已经申请过删除，等系统管理员处理' }] }; };
    function 页({ 种 }) {
      const [问后果, 框] = useConsequence();
      useEffect(() => { 问删项目(问后果, 种 === '关' ? null : 种 === '直接' ? { 门槛 } : { 门槛, 申请 }, 'p1', '甲项目', { 题: '删除这个项目？', 后果: [{ 标: '会删掉', 话: '进程留痕' }], 是: '删除', 做: (...a) => { window.__调.push(['删', ...a]); } }); }, []);
      return <>{框}</>;
    }
    const 批交 = async () => ({ ok: true, batchId: 'b', 成的: [{ id: 'r1', targetId: 'c1', 名: '甲公司' }], 没成的: [{ targetId: 'c2', 名: '乙公司', 原因: '这位客户已经申请过删除，等系统管理员处理', 已申请: true }] });
    function 批() {
      const { 问删除 } = useDeleteCustomers(undefined, { 门槛, 申请: 批交 });
      useEffect(() => { 问删除([{ id: 'c1', name: '甲公司' }, { id: 'c2', name: '乙公司' }], () => window.__调.push(['删完']), [], () => window.__调.push(['清勾选'])); }, []);
      return null;
    }
    window.__批 = () => createRoot(document.getElementById('root')).render(<App><批 /></App>);
    function 挡页() {
      const [问后果, 框] = useConsequence();
      useEffect(() => { 问删项目(问后果, { 门槛, 申请, 挡: '这位客户已申请删除，等系统管理员处理' }, 'p1', '甲项目', { 题: '删除这个项目？', 后果: [], 是: '删除', 做: () => {} }); }, []);
      return <>{框}</>;
    }
    window.__挡 = () => createRoot(document.getElementById('root')).render(<挡页 />);
    function 挡直页() {
      const [问后果, 框] = useConsequence();
      useEffect(() => { 问删项目(问后果, { 门槛, 挡: '这是客户名下最后一个项目' }, 'p1', '甲项目', { 题: '删除这个项目？', 后果: [], 是: '删除', 做: () => {} }); }, []);
      return <>{框}</>;
    }
    window.__挡直 = () => createRoot(document.getElementById('root')).render(<挡直页 />);
    function 删页() {
      const { 问删除 } = useDeleteCustomers();
      useEffect(() => { 问删除([{ id: 'c1', name: '甲公司' }], () => window.__调.push(['删完'])); }, []);
      return null;
    }
    window.__在离开 = () => 正在离开(location.pathname);
    window.__删客户 = () => createRoot(document.getElementById('root')).render(<App><删页 /></App>);
    window.__画 = (种) => createRoot(document.getElementById('root')).render(<页 种={种} />);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, loader: { ".css": "empty" }, plugins: [假], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

/* eslint-disable @typescript-eslint/no-explicit-any */
async function 开(种: "关" | "直接" | "申请" | "批" | "挡" | "挡直", width = 1280) {
  const page = await browser.newPage({ viewport: { width, height: 800 } });
  page.setDefaultTimeout(5000);
  await page.route("http://kit.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<!doctype html><meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://kit.test");
  await page.addStyleTag({ content: 读全局样式() });
  await page.addScriptTag({ content: bundle });
  await page.evaluate((v) => (v === "批" || v === "挡" || v === "挡直" ? (window as any)[`__${v}`]() : (window as any).__画(v)), 种);
  await page.getByRole("dialog").waitFor();
  return page;
}
const 调过 = (page: Awaited<ReturnType<typeof 开>>) => page.evaluate(() => (window as any).__调);

describe("删除框按走法", () => {
  it("开关关着：原来的框，没有原因格，删的时候不带原因", async () => {
    const page = await 开("关");
    expect(await page.getByRole("textbox").count()).toBe(0);
    await page.getByRole("button", { name: /删\s*除/ }).click();
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    expect(await 调过(page)).toEqual([["删", undefined]]);
    await page.close();
  });
  it("直接删：原来的框加必填原因", async () => {
    const page = await 开("直接");
    const 键 = page.getByRole("button", { name: /删\s*除/ });
    await page.getByText("进程留痕").waitFor();
    expect(await page.getByRole("dialog").innerText()).not.toContain("不想跟了");
    expect(await 键.isDisabled()).toBe(true);
    await page.getByRole("textbox", { name: "删除原因" }).fill("建档的时候录重复了一条");
    await 键.click();
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    expect(await 调过(page)).toEqual([["删", "建档的时候录重复了一条"]]);
    await page.close();
  });
  it.each([1280, 390])("%i 宽 申请：只写原因、不直接删，交完列出没提交上的", async (宽) => {
    const page = await 开("申请", 宽);
    await page.getByText("申请删除项目「甲项目」").waitFor();
    expect(await page.getByRole("radio").count()).toBe(0);
    await page.getByText("不想跟了请退回公海，退回后 90 天内自己领不回来；建错、重复、测试的，或实在要不到联系方式的，才申请删除", { exact: true }).waitFor();
    const 键 = page.getByRole("button", { name: "提交申请" });
    await page.getByRole("textbox", { name: "删除原因" }).fill("录重复了");
    await page.getByText("还差 6 个字", { exact: true }).first().waitFor();
    expect(await 键.isDisabled()).toBe(true);
    await page.getByRole("textbox", { name: "删除原因" }).fill("建档的时候录重复了一条");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await 键.click();
    await page.getByText("已提交 1 条删除申请").waitFor();
    await page.getByText("「乙项目」这个项目已经申请过删除，等系统管理员处理").waitFor();
    expect(await 调过(page)).toEqual([["申请", "project", ["p1"], "建档的时候录重复了一条"]]);
    await page.close();
  });
  it("客户已在途：项目的申请框不开，直接说明、不让写原因", async () => {
    const page = await 开("挡");
    await page.getByText("这位客户已申请删除，等系统管理员处理").waitFor();
    expect(await page.getByRole("textbox").count()).toBe(0);
    expect(await page.getByRole("button", { name: "提交申请" }).count()).toBe(0);
    await page.close();
  });
  it("直接删、名下最后一个项目：只说明，不给写原因", async () => {
    const page = await 开("挡直");
    await page.getByText("删除项目「甲项目」", { exact: true }).waitFor();
    await page.getByText("这是客户名下最后一个项目").waitFor();
    expect(await page.getByRole("textbox").count()).toBe(0);
    expect(await page.getByRole("button", { name: /^删\s?除$/ }).count()).toBe(0);
    await page.close();
  });
  it("批量申请：回执说几位提交、几位申请过；清掉勾选，不走删完", async () => {
    const page = await 开("批");
    await page.getByRole("textbox", { name: "删除原因" }).fill("建档的时候录重复了一条");
    await page.getByRole("button", { name: "提交申请" }).click();
    await page.getByText("已提交 1 位，1 位已经申请过，没重复提交").waitFor();
    expect(await page.getByText("「乙公司」").count()).toBe(0);
    expect(await 调过(page)).toEqual([["清勾选"]]);
    await page.close();
  });
});

it.each([["删成了：记号在", { ok: true, deleted: 1 }, true], ["没删成：撤掉", { ok: false, error: "测试：没删成" }, false]] as const)("T-1757 详情删客户%s", async (_名, 回, 在) => {
  const page = await browser.newPage(); page.setDefaultTimeout(5000);
  try {
    await page.route("http://kit.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<!doctype html><meta charset='utf-8'><div id='root'></div>" }));
    await page.goto("http://kit.test");
    await page.addScriptTag({ content: bundle });
    await page.evaluate((x) => { (window as any).__删回 = x; (window as any).__删客户(); }, 回);
    await page.getByRole("dialog").getByRole("button", { name: /删\s*除/ }).click();
    await expect.poll(() => page.evaluate(() => (window as any).__删过 ?? false)).toBe(true);
    await expect.poll(() => page.evaluate(() => (window as any).__在离开())).toBe(在);
  } finally { await page.close(); }
});
