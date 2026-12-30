/**
 * T-1752 离职交接单条的业务线确认框：不用确认的不弹；没选齐不能发；整批两个钮；换人清掉已选；拒 / 没发成写原因；390 点区够大。数据全是编的。
 */
import { 读样式文件 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, 包: string, 样: string;
beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {ConfigProvider, theme} from 'antd';
    import Box, {交前看} from '@/app/(app)/projects/handover/HandoverCrossLine';
    const w=window; w.__发=[]; w.__回=[]; w.__关=0;
    const 名={u2:'接手甲',u3:'接手乙',u4:'接手丙'};
    w.__前=(看)=>交前看(看===undefined?undefined:async()=>{ if(看===null) throw new Error('x'); return 看 }, 'u1','u2',{客户:'a'}).then((x)=>({弹:!!x.弹,确认:x.确认??null}));
    w.__show=(表)=>{ const 预看=async(f,to)=>表[to];
      const 单={对象:{客户:'a'},to:'u2',看:表.u2,人们:[],发:async(给,确认)=>{w.__发.push([给,确认??null]);return w.__回.shift()??{ok:true}},选:()=>{}};
      createRoot(document.getElementById('root')).render(<ConfigProvider theme={{algorithm: document.documentElement.dataset.mode==='dark'?theme.darkAlgorithm:theme.defaultAlgorithm}}>
        <Box 单={单} fromId="u1" 预看={预看} 名={(i)=>名[i]} 问留={async()=>null} 关={()=>{w.__关++}}
          选人={(值,on)=><select aria-label="换接手人" value={值} onChange={(e)=>on(e.target.value)}>{Object.keys(表).map((i)=><option key={i} value={i}>{名[i]}</option>)}</select>}/></ConfigProvider>); };
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, logLevel: "silent" });
  包 = r.outputFiles[0].text;
  样 = ["globals.css", "antd-dark.css", "dark.css"].map(读样式文件).join("") + fs.readFileSync("src/app/(app)/projects/handover/handover.css", "utf8"); // 同 layout.tsx 顺序，深色才是真的
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

type 对象 = [种: "客户" | "项目", id: string, 原线: string | null];
const 看 = (接手人线: string | null, 对象们: 对象[], 拒: string | null = null, 需确认 = true) => ({
  能发起: !拒, 拒,
  位们: [{ 客户id: "a", 客户名: "编造贸易公司", 需确认, 四样: { 接手人线 }, 对象: 对象们.map(([种, id, 原线]) => ({ 种, id, 原负责人: "u1", 原线, 名: 种 === "客户" ? "编造贸易公司" : `样机项目${id}` })) }],
});
const 三处: 对象[] = [["客户", "a", "内贸"], ["项目", "p1", "内贸"], ["项目", "p2", null]];
const 条 = (种: string, id: string, 原线: string | null, 新线: string) => ({ 种, id, 原负责人: "u1", 原线, 新线 });

