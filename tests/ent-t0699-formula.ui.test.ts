/**
 * T-0699 U3 界面：设置页拼公式、试算、保存；提成卡按公式显示。人、费用、数都是编的。
 *   选「按公式」→ 拼 → 白话跟着变 → 填数试算 → 才能保存；交上去带看到的版本和口径；这张卡自己的「保存」不带公式
 *   哪一行不对写在那一行下面、保存灰着说原因；算不出写缺什么，不摆 0
 *   没给公式数据（不能配的人）：没有拼的入口，也不摆任何算式
 *   提成卡：算式 + 各行金额；藏底价的人只有合计
 *   390 / 1024 / 1280 / 1366 不横滚；键盘能拼
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, 包: string;
const 桩: Plugin = { name: "t0699u3", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){}});export const usePathname=()=>'/x';export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/commission-formula-actions$/, "export const 存提成公式=async x=>{(window.__公式??=[]).push(x);return window.__回??{ok:true,变了:true}};");
  stub(/commission-actions$/, "const f=async()=>({ok:true});export const 改按人提成比例=async x=>{(window.__按人??=[]).push(x);return{ok:true,变了:true}};export const 存项目底价=f,存提成分配=f,更正实际提成=f;");
  stub(/(^|\/)\.\.\/actions$/, "const f=async()=>({ok:true});export const 标项目提成已线下结清=f,判项目提成待判定=f;");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  包 = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import Card from '@/app/(app)/settings/seg/PerUserRates';
    import {ProjectCommissionCard} from '@/app/(app)/projects/[id]/ProjectCommission';
    import {试算公式,公式白话,底价溢价公式} from '@/lib/project/commission-formula-words';
    const root=createRoot(document.getElementById('root'));
    const 壳=(x)=>root.render(<ConfigProvider locale={zhCN}><App><div style={{padding:12}}>{x}</div></App></ConfigProvider>);
    const 人们=[{id:'u1',name:'甲同学',范围:'内贸'},{id:'u2',name:'乙同学',范围:'外贸'}];
    const 费用们=[{id:'f1',name:'打样费'+'很长的名字'.repeat(6),enabled:true},{id:'f2',name:'旧费用',enabled:false}];
    const 存着={版本:3,...底价溢价公式(2,30)};
    window.__设=({比例={},按人={},给=true,能改=true}={})=>壳(<Card 三套={{内贸:{底价比例:2,溢价比例:30},外贸:{底价比例:3,溢价比例:40},不限:{底价比例:2,溢价比例:30}}} 人们={人们} 比例={比例} 开关={{每人选:true,隐底价:false}}
      公式={给?{按人:按人==='存着'?{u1:{公式:存着,版本:3}}:按人,费用们,看不到:{u1:['f1']}}:undefined} 能改={能改} 忙={false} 存={async f=>f()}/>);
    window.__卡=(改={},式改={})=>{
      const 快照=试算公式(底价溢价公式(2,30),{结算金额:100000,底价:70000},费用们).快照;
      壳(<ProjectCommissionCard projectId='p1' 忙={false} 跑={async()=>true} 底价叫='结算底价' 结算开 订单阶段 t={{币种:'CNY',成交币种:'CNY',成交金额:100000,项目底价:70000,比例:{底价比例:2,溢价比例:30},范围:'不限',单设:null,预估:null,实际:null,
        每人:[{userId:'u1',name:'甲同学',比例:100,金额:10400,组长:true}],组员:[],分配:{},线下结清:null,待判定:null,口径:'公式',结算金额比例:null,结算金额预估:null,结算金额实际:null,
        公式:{算式:公式白话(底价溢价公式(2,30),费用们),用底价:true,预估:{合计:10400,快照},...(式改==='固定'?{实际:{成交金额:100000,合计:10400,固定于:'x',快照}}:式改)},...改}}/>);
    };
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [桩], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 用(fn: (page: Page) => Promise<void>, 画: string, 参: unknown[] = [], width = 1280) {
  const page = await browser.newPage({ viewport: { width, height: 1000 } }); page.setDefaultTimeout(6000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://f.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://f.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: 包 });
  await 画图(page, 画, 参);
  try { await fn(page); expect(errors).toEqual([]); } finally { await page.close(); }
}
/** React 画完要过一两帧：等两帧再看，不然看到的是上一张 */
const 画图 = (page: Page, 画: string, 参: unknown[]) => page.evaluate(async ([k, a]) => {
  (window as unknown as Record<string, (...x: unknown[]) => void>)[k as string](...(a as unknown[]));
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
}, [画, 参] as const);
const 选 = async (page: Page, 框: string, 项: string) => {
  await page.getByRole("combobox", { name: 框, exact: true }).click();
  await page.locator(".ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option").filter({ hasText: 项 }).first().click();
  await page.waitForFunction(() => !document.querySelector(".ant-select-dropdown:not(.ant-select-dropdown-hidden)")); // 收完再点下一个
};
const 填 = async (page: Page, 框: string, v: string) => { const x = page.getByLabel(框, { exact: true }); await x.fill(v); await x.blur(); };
const 取 = (page: Page, k: string) => page.evaluate((x) => Reflect.get(window, x) ?? null, k);
const 不横滚 = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const 存键 = (page: Page) => page.getByRole("button", { name: "保存公式" });

