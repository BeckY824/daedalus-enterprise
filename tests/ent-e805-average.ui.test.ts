/**
 * E-805 离职交接页：「平均移交」按钮 + 预览框、客户级别列在项目列左边。
 *   - 候选 0 位：按钮点不了；多位：点开先弹预览（每位几位客户、已单独指定的不动），确认才调 交接平均（带全部接手人、排除的客户）
 *   - 级别列在「项目」左边，没填显示「—」；≤767 折掉（同成员表 responsive）；1024 / 1366 / 390 不横滚
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, 有候选: string, 无候选: string, 有冷却: string, 有单条: string, 有项目: string, 有别线: string;
const 一个项目 = "[{id:'p1',name:'虚构项目',客户:'同事的客户'}]";
const plugin: Plugin = { name: "e805-avg", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/settings\/actions$/, "export const deactivateUser=async()=>({ok:true});");
  const 记 = `const 记=(名)=>async(...x)=>{(window.__调=window.__调||[]).push([名,...x]);return{ok:true,message:'好了'}};`;
  stub(/^\.\/actions$/, `${记}export const 交接分线=async()=>({ok:true}),交接客户=记('交接客户'),交接项目=记('交接项目'),交接全部=记('交接全部'),交接平均=记('交接平均'),交接人工指定=记('交接人工指定'),交接前留别线=async(...x)=>{(window.__问=window.__问||[]).push(x);return window.__留??null};`);
  stub(/handover-actions$/, `${记}export const 确认交接=记('确认交接'),撤回交接=记('撤回交接'),拒收交接=记('拒收交接'),改接手人=记('改接手人');`);
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
/** 只打一次包，几种场景的数据写进 window.__料（一种场景打一个包，机器忙时 beforeAll 会超时） */
let 包: string;
const 场景 = (候选: string, 冷却 = "{}", 单条等确认 = 0, 项目 = "[]", 同线 = "undefined") => `window.__料={候选:${候选},冷却:${冷却},单条等确认:${单条等确认},项目:${项目},同线:${同线}};${包}`;
const 打包 = async () => (await build({
  stdin: { loader: "tsx", resolveDir: process.cwd(), contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import HandoverView from '@/app/(app)/projects/handover/HandoverView';
    const {候选,冷却,单条等确认,项目,同线}=window.__料;
    const 级别=['S','A',undefined,'B','C','A','S'];
    const 客户=级别.map((l,i)=>({id:'c'+(i+1),name:'某某超长公司名'.repeat(i===0?8:1)+(i+1),项目数:i,...(l?{级别:l}:{})}));
    const 人们=[{id:'a',name:'离职甲',上级:'上级',交接中:false,单条等确认,客户,项目,其余:{线索:2,渠道:0,主渠道:0,待办:0}}];
    window.__go=()=>createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={DEFAULT_BUSINESS}>
      <HandoverView 人们={人们} 候选={候选} 平均候选={{a:候选.filter((u)=>u.id!=='a')}} 平均冷却={{a:冷却}} 同线={同线} 跨线预看={window.__跨} 平均预看={window.__跨&&(async()=>({位们:[],能发起:true,拒:null,分法:[],单列:[]}))} 项目模式 系统管理员 下属={[]}/></BusinessProvider></App></ConfigProvider>);
  ` }, bundle: true, write: false, format: "iife", jsx: "automatic",
  alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent",
})).outputFiles[0].text;

beforeAll(async () => {
  包 = await 打包();
  有候选 = 场景("[{id:'a',name:'离职甲'},{id:'x',name:'接手甲'},{id:'y',name:'接手乙'},{id:'z',name:'接手丙'}]");
  无候选 = 场景("[{id:'a',name:'离职甲'}]");
  有冷却 = 场景("[{id:'a',name:'离职甲'},{id:'x',name:'接手甲'},{id:'y',name:'接手乙'},{id:'z',name:'接手丙'}]", "{c1:['x'],c2:['x','y','z'],c7:['x','z']}");
  有单条 = 场景("[{id:'a',name:'离职甲'},{id:'x',name:'接手甲'},{id:'y',name:'接手乙'},{id:'z',name:'接手丙'}]", "{}", 1, 一个项目);
  有项目 = 场景("[{id:'a',name:'离职甲'},{id:'x',name:'接手甲'},{id:'y',name:'接手乙'},{id:'z',name:'接手丙'}]", "{}", 0, 一个项目);
  // p1 内贸、p2 外贸；接手甲只做内贸 → 交给 TA 时 p2 留下
  有别线 = 场景("[{id:'a',name:'离职甲'},{id:'x',name:'接手甲'},{id:'y',name:'接手乙'},{id:'z',name:'接手丙'}]", "{}", 0,
    "[{id:'p1',name:'虚构项目',客户:'同事的客户'},{id:'p2',name:'虚构外贸项目',客户:'同事的客户'}]",
    "{行线:{'c:c1':'内贸','p:p1':'内贸','p:p2':'外贸'},线成员:{内贸:['x','y','z'],外贸:[]}}");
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

for (const width of [1024, 1366]) {
  it(`${width} 宽：级别列在项目列左边、没填显示「—」；平均移交先预览、确认才调`, async () => {
    const { page, errors } = await 开(width, 有候选);
    try {
      await page.locator(".ant-table-tbody tr.ant-table-row").first().waitFor();
      const 表头 = await page.locator(".ant-table-thead th").allInnerTexts();
      expect(表头.map((t) => t.trim()).slice(0, 4)).toEqual(["客户", "级别", "项目", "没沟通"]);
      const 级别格 = await page.locator(".ant-table-tbody tr.ant-table-row td:nth-child(2)").allInnerTexts();
      expect(级别格.map((t) => t.trim())).toEqual(["S", "A", "—", "B", "C", "A", "S"]);
      expect(await 不横滚(page)).toBe(true);
      // 先选一位单独指定的客户（c1），它不参与平均
      const 首行 = page.locator(".ant-table-tbody tr.ant-table-row").first();
      await 首行.locator(".ant-select").click();
      await page.locator(".ant-select-dropdown:visible .ant-select-item-option").filter({ hasText: /^接手丙$/ }).click();
      const 钮 = page.getByRole("button", { name: "平均移交" });
      expect(await 钮.isDisabled()).toBe(false);
      await 钮.click();
      const 框 = page.locator(".ls-ho-avg-pop");
      await 框.waitFor();
      const 字 = await 框.innerText();
      expect(字).toContain("已单独指定接手人的 1 条不动");
      expect(字).toContain("2 条线索");
      // 6 位客户 3 人 → 每人 2 位
      expect(await 框.locator(".ls-ho-avg-row").allInnerTexts()).toEqual(["接手甲：2 位客户", "接手乙：2 位客户", "接手丙：2 位客户"]);
      expect(await 调(page)).toEqual([]);
      expect(await 不横滚(page)).toBe(true);
      await 框.getByRole("button", { name: "平均移交" }).click();
      await expect.poll(() => 调(page)).toEqual([["交接平均", "a", ["x", "y", "z"], ["c1"]]]);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);
}

it("接手人带勾选框、默认全勾；去掉一位后只在剩下的里面分、交接平均只带勾着的", async () => {
  const { page, errors } = await 开(1280, 有候选);
  try {
    await page.locator(".ant-table-tbody tr.ant-table-row").first().waitFor();
    await page.getByRole("button", { name: "平均移交" }).click();
    const 框 = page.locator(".ls-ho-avg-pop");
    await 框.waitFor();
    const 勾 = 框.locator(".ant-checkbox-input");
    expect(await 勾.count()).toBe(3);
    for (let i = 0; i < 3; i++) expect(await 勾.nth(i).isChecked()).toBe(true);
    // 7 位客户 3 人 = 3/2/2；去掉「接手乙」→ 7 位分给 2 人 = 4/3
    await 勾.nth(1).uncheck();
    expect(await 框.locator(".ls-ho-avg-row").allInnerTexts()).toEqual(["接手甲：4 位客户", "接手乙：0 位客户", "接手丙：3 位客户"]);
    await 框.getByRole("button", { name: "平均移交" }).click();
    await expect.poll(() => 调(page)).toEqual([["交接平均", "a", ["x", "z"], []]]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("候选 0 位：平均移交点不了并说明；390 宽级别列折掉、不横滚", async () => {
  const 无 = await 开(1280, 无候选);
  try {
    await 无.page.locator(".ant-table-tbody tr.ant-table-row").first().waitFor();
    const 钮 = 无.page.getByRole("button", { name: "平均移交" });
    expect(await 钮.isDisabled()).toBe(true);
  } finally { await 无.page.close(); }
  const 窄 = await 开(390, 有候选);
  try {
    await 窄.page.locator(".ant-table-tbody tr.ant-table-row").first().waitFor();
    expect(await 窄.page.locator(".ant-table-thead th").allInnerTexts()).not.toContain("级别");
    expect(await 不横滚(窄.page)).toBe(true);
    expect(窄.errors).toEqual([]);
  } finally { await 窄.page.close(); }
}, 60_000);

it("有接手人在公海转回冷却：预览和服务端同一个 平均分配带冷却，每人数量一致，谁都接不了的客户单列提示", async () => {
  const { 平均分配带冷却 } = await import("@/lib/enterprise/handover-average");
  const 级别 = ["S", "A", undefined, "B", "C", "A", "S"];
  const 冷 = new Map([["c1", new Set(["x"])], ["c2", new Set(["x", "y", "z"])], ["c7", new Set(["x", "z"])]]);
  const 服务端 = 平均分配带冷却(级别.map((l, i) => ({ id: `c${i + 1}`, 级别: l })), ["x", "y", "z"], 冷);
  expect(服务端.单列).toEqual(["c2"]);
  const { page, errors } = await 开(1280, 有冷却);
  try {
    await page.locator(".ant-table-tbody tr.ant-table-row").first().waitFor();
    await page.getByRole("button", { name: "平均移交" }).click();
    const 框 = page.locator(".ls-ho-avg-pop");
    await 框.waitFor();
    expect(await 框.locator(".ls-ho-avg-row").allInnerTexts()).toEqual(["x", "y", "z"].map((id, i) => `${["接手甲", "接手乙", "接手丙"][i]}：${服务端.分.get(id)!.length} 位客户`));
    expect(await 框.innerText()).toContain("其中 1 位客户谁都接不了");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

/** 点开平均移交、只留前 n 位接手人，回弹框里的说明和确认按钮的字 */
async function 只勾(page: Page, n: number) {
  await page.locator(".ant-table-tbody tr.ant-table-row").first().waitFor();
  await page.getByRole("button", { name: "平均移交" }).click();
  const 框 = page.locator(".ls-ho-avg-pop");
  await 框.waitFor();
  for (let i = 2; i >= n; i--) await 框.locator(".ant-checkbox-input").nth(i).uncheck();
  return { 框, 说明: await 框.locator("p.ls-ho-avg-p, div.ls-ho-avg-p").innerText(), 钮: (await 框.locator(".ant-modal-footer .ant-btn-primary").innerText()).trim() };
}
const 其余留下 = "2 条线索、1 个在别人客户上的项目不在平均移交里，仍留在 TA 名下";

it("T-0877 只勾 1 位、没有别的在等：服务端走整包「全部交给」，弹框写线索一起走、不写留下", async () => {
  const { page, errors } = await 开(1280, 有项目);
  try {
    const { 说明, 钮 } = await 只勾(page, 1);
    expect(说明).toContain("等同「全部交给」接手甲");
    expect(说明).toContain("2 条线索、1 个在别人客户上的项目也一起走");
    expect(说明).not.toContain("仍留在 TA 名下");
    expect(钮).toBe("全部交给 TA");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("T-0877 只勾 1 位、已有单条在等：服务端只交客户，弹框写线索留下、不写等同全部交给", async () => {
  const { page, errors } = await 开(1280, 有单条);
  try {
    const { 说明, 钮 } = await 只勾(page, 1);
    expect(说明).toContain("7 位客户都交给「接手甲」");
    expect(说明).not.toContain("等同");
    expect(说明).toContain(其余留下);
    expect(钮).toBe("交给 TA");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("T-0877 勾 2 位、3 位：只分客户，线索都写留下（有没有单条在等都一样）", async () => {
  for (const 包 of [有项目, 有单条]) for (const n of [2, 3]) {
    const { page, errors } = await 开(1280, 包);
    try {
      const { 说明, 钮 } = await 只勾(page, n);
      expect(说明).toContain(`轮流发给 ${n} 位成员`);
      expect(说明).toContain(其余留下);
      expect(钮).toBe("平均移交");
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
}, 120_000);

it("T-0877 只勾 1 位走整包、TA 对其中几位客户在冷却：整笔会被拦，弹框照实说、不写「只是这几位不发起」", async () => {
  const { page, errors } = await 开(1280, 有冷却);
  try {
    const { 说明 } = await 只勾(page, 1);
    // 接手甲对 c1、c2、c7 在冷却
    expect(说明).toContain("其中 3 位客户「接手甲」还在公海转回冷却期内，这样交会整笔被拦");
    expect(说明).not.toContain("不会发起");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("T-0877 只勾 1 位走整包、有和 TA 不同业务线的项目：打开后问 交接前留别线，写明留下的，「一起走」里不算它", async () => {
  const { page, errors } = await 开(1280, 有别线);
  try {
    await page.evaluate(() => { Object.assign(window, { __留: { 数: 1, 话: "另有 1 个别线项目留在原负责人名下，请单独交给那条线的人" } }); });
    const { 框, 说明 } = await 只勾(page, 1);
    expect(说明).toContain("2 条线索、1 个在别人客户上的项目也一起走");
    await expect.poll(() => 框.innerText()).toContain("另有 1 个别线项目留在原负责人名下，请单独交给那条线的人");
    // 勾着 3 位、2 位时不走整包，不问；只剩 1 位才问一次
    expect(await page.evaluate(() => Reflect.get(window, "__问"))).toEqual([["a", "x", { 全部: true }]]);
    // 再勾回一位：不走整包，那句收掉
    await 框.locator(".ant-checkbox-input").nth(1).check();
    expect(await 框.innerText()).not.toContain("别线项目留在原负责人名下");
    await 框.locator(".ant-checkbox-input").nth(1).uncheck();
    await expect.poll(() => 框.innerText()).toContain("别线项目留在原负责人名下");
    await 框.getByRole("button", { name: "全部交给 TA" }).click();
    await expect.poll(() => 调(page)).toEqual([["交接平均", "a", ["x"], []]]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("T-1752 只勾 1 位走整包、别人客户上的别线项目：问的是 跨线预看（全部），框里列得出、选完能发起", async () => {
  const { page, errors } = await 开(1280, 有项目);
  try {
    // 页面已经挂上，重挂一次带上预看
    await page.goto("http://src.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: 有项目 });
    await page.evaluate(() => {
      Object.assign(window, { __跨: async () => ({ 能发起: true, 拒: null, 位们: [{ 客户id: "o", 客户名: "同事的客户", 需确认: true, 四样: { 接手人线: "内贸" }, 对象: [{ 种: "项目", id: "p1", 原负责人: "a", 原线: "外贸", 名: "虚构项目" }] }] }) });
      (window as unknown as Record<string, () => void>).__go();
    });
    const { 框 } = await 只勾(page, 1);
    await 框.getByRole("button", { name: "全部交给 TA" }).click();
    const 弹 = page.getByRole("dialog").filter({ has: page.getByTestId("cross-line") });
    expect(await 弹.innerText()).toContain("7 位客户");
    expect(await 弹.innerText()).not.toContain("交给「」");
    await 弹.getByRole("radio", { name: "内贸" }).click();
    await 弹.getByRole("button", { name: "交给 接手甲" }).click();
    await expect.poll(() => 调(page)).toEqual([["交接平均", "a", ["x"], [], undefined, [{ 种: "项目", id: "p1", 原负责人: "a", 原线: "外贸", 新线: "内贸" }], undefined]]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);