async function 开(表?: unknown, width = 1280, mode = "light") {
  const page = await browser.newPage({ viewport: { width, height: 844 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://cl.test/**", (r) => r.fulfill({ contentType: "text/html", body: `<html data-mode='${mode}'><meta charset='utf-8'><div id='root'></div></html>` }));
  await page.goto("http://cl.test"); await page.addStyleTag({ content: 样 }); await page.addScriptTag({ content: 包 });
  if (表) await page.evaluate((x) => (Reflect.get(window, "__show") as (x: unknown) => void)(x), 表);
  return { page, errors };
}
const 取 = (page: Page, k: string) => page.evaluate((x) => Reflect.get(window, x), k);
const 主 = (page: Page) => page.locator(".ant-modal-footer .ant-btn-primary");
const 点 = (page: Page, 第: number, 线: string) => page.getByTestId("cross-line-row").nth(第).getByRole("radio", { name: 线 }).click();
const 选中 = (page: Page) => page.locator('[data-testid="cross-line-row"]').evaluateAll((es) => es.map((e) => e.querySelector('[aria-checked="true"]')?.textContent ?? null));

it("点交这行：没开预看 / 问不到 / 不用确认 = 不弹；要选或回拒 = 弹；处处同线按原线带上", async () => {
  const { page } = await 开();
  const 前 = (x: unknown) => page.evaluate((v) => (Reflect.get(window, "__前") as (v: unknown) => unknown)(v === "无" ? undefined : v), x ?? null);
  expect(await page.evaluate(() => (Reflect.get(window, "__前") as () => unknown)())).toEqual({ 弹: false, 确认: null });
  expect(await 前(null)).toEqual({ 弹: false, 确认: null });
  expect(await 前(看("内贸", [["客户", "a", "内贸"]], null, false))).toEqual({ 弹: false, 确认: null });
  expect(await 前(看("内贸", [["客户", "a", "内贸"]]))).toEqual({ 弹: false, 确认: [条("客户", "a", "内贸", "内贸")] });
  expect(await 前(看("外贸", [["客户", "a", "内贸"]]))).toEqual({ 弹: true, 确认: null });
  expect(await 前(看("内贸", [["客户", "a", "内贸"]], "请上级来发起"))).toEqual({ 弹: true, 确认: null });
  await page.close();
});

it("没选齐灰着并说差几处；整批两个钮、选完能改；发出的清单对，成了才关", async () => {
  const { page, errors } = await 开({ u2: 看(null, 三处) });
  await page.getByText("业务线还差 3 处没选").waitFor();
  expect(await 主(page).isDisabled()).toBe(true);
  await page.getByRole("button", { name: "整批选内贸" }).click();
  await page.getByRole("button", { name: "整批选外贸" }).click();
  await 点(page, 2, "内贸");
  await 主(page).click();
  await expect.poll(() => 取(page, "__关")).toBe(1);
  expect(await 取(page, "__发")).toEqual([["u2", [条("客户", "a", "内贸", "外贸"), 条("项目", "p1", "内贸", "外贸"), 条("项目", "p2", null, "内贸")]]]);
  expect(errors).toEqual([]);
  await page.close();
});

it("换接手人：已选全部清掉（线是给原来那位选的）；回拒写原因、不能确认", async () => {
  const { page } = await 开({ u2: 看(null, 三处), u3: 看("内贸", 三处), u4: 看(null, 三处, "请上级来发起") });
  await page.getByRole("button", { name: "整批选外贸" }).click();
  await page.getByLabel("换接手人").selectOption("u3"); // 内贸接手：原来内贸的两处不用选了
  await expect.poll(() => 选中(page)).toEqual([null]);
  await page.getByLabel("换接手人").selectOption("u2"); // 换回来也要重选
  await expect.poll(() => 选中(page)).toEqual([null, null, null]);
  await page.getByText("业务线还差 3 处没选").waitFor();
  await page.getByLabel("换接手人").selectOption("u4");
  await page.getByText("请上级来发起").waitFor();
  expect(await 主(page).isDisabled()).toBe(true);
  await page.close();
});

it("没发成：框不关、写服务端的话，已选的还在，能再发", async () => {
  const { page } = await 开({ u2: 看("外贸", 三处) });
  await page.evaluate(() => { (Reflect.get(window, "__回") as unknown[]).push({ ok: false, error: "接手甲暂停接收" }); });
  await page.getByRole("button", { name: "整批选内贸" }).click();
  await 主(page).click();
  await page.getByRole("alert").filter({ hasText: "接手甲暂停接收" }).waitFor();
  expect(await 取(page, "__关")).toBe(0);
  expect(await 选中(page)).toEqual(["内贸", "内贸", "内贸"]);
  await 主(page).click();
  await expect.poll(() => 取(page, "__关")).toBe(1);
  await page.close();
});

it("交接框每行写现在和接手人的业务线（两边都做照写）；别人客户上的项目写客户负责人不变", async () => {
  const 有客户 = await 开({ u2: 看("内贸", [["客户", "a", "外贸"]]) });
  await expect.poll(() => 有客户.page.getByTestId("cross-line-row").innerText()).toContain("现在 外贸 · 接手人 内贸 → 转后");
  expect(await 有客户.page.getByTestId("cross-line").innerText()).not.toContain("客户负责人不变");
  await 有客户.page.close();
  const 只项目 = await 开({ u2: 看(null, [["项目", "p1", null]]) });
  await expect.poll(() => 只项目.page.getByTestId("cross-line-row").innerText()).toContain("现在 没标 · 接手人 两边都做 → 转后");
  await 只项目.page.getByTestId("cross-line-group").getByText("客户负责人不变").waitFor();
  await 只项目.page.close();
});

it.each([[1280, "light"], [1280, "dark"], [390, "light"]] as const)("%i %s：不横滚，按钮不盖住最后一行", async (w, mode) => {
  const { page, errors } = await 开({ u2: 看(null, [...三处, ["项目", "p3", "外贸"], ["项目", "p4", "外贸"]]) }, w, mode);
  await 点(page, 4, "内贸");
  await page.waitForTimeout(400); // 等弹框动画完
  const 尺 = await page.evaluate(() => {
    const 底 = document.querySelector(".ant-modal-footer")!.getBoundingClientRect().top;
    const 身 = document.querySelector(".ho-xl-body")!.getBoundingClientRect().bottom;
    const 小 = [...document.querySelectorAll(".ho-xl .csq-chip, .ho-xl .ant-modal-footer .ant-btn")].map((e) => (e as HTMLElement).offsetHeight);
    const 截 = [...document.querySelectorAll(".ho-xl .csq-chip")].filter((e) => e.scrollWidth > e.clientWidth).length;
    return { 截, 横: document.documentElement.scrollWidth - window.innerWidth, 盖: 身 - 底, 最小: Math.min(...小) };
  });
  expect(尺.横).toBeLessThanOrEqual(0);
  expect(尺.盖).toBeLessThanOrEqual(1);
  expect(尺.截).toBe(0);
  if (w === 390) expect(尺.最小).toBeGreaterThanOrEqual(44);
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/T-1752-单条-${w}-${mode}.png` });
  expect(errors).toEqual([]);
  await page.close();
});

// ---- 「全部交给」整批：走整页 HandoverView ----
const 页插件: Plugin = { name: "t1752-all", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/settings\/actions$/, "export const deactivateUser=async()=>({ok:true});");
  const 记 = "const 记=(名)=>async(...x)=>{(window.__调=window.__调||[]).push([名,...x]);return (window.__回||[]).shift()??{ok:true,message:'好了'}};";
  stub(/^\.\/actions$/, `${记}export const 交接分线=记('交接分线'),交接客户=记('交接客户'),交接项目=记('交接项目'),交接全部=记('交接全部'),交接平均=记('交接平均'),交接人工指定=记('交接人工指定');`);
  stub(/handover-actions$/, "export const 确认交接=async()=>({ok:true}),撤回交接=确认交接,拒收交接=确认交接,改接手人=确认交接;");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
let 页包: Promise<string> | undefined;
const 打页 = () => (页包 ??= build({ stdin: { loader: "tsx", resolveDir: process.cwd(), contents: `
  import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider,theme} from 'antd';import zhCN from 'antd/locale/zh_CN';
  import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
  import HandoverView from '@/app/(app)/projects/handover/HandoverView';
  window.__go=(n,要确认)=>{
    const 客户=Array.from({length:n},(_,i)=>({id:'c'+i,name:'编造样机贸易公司'+(i+1),项目数:0}));
    const 线=(i)=>i%2?'外贸':'内贸';
    const 人们=[{id:'a',name:'离职甲',上级:'上级甲',交接中:false,单条等确认:0,客户,项目:[],其余:{线索:1,渠道:0,主渠道:0,待办:0}}];
    const 同线={行线:Object.fromEntries(客户.map((c,i)=>['c:'+c.id,线(i)])),线成员:{内贸:['x','y'],外贸:['y','z']}};
    const 候选=[{id:'x',name:'接手甲',线:'内贸'},{id:'y',name:'接手乙',线:'两边都做'},{id:'z',name:'接手丙',线:'外贸'}];
    const 预看=async(f,to,对象)=>{window.__看=对象;return {能发起:true,拒:null,位们:客户.map((c,i)=>({客户id:c.id,客户名:c.name,需确认:要确认,四样:{接手人线:null},对象:[{种:'客户',id:c.id,原负责人:'a',原线:线(i),名:c.name}]}))}};
    // 平均：第 i 位客户轮流给；__漏 = 名单变了、少最后一位
    const 平均预看=async(f,to,排,筛)=>{(window.__平看=window.__平看||[]).push([f,to,排,筛??null]);const 批=window.__漏?客户.slice(0,-1):客户;
      if(window.__等)await new Promise((r)=>{window.__放=r});const 归=(i)=>to[(i+(window.__错位||0)*(window.__半?i%2:1))%to.length],人线=(id)=>id==='x'?'内贸':id==='z'?'外贸':null;
      return {能发起:true,拒:null,单列:[],分法:to.map((t)=>({接手人:t,客户:批.filter((_,i)=>归(i)===t).map((c)=>c.id)})),
        位们:批.map((c,i)=>({客户id:c.id,客户名:c.name,需确认:要确认,四样:{接手人线:人线(归(i))},对象:[{种:'客户',id:c.id,原负责人:'a',原线:线(i),名:c.name}]}))}};
    createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN} theme={{algorithm:document.documentElement.dataset.mode==='dark'?theme.darkAlgorithm:theme.defaultAlgorithm}}><App><BusinessProvider value={DEFAULT_BUSINESS}>
      <HandoverView 人们={人们} 候选={候选} 平均候选={{a:候选}} 同线={同线} 项目模式={false} 系统管理员 下属={[]} 跨线预看={预看} 平均预看={平均预看}/></BusinessProvider></App></ConfigProvider>);
  };
` }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [页插件], logLevel: "silent" }).then((r) => r.outputFiles[0].text));

async function 开页(n: number, 要确认: boolean, width = 1280, mode = "light") {
  const { page, errors } = await 开(undefined, width, mode);
  await page.goto("http://cl.test"); // 换成整页的包
  await page.addStyleTag({ content: 样 }); await page.addScriptTag({ content: await 打页() });
  await page.evaluate(([a, b]) => (Reflect.get(window, "__go") as (a: unknown, b: unknown) => void)(a, b), [n, 要确认] as const);
  await page.locator(".ls-ho-avg").first().waitFor();
  return { page, errors };
}
async function 选全部(page: Page) {
  await page.locator(".ant-card-body > div").filter({ has: page.getByRole("button", { name: "全部交给", exact: true }) }).locator(".ant-select").click();
  await page.locator(".ant-select-dropdown:visible .ant-select-item-option").filter({ hasText: "接手乙 · 两边都做" }).click();
  await page.getByRole("button", { name: "全部交给", exact: true }).click();
}

it("两条线都有：分线交给和「全部交给」都在；不用确认的不弹业务线框，和原来一样", async () => {
  const { page, errors } = await 开页(2, false);
  await 选全部(page);
  const 弹 = page.locator(".ant-modal:visible");
  expect(await 弹.innerText()).not.toContain("留在原处");
  expect(await page.getByTestId("cross-line").count()).toBe(0);
  await 弹.getByRole("button", { name: "全部交给" }).click();
  await expect.poll(() => 取(page, "__调")).toEqual([["交接全部", "a", "y"]]); // 不用确认：和原来一样两个参数
  expect(errors).toEqual([]);
  await page.close();
}, 60_000);

it.each([[1280, "light"], [390, "light"], [1280, "dark"]] as const)("整批 30 位 %i %s：框内滚动、按钮和还差几处一直看得见；没发成框不关、已选留着", async (w, mode) => {
  const { page, errors } = await 开页(30, true, w, mode);
  await 选全部(page);
  expect(await 取(page, "__看")).toEqual({ 全部: true });
  await page.getByText("业务线还差 30 处没选").waitFor();
  const 框 = page.locator(".ant-modal.ho-xl");
  await 框.getByText("把「离职甲」名下的全部交给「接手乙」").waitFor();
  for (const t of ["一起走", "之后", "不动"]) expect(await 框.getByText(t, { exact: true }).count()).toBe(1);
    expect(await 框.innerText()).not.toContain("留在原处");
  await page.waitForTimeout(400); // 等弹框动画完
  const 尺 = () => page.evaluate(() => {
    const 身 = document.querySelector(".ho-xl-body")!;
    const 脚 = document.querySelector(".ho-xl .ant-modal-footer")!.getBoundingClientRect();
    const 标 = document.querySelector(".ho-xl .ant-modal-title")!.getBoundingClientRect();
    return { 滚: 身.scrollHeight > 身.clientHeight, 出底: 脚.bottom - window.innerHeight, 出顶: -标.top, 盖: 身.getBoundingClientRect().bottom - 脚.top,
      横: document.documentElement.scrollWidth - window.innerWidth,
      最小: Math.min(...[...document.querySelectorAll(".ho-xl .csq-chip, .ho-xl .ant-modal-footer .ant-btn")].map((e) => (e as HTMLElement).offsetHeight)) };
  });
  const r = await 尺();
  expect(r.滚).toBe(true);
  expect(Math.max(r.出底, r.出顶, r.横)).toBeLessThanOrEqual(0);
  expect(r.盖).toBeLessThanOrEqual(1);
  if (w === 390) expect(r.最小).toBeGreaterThanOrEqual(44);
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/T-1752-整批-${w}-${mode}.png` });
  await page.getByRole("button", { name: "整批选内贸" }).click();
  await page.evaluate(() => { Reflect.set(window, "__回", [{ ok: false, error: "接手乙暂停接收" }]); });
  await 主(page).click();
  await page.getByRole("alert").filter({ hasText: "接手乙暂停接收" }).last().waitFor();
  await 框.waitFor();
  expect((await 选中(page)).filter((x) => x === "内贸")).toHaveLength(30);
  await 主(page).click();
  await expect.poll(() => 框.count()).toBe(0);
  const 调 = (await 取(page, "__调")) as unknown[][];
  expect(调).toHaveLength(2);
  expect((调[1][4] as unknown[]).length).toBe(30);
  expect(errors).toEqual([]);
  await page.close();
}, 90_000);

