/**
 * T-0699 U3 界面：设置页拼公式、试算、保存；提成卡按公式显示。人、费用、数都是编的。
 *   选「按公式」→ 拼 → 白话跟着变 → 拿他的项目试算 → 才能保存；交上去带看到的版本和口径；这张卡自己的「保存」不带公式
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
  stub(/^@\/components\/NavProgress$/, "export const LinkPending=()=>null;");
  stub(/commission-formula-actions$/, "export const 公式没固定名单=async id=>{(window.__查名单??=[]).push(id);return window.__名单??{ok:true,单:null}};export const 存提成公式=async x=>{(window.__公式??=[]).push(x);return window.__回??{ok:true,变了:true,补固定:1}};export const 读公式试算=async(id,f)=>{(window.__试过??=[]).push([id,f]);return window.__试回??window.__默认试()};");
  stub(/commission-actions$/, "const f=async()=>({ok:true});export const 改按人提成比例=async x=>{(window.__按人??=[]).push(x);return window.__回按人??{ok:true,变了:true}};export const 存项目底价=f,存提成分配=f,更正实际提成=f;");
  stub(/(^|\/)\.\.\/actions$|^@\/app\/\(app\)\/projects\/actions$/, "const f=async()=>({ok:true});export const 标项目提成已线下结清=f,判项目提成待判定=f;");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  包 = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import Card from '@/packs/finance/ui/settings/seg/PerUserRates';
    import {ProjectCommissionCard} from '@/packs/finance/ui/projects/id/ProjectCommission';
    import {试算公式,公式白话,底价溢价公式} from '@/packs/finance/lib/commission-formula-words';
    const root=createRoot(document.getElementById('root'));
    const 壳=(x)=>root.render(<ConfigProvider locale={zhCN}><App><div style={{padding:12}}>{x}</div></App></ConfigProvider>);
    const 人们=[{id:'u1',name:'甲同学',范围:'内贸'},{id:'u2',name:'乙同学',范围:'外贸'}];
    const 费用们=[{id:'f1',name:'打样费'+'很长的名字'.repeat(6),enabled:true},{id:'f2',name:'旧费用',enabled:false}];
    const 存着={版本:3,...底价溢价公式(2,30)};
    // 试算读回来的项目：和 U2 的真返回一个形状（费用是 Map）；真接起来的在 ent-t0699-formula-joint.ui.test.ts
    const 造项=(改={})=>({id:'p1',名:'编造订单一',阶段:'订单',缺:[],取值:{币种:'CNY',结算金额:100000,底价:{值:70000,币种:'CNY'},合同金额:{值:100000,币种:'CNY'},可开票金额:{值:95000,币种:'CNY'},居间费:{值:null,币种:'CNY'},费用:new Map([['f1',{名:费用们[0].name,值:null,币种:null}]]),汇率:null,...改}});
    window.__默认试=()=>({ok:true,没列出:0,项目们:[造项()],会固定:{当场:true,条数:2,合计:[{币种:'CNY',数:8900}],没数到:0}});
    window.__设试=(们,会固定={当场:true,条数:0,合计:[],没数到:0},没列出=0)=>{window.__试回={ok:true,没列出,会固定,项目们:们.map((x,i)=>({...造项(x.取值),id:'p'+(i+1),名:x.名,阶段:x.阶段??'订单'}))}};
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
const 试 = async (page: Page) => { await page.getByRole("button", { name: "甲同学 试算" }).click(); await page.locator(".pu-calc-tot").first().waitFor(); };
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
  expect(await 存键(page).isDisabled(), "没试算不能存").toBe(true);
  expect(await page.getByLabel("甲同学 试算结算金额").count(), "还没试算，不摆手填").toBe(0);
  await 试(page);
  const 果 = await page.getByTestId("formula-trial").innerText();
  expect(果).toMatch(/结算金额\s*100,000 CNY/);
  expect(果).toContain("没填，按 0 算");
  expect(果).toContain("各行相加 5,000");
  expect(果).toContain("= 5,000 CNY");
  expect(await page.getByLabel("甲同学 试算结算金额").count(), "有能算的项目，不让手填").toBe(0);
  await 存键(page).click();
  const 框 = page.locator(".ant-modal");
  await 框.getByText("以后按这个公式算").waitFor();
  expect(await 框.innerText()).toContain("试算：编造订单一");
  expect(await page.getByTestId("formula-will-fix").innerText()).toMatch(/^保存后立刻固定 2 笔，合计 ¥\s?8,900；固定后不随公式改动。$/);
  expect(await 框.innerText()).toContain("已经固定的提成不变");
  await page.getByRole("button", { name: "确认保存" }).click();
  await page.waitForFunction(() => Reflect.get(window, "__公式"));
  expect(await 取(page, "__公式")).toEqual([{ u1: { 公式: { 行: [{ 项们: [{ 项: "结算金额", 号: "+" }, { 项: "费用:f1", 号: "-" }], 比例: 5 }], 下限: null, 上限: null }, 看到的: { 版本: null, 口径: "底价" } } }]);
  expect(await 取(page, "__按人")).toBeNull();
}, "__设"));

it("已经按公式的：改了才能存，带版本 3；别人先改过，原因显示出来、拼的还在；存成后刷新就收干净", () => 用(async (page) => {
  const 底 = { 比例: { u1: { 口径: "公式" } }, 按人: "存着" };
  await 画图(page, "__设", [底]);
  expect(await page.getByTestId("formula-words").innerText()).toBe("提成 = 结算底价的 2%，加上（结算金额减结算底价）的 30%");
  await 试(page);
  expect(await page.getByTestId("formula-trial").innerText()).toContain("= 10,400 CNY");
  expect(await 存键(page).isDisabled(), "没改过").toBe(true);
  await 填(page, "甲同学 最高提成", "5000");
  expect(await page.getByTestId("formula-trial").innerText()).toContain("公式改过了，上次的结果不算数");
  expect(await 存键(page).isDisabled(), "改过没重新试算").toBe(true);
  await 试(page);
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

it("试算：默认挑算得出的项目；换到缺底价的说缺什么、不能存；0 笔、好几种币种、没数全都写明；存完说当场固定了几笔", () => 用(async (page) => {
  const 口 = { 比例: { u1: { 口径: "公式" } }, 按人: "存着" };
  await 画图(page, "__设", [口]);
  await 画图(page, "__设试", [[{ 名: "编造缺底价", 取值: { 底价: { 值: null, 币种: "CNY" } } }, { 名: "编造外币", 取值: { 币种: "USD" } }, { 名: "编造好的" }], { 当场: true, 条数: 3, 合计: [{ 币种: "CNY", 数: 8900 }, { 币种: "USD", 数: 1000 }], 没数到: 4 }, 7]);
  await 填(page, "甲同学 第 1 行比例", "3");
  await 试(page);
  const 块 = page.getByTestId("formula-trial");
  expect(await 块.innerText()).toContain("还有 7 个没列");
  expect(await 块.innerText()).toContain("= 11,100 CNY");
  expect(await 存键(page).isEnabled()).toBe(true);
  await 选(page, "甲同学 试算用的项目", "编造缺底价");
  expect(await 块.innerText()).toMatch(/算不出来：底价还没填/);
  expect(await page.getByTestId("formula-trial-items").innerText()).toMatch(/结算底价\s*没填/);
  expect(await 存键(page).isDisabled()).toBe(true);
  await 选(page, "甲同学 试算用的项目", "编造外币");
  expect(await 块.innerText()).toMatch(/算不出来：.*币种/);
  expect(await page.getByTestId("formula-trial-items").innerText()).toMatch(/结算金额\s*100,000 USD\s*结算底价\s*70,000 CNY/);
  await 选(page, "甲同学 试算用的项目", "编造好的");
  await 存键(page).click();
  expect(await page.getByTestId("formula-will-fix").innerText()).toMatch(/立刻固定 3 笔，合计 ¥\s?8,900、.*1,000；.*另有 4 个待固定的项目没数进来/);
  await page.locator(".ant-modal").getByRole("button", { name: /取\s*消/ }).click();
  for (const [会, 话] of [[{ 当场: true, 条数: 0, 合计: [], 没数到: 0 }, "现在没有能当场固定的项目"], [{ 当场: false, 条数: 0, 合计: [], 没数到: 0 }, "本来就按公式提成"]] as const) {
    await page.locator(".ant-modal").waitFor({ state: "hidden" });
    await 画图(page, "__设试", [[{ 名: "编造好的" }], 会]);
    await page.getByRole("button", { name: "甲同学 试算" }).click();
    await page.waitForFunction(() => !document.querySelector(".ant-btn-loading"));
    await 存键(page).click();
    expect(await page.getByTestId("formula-will-fix").innerText()).toContain(`立刻固定 0 笔：`);
    expect(await page.getByTestId("formula-will-fix").innerText()).toContain(话);
    await page.locator(".ant-modal").getByRole("button", { name: /取\s*消/ }).click();
  }
  await page.locator(".ant-modal").waitFor({ state: "hidden" });
  await 存键(page).click();
  await page.getByRole("button", { name: "确认保存" }).click();
  await page.waitForFunction(() => Reflect.get(window, "__公式"));
  await 画图(page, "__设", [{ ...口, 按人: { u1: { 版本: 4, 公式: { 版本: 4, 行: [{ 项们: [{ 项: "底价", 号: "+" }], 比例: 3 }, { 项们: [{ 项: "结算金额", 号: "+" }, { 项: "底价", 号: "-" }], 比例: 30 }], 下限: null, 上限: null } } } }]);
  await page.getByText("已保存，当场固定了 1 笔").waitFor();
}, "__设"));

it("一个能算的项目都没有才让手填；试算被拒把原因说出来，不能存", () => 用(async (page) => {
  await 选(page, "甲同学 结算口径", "按公式");
  await page.getByRole("button", { name: "套用「底价 + 溢价」" }).click();
  const 点试 = () => page.getByRole("button", { name: "甲同学 试算" }).click();
  await page.evaluate(() => Reflect.set(window, "__试回", { ok: false, error: "没有权限改提成公式" }));
  await 点试();
  await page.getByTestId("formula-trial").getByText("没有权限改提成公式").waitFor();
  expect(await 存键(page).isDisabled()).toBe(true);
  await 画图(page, "__设试", [[{ 名: "编造缺底价", 取值: { 底价: { 值: null, 币种: "CNY" } } }]]);
  await 点试();
  await page.getByText("他名下的项目现在都算不出来").waitFor();
  await 画图(page, "__设试", [[]]);
  await 点试();
  await page.getByText("他名下没有在推的项目").waitFor();
  expect(await page.getByTestId("formula-trial-hand").innerText()).toContain("还缺结算金额、结算底价");
  expect(await 存键(page).isDisabled()).toBe(true);
  await 填(page, "甲同学 试算结算金额", "100000"); await 填(page, "甲同学 试算结算底价", "70000");
  expect(await page.getByTestId("formula-trial-hand").innerText()).toContain("= 10,400 CNY");
  await 存键(page).click();
  await page.locator(".ant-modal").getByText("试算（手填的数）").waitFor();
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
  expect((await 取(page, "__按人") as unknown[])[1]).toMatchObject({ u1: { 口径: "结算金额", 看到的口径: "公式", 看到的公式版本: 3 } });
}, "__设"));

it("改了口径没存、页面刷新时别人已把他配成公式：保存不带看到的口径（服务端会拒）；放弃后重新选的才带", () => 用(async (page) => {
  await 选(page, "甲同学 结算口径", "按结算金额");
  await 填(page, "甲同学 结算金额提成比例", "5");
  await 画图(page, "__设", [{ 比例: { u1: { 口径: "公式" }, u2: { 底价比例: 4 } }, 按人: "存着" }]);
  const 保存 = page.getByRole("button", { name: /^保\s*存$/ });
  await page.evaluate(() => Reflect.set(window, "__回按人", { ok: false, error: "甲同学现在按公式算提成，请刷新页面再改" })); // 真服务端对这一笔的回法：拒
  await 保存.click();
  await page.waitForFunction(() => Reflect.get(window, "__按人"));
  expect(await 取(page, "__按人")).toEqual([{ u1: { 口径: "结算金额", 结算金额比例: 5 } }]);
  await page.getByRole("tooltip").filter({ hasText: "请刷新页面再改" }).waitFor(); // 没存上：草稿留着，下面放弃得了
  await page.evaluate(() => Reflect.set(window, "__回按人", undefined));
  await page.getByRole("button", { name: "撤销改动" }).click();
  await page.getByTestId("commission-formula").waitFor();
  await 选(page, "甲同学 结算口径", "按结算金额");
  await 填(page, "甲同学 结算金额提成比例", "6");
  await 保存.click();
  await page.waitForFunction(() => (Reflect.get(window, "__按人") as unknown[]).length > 1);
  expect((await 取(page, "__按人") as unknown[])[1]).toEqual({ u1: { 口径: "结算金额", 结算金额比例: 6, 看到的口径: "公式", 看到的公式版本: 3 } });
}, "__设"));

it("选了「按公式」没存、页面刷新时别人已改了口径：存公式带的是动手时的版本和口径", () => 用(async (page) => {
  await 选(page, "甲同学 结算口径", "按公式");
  await 画图(page, "__设", [{ 比例: { u1: { 口径: "结算金额", 结算金额比例: 4 } }, 按人: "存着" }]);
  const 存 = async () => { await 存键(page).click(); await page.getByRole("button", { name: "确认保存" }).click(); };
  await 试(page);
  await 存();
  await page.waitForFunction(() => Reflect.get(window, "__公式"));
  await page.locator(".ant-modal").waitFor({ state: "hidden" });
  await 填(page, "甲同学 第 1 行比例", "9");
  await 试(page);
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
  await 试(page);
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

it("提成卡：固定后换过负责人，标签写「固定时的负责人」，改分配不出时说明找谁；没换过的不变", () => 用(async (page) => {
  await page.getByText("项目负责人", { exact: true }).waitFor();
  expect(await page.getByText("固定时的负责人").count()).toBe(0);
  expect(await page.getByText("分配请总管理改").count()).toBe(0);
  await 画图(page, "__卡", [{ 换过负责人: true, 能改: false }]);
  await page.getByText("固定时的负责人", { exact: true }).waitFor();
  await page.getByText("负责人换过，分配请总管理改").waitFor();
  await 画图(page, "__卡", [{ 换过负责人: true, 能改: true }]);
  await page.getByRole("button", { name: "改分配" }).waitFor();
  expect(await page.getByText("分配请总管理改").count()).toBe(0);
}, "__卡"));

// T-1517：存好以后，他名下还有已确认、没固定的单要说一句
const 改比例存 = async (page: Page) => {
  await 画图(page, "__设", [{ 比例: { u1: { 口径: "公式" } }, 按人: "存着" }]);
  await 填(page, "甲同学 第 1 行比例", "3");
  await 试(page);
  expect(await 取(page, "__查名单"), "还没存，不查名单").toBeNull();
  await 存键(page).click();
  await page.getByRole("button", { name: "确认保存" }).click();
  await page.waitForFunction(() => Reflect.get(window, "__公式"));
  await 画图(page, "__设", [{ 比例: { u1: { 口径: "公式" } }, 按人: { u1: { 版本: 4, 公式: { 版本: 4, 行: [{ 项们: [{ 项: "底价", 号: "+" }], 比例: 3 }, { 项们: [{ 项: "结算金额", 号: "+" }, { 项: "底价", 号: "-" }], 比例: 30 }], 下限: null, 上限: null } } } }]);
  await page.getByText("已保存，当场固定了 1 笔").waitFor();
};
const 长名 = "编造订单".repeat(20) + "A".repeat(80);

it("390 宽：固定了几笔和还剩几张两句都在，展开看得到单和原因、点得进去，长名字不撑宽", () => 用(async (page) => {
  await page.evaluate((名) => { Reflect.set(window, "__名单", { ok: true, 单: { 共: 2, 们: [{ 编号: "p1", 项目: 名, 原因: "编造原因一" }, { 编号: "p2", 项目: "编造订单二", 原因: "编造原因二" }] } }); }, 长名);
  await 改比例存(page);
  await page.getByText("TA 还有 2 张已确认的单没固定").click();
  const 块 = page.getByTestId("formula-unfixed");
  expect(await 块.innerText()).toContain("编造原因二");
  expect(await 块.getByRole("link", { name: /编造订单二/ }).getAttribute("href")).toBe("/projects/p2");
  expect(await 取(page, "__查名单")).toEqual(["u1"]);
  expect(await 不横滚(page)).toBe(true);
}, "__设", [], 390));

it("名单没读出来：公式已存照说，写没读出来，重试读到就换成名单；0 张不出那句", () => 用(async (page) => {
  await page.evaluate(() => { Reflect.set(window, "__名单", { ok: false, error: "编造错误" }); });
  await 改比例存(page);
  await page.getByText("公式已存，但没固定的单的名单没读出来").waitFor();
  await page.evaluate(() => { Reflect.set(window, "__名单", { ok: true, 单: null }); });
  await page.getByRole("button", { name: "重试" }).click();
  await page.getByTestId("formula-unfixed-err").waitFor({ state: "detached" });
  await page.waitForFunction(() => (Reflect.get(window, "__查名单") as unknown[]).length === 2);
  expect(await page.getByTestId("formula-unfixed").count()).toBe(0);
  expect(await page.getByText("已保存，当场固定了 1 笔").count()).toBe(1);
}, "__设"));