it("从没配过：拼 → 白话 → 试算 → 确认保存；交的是公式和看到的（没存过、底价口径）", () => 用(async (page) => {
  await 选(page, "甲同学 结算口径", "按公式");
  const 块 = page.getByTestId("commission-formula");
  expect(await 块.innerText()).toContain("第 1 行：还没选要算的项");
  expect(await 存键(page).isDisabled()).toBe(true);
  await 选(page, "甲同学 第 1 行 第 1 项", "结算金额");
  await 填(page, "甲同学 第 1 行比例", "5");
  await page.getByRole("button", { name: "甲同学 第 1 行加一项" }).click();
  expect(await 块.innerText()).toContain("第 1 行：还没选要算的项");
  await 选(page, "甲同学 第 1 行 第 2 项", "打样费");
  expect(await page.getByTestId("formula-words").innerText()).toMatch(/^提成 = （结算金额减打样费.*）的 5%$/);
  expect(await 块.innerText()).toMatch(/甲同学看不到费用项「打样费/);
  expect(await page.getByTestId("formula-trial").innerText()).toContain("还缺结算金额");
  expect(await 存键(page).isDisabled(), "没试算不能存").toBe(true);
  await 填(page, "甲同学 试算结算金额", "10000");
  const 试 = await page.getByTestId("formula-trial").innerText();
  expect(试).toContain("（没填，按 0）");
  expect(试).toContain("= 500");
  await 存键(page).click();
  await page.locator(".ant-modal").getByText("以后按这个公式算").waitFor();
  await page.getByRole("button", { name: "确认保存" }).click();
  await page.waitForFunction(() => Reflect.get(window, "__公式"));
  expect(await 取(page, "__公式")).toEqual([{ u1: { 公式: { 行: [{ 项们: [{ 项: "结算金额", 号: "+" }, { 项: "费用:f1", 号: "-" }], 比例: 5 }], 下限: null, 上限: null }, 看到的: { 版本: null, 口径: "底价" } } }]);
  expect(await 取(page, "__按人")).toBeNull();
}, "__设"));

it("已经按公式的：改了才能存，带版本 3；别人先改过，原因显示出来、拼的还在；存成后刷新就收干净", () => 用(async (page) => {
  const 底 = { 比例: { u1: { 口径: "公式" } }, 按人: "存着" };
  await 画图(page, "__设", [底]);
  expect(await page.getByTestId("formula-words").innerText()).toBe("提成 = 结算底价的 2%，加上（结算金额减结算底价）的 30%");
  await 填(page, "甲同学 试算结算金额", "100000"); await 填(page, "甲同学 试算结算底价", "70000");
  expect(await page.getByTestId("formula-trial").innerText()).toContain("= 10,400");
  expect(await 存键(page).isDisabled(), "没改过").toBe(true);
  await 填(page, "甲同学 最高提成", "5000");
  expect(await page.getByTestId("formula-trial").innerText()).toContain("按最高提成 5,000 元算");
  await page.evaluate(() => Reflect.set(window, "__回", { ok: false, error: "甲同学的公式刚被别人改过，没存；请刷新页面再改" }));
  await 存键(page).click();
  await page.getByRole("button", { name: "确认保存" }).click();
  await page.getByText("刚被别人改过").first().waitFor();
  expect((await 取(page, "__公式") as { u1: { 看到的: unknown } }[])[0].u1.看到的).toEqual({ 版本: 3, 口径: "公式" });
  await page.locator(".ant-modal").getByRole("button", { name: /取\s*消/ }).click();
  expect(await page.getByLabel("甲同学 最高提成").inputValue()).toMatch(/^5,?000/);
  // 库里换成了刚拼的这份：草稿收掉
  await 画图(page, "__设", [{ 比例: { u1: { 口径: "公式" } }, 按人: { u1: { 版本: 4, 公式: { 版本: 4, 行: [{ 项们: [{ 项: "底价", 号: "+" }], 比例: 2 }, { 项们: [{ 项: "结算金额", 号: "+" }, { 项: "底价", 号: "-" }], 比例: 30 }], 下限: null, 上限: 5000 } } } }]);
  await page.getByRole("button", { name: "撤销改动" }).waitFor({ state: "detached" });
}, "__设"));

