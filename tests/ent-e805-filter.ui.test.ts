/**
 * E-805 第二阶段 离职交接页筛选：
 *   - 列表上方五个多选（国家 / 省 / 市 / 区 / 级别）+ 清空；筛了表格只剩筛出的
 *   - 筛了：按钮写「全部交给（筛出 N 位）」「平均移交（筛出 N 位）」，预览写明线索 / 渠道 / 别人客户上的不动；确认带筛选条件（不带客户名单）
 *   - 清空后按钮回到原样；≤767 级别不占列、客户名后面一个小标签（没填不显示）
 */
import { 读全局样式, 读样式文件 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, 有候选: string;
const plugin: Plugin = { name: "e805-avg", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/settings\/actions$/, "export const deactivateUser=async()=>({ok:true});");
  const 记 = `const 记=(名)=>async(...x)=>{(window.__调=window.__调||[]).push([名,...x]);return{ok:true,message:'好了'}};`;
  stub(/^\.\/actions$/, `${记}export const 交接分线=async()=>({ok:true}),交接客户=记('交接客户'),交接项目=记('交接项目'),交接全部=记('交接全部'),交接平均=记('交接平均'),交接人工指定=记('交接人工指定'),交接前留别线=async()=>null;`);
  stub(/handover-actions$/, `${记}export const 确认交接=记('确认交接'),撤回交接=记('撤回交接'),拒收交接=记('拒收交接'),改接手人=记('改接手人');`);
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
const 打包 = async (候选: string) => (await build({
  stdin: { loader: "tsx", resolveDir: process.cwd(), contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import HandoverView from '@/app/(app)/projects/handover/HandoverView';
    const 级别=['S','A',undefined,'B','C','A','S'];
    const 省=['北京','北京','北京','上海','上海',undefined,undefined];
    const 客户=级别.map((l,i)=>({id:'c'+(i+1),name:'某某超长公司名'.repeat(i===0?8:1)+(i+1),项目数:i,...(l?{级别:l}:{}),...(省[i]?{国家:'中国',省:省[i]}:{})}));
    const 人们=[{id:'a',name:'离职甲',上级:'上级',交接中:false,单条等确认:0,客户,项目:[],其余:{线索:2,渠道:0,主渠道:0,待办:1}}];
    if(window.__超长)客户[0].市='市'.repeat(81);
    window.__go=()=>createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={DEFAULT_BUSINESS}>
      <HandoverView 人们={人们} 候选={${候选}} 平均候选={{a:${候选}.filter((u)=>u.id!=='a')}} 项目模式 系统管理员 下属={[]}/></BusinessProvider></App></ConfigProvider>);
  ` }, bundle: true, write: false, format: "iife", jsx: "automatic",
  alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent",
})).outputFiles[0].text;

beforeAll(async () => {
  有候选 = await 打包("[{id:'a',name:'离职甲'},{id:'x',name:'接手甲'},{id:'y',name:'接手乙'},{id:'z',name:'接手丙'}]");
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(width: number, bundle: string): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width, height: 900 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://src.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://src.test"); await page.addStyleTag({ content: 读全局样式() });
  // 手机一行一张卡写在页面自己的样式里，不带上量到的是没有真页面会出现的挤表格
  await page.addStyleTag({ content: 读样式文件("(app)/projects/handover/handover.css") }); await page.addScriptTag({ content: bundle });
  await page.evaluate(() => (window as unknown as Record<string, () => void>).__go());
  return { page, errors };
}
const 不横滚 = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
const 调 = (page: Page) => page.evaluate(() => (window as unknown as { __调?: unknown[][] }).__调 ?? []);


async function 选省(page: Page, 值: string) {
  await page.locator(".ls-ho-filter-s").nth(1).click();
  await page.locator(".ant-select-dropdown:visible .ant-select-item-option").filter({ hasText: new RegExp(`^${值}$`) }).click();
  await page.keyboard.press("Escape");
}

it("筛省 = 北京：表格剩 3 位、按钮写筛出 3 位、预览写明不动的、确认只带条件；清空还原", async () => {
  const { page, errors } = await 开(1280, 有候选);
  try {
    await page.locator(".ant-table-tbody tr.ant-table-row").first().waitFor();
    expect(await page.locator(".ls-ho-filter-s").count()).toBe(5);
    expect(await page.locator(".ant-table-tbody tr.ant-table-row").count()).toBe(7);
    expect(await page.getByRole("button", { name: "平均移交", exact: true }).count()).toBe(1);
    expect(await page.getByRole("button", { name: "清空筛选" }).isDisabled()).toBe(true);
    await 选省(page, "北京");
    expect(await page.locator(".ant-table-tbody tr.ant-table-row").count()).toBe(3);
    expect(await page.locator(".ant-table-title").innerText()).toContain("筛出 3 / 7");
    await page.getByRole("button", { name: "全部交给（筛出 3 位）" }).waitFor();
    const 钮 = page.getByRole("button", { name: "平均移交（筛出 3 位）" });
    await 钮.click();
    const 框 = page.locator(".ls-ho-avg-pop");
    await 框.waitFor();
    const 字 = await 框.innerText();
    expect(字).toContain("线索 / 渠道 / 别人客户上的 3 条这次不动，清空筛选后用「全部交给」一起交");
    expect(字).toContain("3 位客户按级别");
    expect(await 框.locator(".ls-ho-avg-row").allInnerTexts()).toEqual(["接手甲：1 位客户", "接手乙：1 位客户", "接手丙：1 位客户"]);
    await 框.getByRole("button", { name: /^平均移交/ }).click();
    await expect.poll(() => 调(page)).toEqual([["交接平均", "a", ["x", "y", "z"], [], { 省: ["北京"] }]]);
    // 清空：按钮回原样、表回 7 行
    await page.getByRole("button", { name: "清空筛选" }).click();
    expect(await page.locator(".ant-table-tbody tr.ant-table-row").count()).toBe(7);
    await page.getByRole("button", { name: "全部交给", exact: true }).waitFor();
    expect(await page.getByRole("button", { name: "平均移交", exact: true }).count()).toBe(1);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("筛了点「全部交给（筛出 N 位）」：后果框写明不动的、确认只带条件；没筛时不带筛选", async () => {
  const { page, errors } = await 开(1280, 有候选);
  try {
    await page.locator(".ant-table-tbody tr.ant-table-row").first().waitFor();
    const 顶选 = page.locator(".ant-card-body > div").first().locator(".ant-select").first();
    await 顶选.click();
    await page.locator(".ant-select-dropdown:visible .ant-select-item-option").filter({ hasText: /^接手甲$/ }).click();
    await 选省(page, "上海");
    await page.getByRole("button", { name: "全部交给（筛出 2 位）" }).click();
    const 弹 = page.locator(".ant-modal:visible");
    await 弹.waitFor();
    const 字 = await 弹.innerText();
    expect(字).toContain("筛出的 2 位客户");
    expect(字).toContain("线索 / 渠道 / 别人客户上的 3 条这次不动");
    await 弹.getByRole("button", { name: "全部交给" }).click();
    await expect.poll(() => 调(page)).toEqual([["交接全部", "a", "x", { 省: ["上海"] }]]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("390 宽：级别不占列，客户名后面是级别小标签（没填不显示）；不横滚", async () => {
  const { page, errors } = await 开(390, 有候选);
  // 实操抓到的：接手人列写死 280，手机上客户名那一列只剩 0 宽
  expect(await page.locator(".ls-ho-name > a").first().evaluate((el) => el.getBoundingClientRect().width)).toBeGreaterThan(60);
  try {
    await page.locator(".ant-table-tbody tr.ant-table-row").first().waitFor();
    expect(await page.locator(".ant-table-thead th").allInnerTexts()).not.toContain("级别");
    const 标 = await page.locator(".ant-table-tbody tr.ant-table-row").evaluateAll((rs) => rs.map((r) => { const t = r.querySelector(".ls-ho-lv-tag") as HTMLElement | null; return t && getComputedStyle(t).display !== "none" ? t.textContent : ""; }));
    expect(标).toEqual(["S", "A", "", "B", "C", "A", "S"]);
    expect(await 不横滚(page)).toBe(true);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
  const 宽 = await 开(1280, 有候选);
  try {
    await 宽.page.locator(".ant-table-tbody tr.ant-table-row").first().waitFor();
    const 显 = await 宽.page.locator(".ls-ho-lv-tag").evaluateAll((ts) => ts.map((t) => getComputedStyle(t).display));
    expect(显.every((d) => d === "none")).toBe(true);
  } finally { await 宽.page.close(); }
}, 60_000);

it("筛选值超过 80 字：服务端会丢掉这个条件，浏览器同样当没筛（按钮不写筛出 N 位、不带条件）", async () => {
  const { page, errors } = await 开(1280, `window.__超长=1;${有候选}`);
  try {
    await page.locator(".ant-table-tbody tr.ant-table-row").first().waitFor();
    await page.locator(".ls-ho-filter-s").nth(2).click();
    await page.locator(".ant-select-dropdown:visible .ant-select-item-option").first().click();
    await page.keyboard.press("Escape");
    expect(await page.locator(".ant-table-tbody tr.ant-table-row").count()).toBe(7);
    await page.getByRole("button", { name: "平均移交", exact: true }).click();
    await page.locator(".ls-ho-avg-pop").getByRole("button", { name: "平均移交" }).click();
    await expect.poll(() => 调(page)).toEqual([["交接平均", "a", ["x", "y", "z"], []]]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);