it.each([1280, 390])("全部交给 %i：没选业务线点不了并说原因；没发成不写已交；发成写服务端回的位数和个数，不横滚", async (w) => {
  const { page, errors } = await 开页(2, true, w);
  await 选全部(page);
  await page.getByText("业务线还差 2 处没选").waitFor();
  expect(await 主(page).isDisabled()).toBe(true);
  await page.getByRole("button", { name: "整批选内贸" }).click();
  await page.evaluate(() => { Reflect.set(window, "__回", [{ ok: false, error: "接手乙暂停接收" }, { ok: true, message: "已把 2 位客户、3 个项目 交给 接手乙，等 TA 确认后才转过去" }]); });
  await 主(page).click();
  await page.getByRole("alert").filter({ hasText: "接手乙暂停接收" }).last().waitFor();
  expect(await page.getByTestId("ho-left-line").count()).toBe(0);
  expect(await page.locator("body").innerText()).not.toContain("已把");
  await 主(page).click();
  await page.getByTestId("ho-left-line").filter({ hasText: "已把 2 位客户、3 个项目 交给 接手乙" }).waitFor();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  expect(errors).toEqual([]);
  await page.close();
}, 60_000);

async function 点平均(page: Page) {
  await page.locator(".ls-ho-avg").first().click();
  await page.locator(".ls-ho-avg-pop:visible").waitFor();
  await page.locator(".ls-ho-avg-pop .ant-btn-primary").click();
}