it("哪一行不对写在哪一行；同一项不能选两次；停用的费用项点名；撤销回到原来的口径", () => 用(async (page) => {
  await 选(page, "甲同学 结算口径", "按公式");
  await page.getByRole("button", { name: "套用「底价 + 溢价」" }).click();
  expect(await page.getByTestId("formula-words").innerText(), "比例带业务线那一套").toContain("结算底价的 2%");
  await 填(page, "甲同学 第 2 行比例", "");
  expect(await page.getByTestId("formula-line-err").allInnerTexts()).toEqual(["第 2 行：比例要填 0–100，最多两位小数"]);
  await page.getByRole("combobox", { name: "甲同学 第 2 行 第 2 项", exact: true }).click();
  expect(await page.locator(".ant-select-item-option-disabled").filter({ hasText: "结算金额" }).count()).toBe(1);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "撤销改动" }).click();
  expect(await page.getByTestId("commission-formula").count()).toBe(0);
  await 画图(page, "__设", [{ 比例: { u1: { 口径: "公式" } }, 按人: { u1: { 版本: 1, 公式: { 版本: 1, 行: [{ 项们: [{ 项: "费用:f2", 号: "+" }], 比例: 1 }], 下限: null, 上限: null } } } }]);
  expect(await page.getByTestId("formula-line-err").innerText()).toContain("「旧费用」已停用");
  await 画图(page, "__设", [{ 比例: { u1: { 口径: "公式" } }, 按人: { u1: { 版本: 2, 公式: "坏" } } }]);
  await page.getByText("存着的公式认不出来").waitFor();
}, "__设"));

it("别人的比例一起改：这张卡的保存只交比例；从公式换走带看到的口径", () => 用(async (page) => {
  await 画图(page, "__设", [{ 比例: { u1: { 口径: "公式" } }, 按人: "存着" }]);
  await 填(page, "甲同学 第 1 行比例", "9");
  await 填(page, "乙同学 底价提成比例", "4");
  await page.getByRole("button", { name: /^保\s*存$/ }).click();
  await page.waitForFunction(() => Reflect.get(window, "__按人"));
  expect(await 取(page, "__按人")).toEqual([{ u2: { 底价比例: 4 } }]);
  expect(await page.getByLabel("甲同学 第 1 行比例").inputValue(), "公式草稿还在").toBe("9.00");
  await 选(page, "甲同学 结算口径", "按结算金额");
  await page.waitForTimeout(1600); // 「已保存」放完
  await page.getByRole("button", { name: /^保\s*存$/ }).click();
  await page.waitForFunction(() => (Reflect.get(window, "__按人") as unknown[]).length > 1);
  expect((await 取(page, "__按人") as unknown[])[1]).toMatchObject({ u1: { 口径: "结算金额", 看到的口径: "公式" } });
}, "__设"));

