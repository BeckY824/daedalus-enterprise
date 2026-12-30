/**
 * 1212A-70ui 离职交接页：跨线规则的界面部分（E-1245 / E-1246）。
 *   - 整包「全部交给」的候选人：筛着时只按筛出的客户算（以前按名下全部，两条线都有时下拉为空）
 *   - 筛选加「业务线」一项（内贸 / 外贸 / 未标）；没筛、两条线都有时内贸、外贸各一个下拉，一次交完（T-1734）
 *   - 按业务线筛后「全部交给」「平均移交」只交筛出的、接手人只列这条线的，交上去带业务线条件
 *   - 1280 / 1440 / 390 不横滚、说明不被截断
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, 有候选: string;
const plugin: Plugin = { name: "70ui-line", setup(b) {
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
    const 线=['内贸','内贸','外贸','外贸',null];
    const 客户=线.map((l,i)=>({id:'c'+(i+1),name:'某某超长公司名'.repeat(i===0?8:1)+(i+1),项目数:0}));
    const 人们=[{id:'a',name:'离职甲',上级:'上级',交接中:false,单条等确认:0,客户,项目:[],其余:{线索:0,渠道:0,主渠道:0,待办:0}}];
    const 同线={行线:Object.fromEntries(线.map((l,i)=>['c:c'+(i+1),l])),线成员:{内贸:['x','y'],外贸:['z']}};
    window.__go=()=>createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={DEFAULT_BUSINESS}>
      <HandoverView 人们={人们} 候选={${候选}} 平均候选={{a:${候选}.filter((u)=>u.id!=='a')}} 同线={同线} 项目模式={false} 系统管理员 下属={[]}/></BusinessProvider></App></ConfigProvider>);
  ` }, bundle: true, write: false, format: "iife", jsx: "automatic",
  alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent",
})).outputFiles[0].text;

beforeAll(async () => {
  有候选 = await 打包("[{id:'a',name:'离职甲'},{id:'x',name:'接手甲',线:'内贸'},{id:'y',name:'接手乙',线:'两边都做'},{id:'z',name:'接手丙',线:'外贸'}]");
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(width: number, bundle: string): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width, height: 900 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://src.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://src.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
  await page.evaluate(() => (window as unknown as Record<string, () => void>).__go());
  return { page, errors };
}
const 不横滚 = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
const 调 = (page: Page) => page.evaluate(() => (window as unknown as { __调?: unknown[][] }).__调 ?? []);
const 顶选 = (page: Page) => page.locator(".ant-card-body > div").first().locator(".ant-select").first();

async function 选业务线(page: Page, 值: string) {
  await page.locator(".ls-ho-filter-s").nth(5).click();
  await page.locator(".ant-select-dropdown:visible .ant-select-item-option").filter({ hasText: new RegExp(`^${值}$`) }).click();
  await page.keyboard.press("Escape");
  await expect.poll(() => page.locator(".ant-select-dropdown:visible").count()).toBe(0);
}
const 下拉项 = async (page: Page) => (await page.locator(".ant-select-dropdown:visible .ant-select-item-option").allInnerTexts()).map((x) => x.trim());

it("没筛、两条线都有：内贸、外贸各一个下拉，只列同线的人；按钮灰着（1280 / 1440 / 390 不横滚、不出屏）", async () => {
  for (const w of [1280, 1440, 390]) {
    const { page, errors } = await 开(w, 有候选);
    try {
      await page.locator(".ant-table-tbody tr.ant-table-row").first().waitFor();
      expect(await page.locator(".ls-ho-filter-s").count()).toBe(6);
      for (const [线, 们] of [["内贸", ["接手甲", "接手乙"]], ["外贸", ["接手丙"]]] as const) {
        await page.getByTestId(`ho-split-${线}`).locator(".ant-select").click();
        await expect.poll(() => 下拉项(page)).toEqual(们);
        await page.keyboard.press("Escape");
        await expect.poll(() => page.locator(".ant-select-dropdown:visible").count()).toBe(0);
      }
      expect(await page.locator(".ho-split-go").isDisabled()).toBe(true);
      const 框 = await page.getByTestId("ho-split").evaluate((e) => { const r = e.getBoundingClientRect(); return { 右: r.right, 左: r.left, 超: e.scrollWidth > e.clientWidth }; });
      expect(框.左).toBeGreaterThanOrEqual(0);
      expect(框.右).toBeLessThanOrEqual(w);
      expect(框.超).toBe(false);
      expect(await 不横滚(page)).toBe(true);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
}, 90_000);

it("按业务线筛内贸：全部交给两条线的人都列、名字后带线，按钮写筛出 2 位、交上去带业务线条件", async () => {
  const { page, errors } = await 开(1280, 有候选);
  try {
    await page.locator(".ant-table-tbody tr.ant-table-row").first().waitFor();
    await 选业务线(page, "内贸");
    expect(await page.locator(".ant-table-tbody tr.ant-table-row").count()).toBe(2);
    await 顶选(page).click();
    await expect.poll(() => 下拉项(page)).toEqual(["接手甲 · 内贸", "接手乙 · 两边都做", "接手丙 · 外贸"]); // T-1752
    await page.locator(".ant-select-dropdown:visible .ant-select-item-option").filter({ hasText: /^接手甲 · 内贸$/ }).click();
    await page.getByRole("button", { name: "全部交给（筛出 2 位）" }).click();
    const 弹 = page.locator(".ant-modal:visible");
    await 弹.waitFor();
    await 弹.getByRole("button", { name: "全部交给" }).click();
    await expect.poll(() => 调(page)).toEqual([["交接全部", "a", "x", { 业务线: "内贸" }]]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("按业务线筛外贸后平均移交：默认只有外贸的人参与，交上去带业务线条件", async () => {
  const { page, errors } = await 开(1280, 有候选);
  try {
    await page.locator(".ant-table-tbody tr.ant-table-row").first().waitFor();
    await 选业务线(page, "外贸");
    await page.getByRole("button", { name: "平均移交（筛出 2 位）" }).click();
    const 框 = page.locator(".ls-ho-avg-pop");
    await 框.waitFor();
    expect(await 框.locator(".ls-ho-avg-row").allInnerTexts()).toEqual(["接手丙 · 外贸：2 位客户", "接手甲 · 内贸：0 位客户", "接手乙 · 两边都做：0 位客户"]); // T-1752：别线的人也列，默认不勾
    await 框.getByRole("button", { name: /^(交给 TA|平均移交)/ }).click();
    await expect.poll(() => 调(page)).toEqual([["交接平均", "a", ["z"], [], { 业务线: "外贸" }]]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("筛「未标」：只剩没标线的 1 位，候选不按线筛；换成「内贸」「外贸」是单选，不会同时选两条；清空筛选后回到两条线都有，又是两个下拉", async () => {
  const { page, errors } = await 开(1280, 有候选);
  try {
    await page.locator(".ant-table-tbody tr.ant-table-row").first().waitFor();
    await 选业务线(page, "未标");
    expect(await page.locator(".ant-table-tbody tr.ant-table-row").count()).toBe(1);
    await 顶选(page).click();
    await expect.poll(() => 下拉项(page)).toEqual(["接手甲 · 内贸", "接手乙 · 两边都做", "接手丙 · 外贸"]);
    await page.keyboard.press("Escape");
    await expect.poll(() => page.locator(".ant-select-dropdown:visible").count()).toBe(0);
    await 选业务线(page, "外贸");
    expect(await page.locator(".ant-table-tbody tr.ant-table-row").count()).toBe(2);
    await page.getByRole("button", { name: "清空筛选" }).click();
    expect(await page.locator(".ant-table-tbody tr.ant-table-row").count()).toBe(5);
    await page.getByTestId("ho-split").waitFor();
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);