it("平均移交：不用确认的不弹，参数和原来一样；两条线都有也能点开，说清会混着分", async () => {
  const { page, errors } = await 开页(4, false);
  await page.locator(".ls-ho-avg").first().click();
  await page.locator(".ls-ho-avg-pop").getByText("内贸 2 位、外贸 2 位会混着分", { exact: false }).waitFor();
  await page.locator(".ls-ho-avg-pop .ant-btn-primary").click();
  await expect.poll(() => 取(page, "__调")).toEqual([["交接平均", "a", ["x", "y", "z"], []]]);
  expect(await page.getByTestId("cross-line").count()).toBe(0);
  expect(errors).toEqual([]);
  await page.close();
}, 60_000);

it("平均移交只有一条线时：别线的人列在后面、默认不勾，勾上才分", async () => {
  const { page, errors } = await 开页(1, false);
  await page.locator(".ls-ho-avg").first().click();
  const 行 = page.locator(".ls-ho-avg-pop .ls-ho-avg-row");
  expect(await 行.allInnerTexts()).toEqual(["接手甲 · 内贸：1 位客户", "接手乙 · 两边都做：0 位客户", "接手丙 · 外贸：0 位客户"]);
  const 勾 = 行.getByRole("checkbox");
  expect(await 勾.evaluateAll((es) => es.map((e) => (e as HTMLInputElement).checked))).toEqual([true, true, false]);
  await 勾.nth(2).check();
  await page.locator(".ls-ho-avg-pop .ant-btn-primary").click();
  await expect.poll(() => 取(page, "__调")).toEqual([["交接平均", "a", ["x", "y", "z"], []]]);
  expect(errors).toEqual([]);
  await page.close();
}, 60_000);