it("改了口径没存、页面刷新时别人已把他配成公式：保存不带看到的口径（服务端会拒）；放弃后重新选的才带", () => 用(async (page) => {
  await 选(page, "甲同学 结算口径", "按结算金额");
  await 填(page, "甲同学 结算金额提成比例", "5");
  await 画图(page, "__设", [{ 比例: { u1: { 口径: "公式" }, u2: { 底价比例: 4 } }, 按人: "存着" }]);
  const 保存 = page.getByRole("button", { name: /^保\s*存$/ });
  await 保存.click();
  await page.waitForFunction(() => Reflect.get(window, "__按人"));
  expect(await 取(page, "__按人")).toEqual([{ u1: { 口径: "结算金额", 结算金额比例: 5 } }]);
  await page.waitForTimeout(1600); // 「已保存」放完
  await page.getByRole("button", { name: "撤销改动" }).click();
  await page.getByTestId("commission-formula").waitFor();
  await 选(page, "甲同学 结算口径", "按结算金额");
  await 填(page, "甲同学 结算金额提成比例", "6");
  await 保存.click();
  await page.waitForFunction(() => (Reflect.get(window, "__按人") as unknown[]).length > 1);
  expect((await 取(page, "__按人") as unknown[])[1]).toEqual({ u1: { 口径: "结算金额", 结算金额比例: 6, 看到的口径: "公式" } });
}, "__设"));

it("选了「按公式」没存、页面刷新时别人已改了口径：存公式带的是动手时的版本和口径", () => 用(async (page) => {
  await 选(page, "甲同学 结算口径", "按公式");
  await 画图(page, "__设", [{ 比例: { u1: { 口径: "结算金额", 结算金额比例: 4 } }, 按人: "存着" }]);
  const 存 = async () => { await 存键(page).click(); await page.getByRole("button", { name: "确认保存" }).click(); };
  await 填(page, "甲同学 试算结算金额", "100000"); await 填(page, "甲同学 试算结算底价", "70000");
  await 存();
  await page.waitForFunction(() => Reflect.get(window, "__公式"));
  await page.locator(".ant-modal").waitFor({ state: "hidden" });
  await 填(page, "甲同学 第 1 行比例", "9");
  await 存();
  await page.waitForFunction(() => (Reflect.get(window, "__公式") as unknown[]).length > 1);
  expect((await 取(page, "__公式") as { u1: { 看到的: unknown } }[]).map((x) => x.u1.看到的)).toEqual([{ 版本: null, 口径: "底价" }, { 版本: null, 口径: "底价" }]);
}, "__设"));

it("只改了公式：底部「保存」灰着说在哪存；比例认不出时，同一行没选项也照说", () => 用(async (page) => {
  await 选(page, "甲同学 结算口径", "按公式");
  const 保存 = page.getByRole("button", { name: /^保\s*存$/ });
  expect(await 保存.isDisabled()).toBe(true);
  await 保存.hover({ force: true });
  await page.getByText("公式在各人那块单独保存").waitFor();
  await 填(page, "甲同学 第 1 行比例", "abc");
  expect(await page.getByTestId("formula-line-err").allInnerTexts()).toEqual(["第 1 行：还没选要算的项"]);
  await 选(page, "甲同学 第 1 行 第 1 项", "结算金额");
  expect(await page.getByTestId("formula-line-err").count(), "比例的错框旁边已经说了").toBe(0);
}, "__设"));

it("没给公式数据、不能改：没有拼的入口，不露算式", () => 用(async (page) => {
  await 画图(page, "__设", [{ 比例: { u1: { 口径: "公式" } }, 给: false, 能改: false }]);
  await page.getByText("公式只有总管理或财务看得到").waitFor();
  expect(await page.getByTestId("commission-formula").count()).toBe(0);
  expect(await 存键(page).count()).toBe(0);
}, "__设"));

it("只用键盘：选项、加减、填比例", () => 用(async (page) => {
  await 选(page, "甲同学 结算口径", "按公式");
  await page.getByRole("combobox", { name: "甲同学 第 1 行 第 1 项", exact: true }).focus();
  await page.keyboard.press("ArrowDown"); await page.keyboard.press("Enter");
  await page.getByLabel("甲同学 第 1 行比例").focus(); await page.keyboard.type("3");
  expect(await page.getByTestId("formula-words").innerText()).toBe("提成 = 结算金额的 3%");
  await page.getByRole("button", { name: "甲同学 再加一行" }).focus(); await page.keyboard.press("Enter");
  expect(await page.getByTestId("formula-line").count()).toBe(2);
}, "__设"));

it.each([390, 1024, 1280, 1366])("%ipx：拼装器（长费用名）和提成卡都不横滚", (w) => 用(async (page) => {
  await 选(page, "甲同学 结算口径", "按公式");
  await page.getByRole("button", { name: "套用「底价 + 溢价」" }).click();
  await page.getByRole("button", { name: "甲同学 第 2 行加一项" }).click();
  await 选(page, "甲同学 第 2 行 第 3 项", "打样费");
  await 填(page, "甲同学 试算结算金额", "100000"); await 填(page, "甲同学 试算结算底价", "70000");
  expect(await 不横滚(page)).toBe(true);
  if (process.env.T0699_SHOT) await page.screenshot({ path: `${process.env.T0699_SHOT}/U3-设置-${w}.png`, fullPage: true });
  await 画图(page, "__卡", [{}, "固定"]);
  await page.getByTestId("commission-formula-lines").waitFor();
  expect(await 不横滚(page)).toBe(true);
  if (process.env.T0699_SHOT) await page.screenshot({ path: `${process.env.T0699_SHOT}/U3-提成卡-${w}.png`, fullPage: true });
}, "__设", [], w));

it("提成卡：按公式、算式、各行金额；用底价才摆底价；没有溢价行", () => 用(async (page) => {
  const 文 = (await page.locator(".ant-card").innerText()).replaceAll("¥ ", "¥").replaceAll("¥\u00a0", "¥");
  expect(await page.getByTestId("commission-basis").innerText()).toContain("按公式（提成 = 结算底价的 2%，加上（结算金额减结算底价）的 30%）");
  expect(文).toContain("结算金额 ¥100,000 − 结算底价 ¥70,000 = ¥30,000，× 30%");
  expect(文).toContain("由财务确认结算后固定");
  expect(文).not.toContain("项目溢价");
  await 画图(page, "__卡", [{}, "固定"]);
  await page.getByText("赢单时按公式固定，已固定的不变").waitFor();
  expect(await page.getByTestId("commission-formula-lines").count()).toBe(1);
  await 画图(page, "__卡", [{}, { 用底价: undefined, 预估: null, 没数: "合同金额没填" }]);
  await page.getByText("合同金额没填").waitFor();
  expect(await page.locator(".pd-cm-k", { hasText: "结算底价" }).count()).toBe(0);
}, "__卡"));

it("提成卡按公式没固定：底价要重填、缺汇率、没填底价，各说各的，不都写「由财务确认结算后固定」", () => 用(async (page) => {
  const 行 = (名: string) => page.locator(".pd-cm-row").filter({ has: page.locator(".pd-cm-k", { hasText: 名 }) }).innerText();
  await 画图(page, "__卡", [{ 提示: "底价是按 USD 填的，请按 CNY 重填" }, { 预估: null }]);
  expect(await 行("预估提成")).toContain("底价是按 USD 填的，请按 CNY 重填");
  expect(await 行("实际提成")).toContain("重填底价后固定");
  await 画图(page, "__卡", [{ 分档没数: { 话: "缺赢单日汇率", 后: "赢单日汇率录上、财务确认结算后固定" } }, { 预估: null }]);
  expect(await 行("预估提成")).toContain("缺赢单日汇率");
  expect(await 行("实际提成")).toContain("赢单日汇率录上、财务确认结算后固定");
  await 画图(page, "__卡", [{ 项目底价: null }, { 预估: null, 没数: "结算底价没填" }]);
  expect(await 行("实际提成")).toContain("由财务确认结算后固定；结算底价要先填");
  await 画图(page, "__卡", [{ 项目底价: null }, { 用底价: undefined }]);
  expect(await 行("实际提成")).not.toContain("要先填");
  await 画图(page, "__卡", [{ 隐底价: true, 项目底价: null, 比例: null, 提示: "底价要重填", 分档没数: { 话: "底价没填", 后: "底价补上后固定" } }, { 预估: null }]);
  expect(await page.locator(".ant-card").innerText()).not.toContain("底价");
}, "__卡"));

it("只给合计的人：就算数据里误带了算式和快照，藏底价时也不摆", () => 用(async (page) => {
  await 画图(page, "__卡", [{ 隐底价: true, 项目底价: null, 比例: null }]);
  const 看 = async () => { const t = await page.locator(".ant-card").innerText(); expect(t).toContain("10,400"); expect(t).toContain("按公式"); expect(t).not.toMatch(/底价|70,000|30,000|× 30%/); };
  await 看();
  await 画图(page, "__卡", [{ 隐底价: true, 项目底价: null, 比例: null }, "固定"]);
  await page.getByText("实际提成已固定").waitFor();
  await 看();
}, "__卡"));