it.each([[1280, "light"], [390, "light"], [1280, "dark"]] as const)("平均移交要确认 %i %s：按接手人分组；分法变了框不关、重看、已选留着；带确认和分法", async (w, mode) => {
  const { page, errors } = await 开页(9, true, w, mode);
  await 点平均(page);
  const 框 = page.locator(".ant-modal.ho-xl");
  await 框.getByText("平均移交给 3 位").first().waitFor();
  expect(await 框.locator(".cl-taker").allInnerTexts()).toEqual(["交给「接手甲」", "交给「接手乙」", "交给「接手丙」"]);
  expect(await 框.getByText("接手人", { exact: true }).count()).toBe(0); // 这里不能换人
  await page.waitForTimeout(400);
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/T-1752-平均-${w}-${mode}.png` });
  await page.getByRole("button", { name: "整批选内贸" }).click();
  await page.evaluate(() => { Reflect.set(window, "__回", [{ ok: false, error: "名单刚变过，请重新看一下" }]); Reflect.set(window, "__漏", true); });
  await 主(page).click();
  await page.getByRole("alert").filter({ hasText: "名单刚变过" }).last().waitFor();
  await expect.poll(async () => ((await 取(page, "__平看")) as unknown[]).length).toBe(2);
  const 剩 = await 选中(page);
  expect(剩.length).toBeGreaterThan(0);
  expect(剩.every((x) => x === "内贸")).toBe(true);
  await 主(page).click();
  await expect.poll(() => 框.count()).toBe(0);
  const 调 = (await 取(page, "__调")) as unknown[][];
  expect(调[1].slice(0, 5)).toEqual(["交接平均", "a", ["x", "y", "z"], [], undefined]);
  expect((调[0][5] as unknown[]).length).toBe(9);
  expect((调[1][5] as unknown[]).length).toBe(8); // 重看后少一位，只带还在的
  expect((调[1][6] as { 客户: string[] }[]).flatMap((g) => g.客户)).toHaveLength(8);
  expect(errors).toEqual([]);
  await page.close();
}, 90_000);

it("平均移交重看后：每位都换了接手人就全部清掉；一起走的位数跟着最近一次", async () => {
  const { page, errors } = await 开页(9, true);
  await 点平均(page);
  const 框 = page.locator(".ant-modal.ho-xl");
  await 框.getByText("9 位客户，连同", { exact: false }).waitFor();
  await page.getByRole("button", { name: "整批选内贸" }).click();
  await page.evaluate(() => { Reflect.set(window, "__回", [{ ok: false, error: "名单刚变过，请重新看一下" }]); Reflect.set(window, "__错位", 1); Reflect.set(window, "__漏", true); });
  await 框.locator(".ant-modal-footer .ant-btn-primary").click();
  await 框.getByText("8 位客户，连同", { exact: false }).waitFor();
  expect((await 选中(page)).every((x) => x === null)).toBe(true); // 每位都换了人
  expect(await 框.locator(".ant-modal-footer .ant-btn-primary").isDisabled()).toBe(true);
  expect(errors).toEqual([]);
  await page.close();
}, 60_000);

it.each([[false, "不用确认"], [true, "要确认"]] as const)("平均移交还在核对就点取消（%s %s）：不发起、不再弹框", async (要确认, _名) => {
  const { page, errors } = await 开页(4, 要确认);
  await page.evaluate(() => { Reflect.set(window, "__等", true); });
  await page.locator(".ls-ho-avg").first().click();
  const 框 = page.locator(".ls-ho-avg-pop");
  await 框.locator(".ant-btn-primary").click();
  await expect.poll(() => 取(page, "__放").then(() => page.evaluate(() => typeof Reflect.get(window, "__放")))).toBe("function");
  expect(await 框.getByRole("checkbox").first().isDisabled()).toBe(true);
  await 框.getByRole("button", { name: /取\s*消/ }).click();
  await page.evaluate(() => { (Reflect.get(window, "__放") as () => void)(); });
  await page.waitForTimeout(500);
  expect(await 取(page, "__调")).toBeUndefined();
  expect(await page.locator(".ant-modal.ho-xl").count()).toBe(0);
  expect(errors).toEqual([]);
  await page.close();
}, 60_000);

it("平均移交重看后：只有换了接手人的那几位清掉，没换的留着", async () => {
  const { page, errors } = await 开页(9, true);
  await 点平均(page);
  const 框 = page.locator(".ant-modal.ho-xl");
  await 框.getByText("9 位客户，连同", { exact: false }).waitFor();
  await page.getByRole("button", { name: "整批选内贸" }).click();
  const 先 = (await 选中(page)).filter((x) => x === "内贸").length;
  await page.evaluate(() => { Reflect.set(window, "__回", [{ ok: false, error: "名单刚变过，请重新看一下" }]); Reflect.set(window, "__错位", 1); Reflect.set(window, "__半", true); });
  await 框.locator(".ant-modal-footer .ant-btn-primary").click();
  await 框.getByText("名单刚变过", { exact: false }).waitFor();
  await expect.poll(async () => (await 选中(page)).filter((x) => x === null).length).toBeGreaterThan(0);
  const 后 = await 选中(page);
  expect(后.filter((x) => x === "内贸").length).toBeGreaterThan(0);
  expect(后.filter((x) => x === "内贸").length).toBeLessThan(先);
  expect(errors).toEqual([]);
  await page.close();
}, 60_000);
