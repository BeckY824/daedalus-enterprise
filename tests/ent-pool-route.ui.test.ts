/**
 * 公海：多项目客户项目随客户整体转让（10-27 会议，服务端规则见 org-rules.test.ts / ent-pool-rules.test.ts）。
 *
 *   设置 → 「多项目客户的公海走法」只读说明，没有二选一的单选
 *   Windows 1024 / 1280 / 1366：设置页不横向撑出
 *   公海页的属性筛选（10-31）：全部 / 线索池 / 商机池 / 订单池 / 客户池（11-11），1024 宽（左边留出导航）一排不折行、页面不横向撑出；1280 宽入池原因 / 排序 / 搜索在同一行
 * 开关关闭时组织规则是 null，这张卡不出现。
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { chromium, type Browser } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";

let browser: Browser, bundle: string, 公海bundle: string;
const plugin: Plugin = { name: "pool-route-boundaries", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  const 空跑 = "async()=>({ok:true})";
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/blocker-actions$/, `const f=${空跑};export const 存卡点默认Action=f,存卡点角色开关Action=f,新增原因Action=f,改原因名Action=f,改原因状态Action=f,删原因Action=f,合并原因Action=f,卡点登记料Action=f;`);
  stub(/project-rule-actions$|\/projects\/actions$|\/ent-dict-actions$|\/nurture-hide-actions$|\/commission-actions$/, `const f=${空跑};export const 读挪动清单=async()=>({ok:false}),确认挪动潜客培育=async()=>({ok:false}),加组员角色=f,改组员角色=f,加项目异常类别=f,改项目异常类别=f,改组织规则=f,预览超时回收=async()=>({ok:true,项目:[]}),改提成比例=f,改按人提成比例=f,加企业选项=f,改企业选项=f,存分配谁能用=f;export const 补填项目底价=async()=>({ok:true});`);
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import Settings from '@/app/(app)/settings/ProjectSettingsTab';
    import {默认卡点默认} from '@/lib/project-core/blocker-rules';import {默认组织规则} from '@/lib/project-core/org-rules';
    const root=createRoot(document.getElementById('root'));
    window.__render=(开)=>root.render(<App><div style={{maxWidth:640,padding:16}}><Settings 成员={[]} value={{角色们:[],类别们:[],组织规则:开?默认组织规则:null,持有:{},企业选项:null,卡点默认:默认卡点默认,提成比例:null,能改提成比例:false,挡:{字典:null,持有上限:null,节点时限:null,必填字段:null,阶段规则:null}}}/></div></App>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, loader: { ".css": "empty" }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  // 公海页：PoolView 引的几个 server action 都回成功，不点
  const 公海插件: Plugin = { name: "pool-view-boundaries", setup(b) {
    const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
    const 好 = "async()=>({ok:true,updated:0})";
    stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(u){(window.__去=window.__去||[]).push(u)},replace(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
    stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
    // 领取记下传了什么（客户池并成一行勾选那条看）
    stub(/pool-claim-actions$|customers\/pool-actions$/, `const f=${好};export const 领取=async(...a)=>{(window.__调=window.__调||[]).push(a);return {ok:true,updated:0,项目:{领到:[],没领到:[]}}},分配公海=f,撤销公海=f;`);
    stub(/project-member-actions$|project-verify-actions$|project-create-actions$|project-profile-actions$|project-edit-actions$|project-followup-actions$|\/projects\/actions$/, 补全动作桩("src/actions/project-actions.ts", `export const 领取项目=${好};`));
    stub(/(^|\/)demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
    stub(/board-fill-action$|\/project-actions$|^\.\/actions$|\/pool-mark-actions$/, `const f=${好};export const 标无效客户=f,恢复有效客户=f,分配公海项目=f,撤销公海项目=f;`);
    b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
  } };
  公海bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import Pool from '@/app/(app)/pool/PoolView';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import {快捷们} from '@/lib/enterprise/unified-pool';
    const 快捷数=Object.fromEntries(快捷们.map(k=>[k,9999]));
    const 行=[{id:'c1',种:'客户',customerId:'c1',projectId:null,客户名:'某某超长名字的智能制造装备与工业自动化系统集成有限公司',项目名:null,进程:null,属性:'订单池',最后跟进:null,入池时间:new Date().toISOString(),创建时间:new Date().toISOString(),类:'主动退回',累计:1,进程明细:null,入池原因:'—',快捷:'首次退回',原负责人是我:false}];
    // 客户池并成一行（11-11）：一位客户三个项目，名字都超长
    const 长='某某超长名字的智能制造装备与工业自动化系统集成有限公司二期扩建项目';
    const 子=[3,2,1].map(i=>({id:'p:'+i,种:'项目',customerId:'k1',projectId:''+i,客户名:'客户池里的一位超长名字的客户有限责任公司',项目名:长+i,进程:'商机-方案敲定',属性:'客户池',最后跟进:null,入池时间:new Date(Date.UTC(2026,9,i)).toISOString(),创建时间:new Date().toISOString(),类:'主动退回',累计:1,进程明细:null,入池原因:'线索质量不达标合作并要求暂停所有沟通',快捷:'首次退回',原负责人是我:i===1}));
    const 并行={...子[0],id:'k:k1',projectId:null,进程明细:'x',子};
    window.__render2=()=>createRoot(document.getElementById('root')).render(<App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}>
      <div style={{display:'flex'}}><nav style={{width:220,flex:'none'}}/><main style={{flex:1,minWidth:0,padding:24}}>
        <Pool 行={[...行,并行]} 总数={2} 当前页={1} pageSize={20} 快捷数={快捷数} 属性数={{全部:2,线索池:0,商机池:0,订单池:1,客户池:1}} 截断={false} 库里有 filters={{keyword:'',attr:'',quick:'',sort:''}} 能标无效 能恢复 能分配 users={[{id:'u1',name:'同事甲',email:'a'}]} 持有={null}/>
      </main></div></BusinessProvider></App>);
    // E-604 三：导入后未沟通即退回小标 + 筛选（只有能看小标的才摆）
    const 标行=[{...行[0],导入未沟通:true},{...行[0],id:'c2',customerId:'c2',客户名:'没标的客户'}];
    window.__render3=(能看小标,筛)=>createRoot(document.getElementById('root')).render(<App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}>
      <div style={{display:'flex'}}><nav style={{width:window.innerWidth<768?0:220,flex:'none'}}/><main style={{flex:1,minWidth:0,padding:24}}>
        <Pool 行={标行} 总数={2} 当前页={1} pageSize={20} 快捷数={快捷数} 属性数={{全部:2,线索池:0,商机池:0,订单池:2,客户池:0}} 截断={false} 库里有 filters={{keyword:'',attr:'订单池',quick:'',sort:'',poolTag:筛}} 能标无效 能恢复 能分配 users={[]} 持有={null} 能看小标={能看小标}/>
      </main></div></BusinessProvider></App>);
    // E-679：显示历史导入开关（旁边写已隐藏 N 位）+ 最后跟进筛选
    window.__render4=(hist,隐藏数,follow)=>createRoot(document.getElementById('root')).render(<App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}>
      <div style={{display:'flex'}}><nav style={{width:window.innerWidth<768?0:220,flex:'none'}}/><main style={{flex:1,minWidth:0,padding:24}}>
        <Pool 行={行} 总数={1} 当前页={1} pageSize={20} 快捷数={快捷数} 属性数={{全部:1,线索池:0,商机池:0,订单池:1,客户池:0}} 截断={false} 库里有 隐藏历史数={隐藏数} filters={{keyword:'',attr:'',quick:'',sort:'',channelId:'',projChannel:'',phase:'',createdFrom:'',createdTo:'',hist,follow,followFrom:'',followTo:''}} 能标无效 能恢复 能分配 users={[]} 持有={null}/>
      </main></div></BusinessProvider></App>);
    // E-829 审后：带词 0 行 + 隐藏数 > 0 的空态
    window.__render5=(hist,隐藏数,keyword)=>createRoot(document.getElementById('root')).render(<App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}>
      <div style={{display:'flex'}}><nav style={{width:window.innerWidth<768?0:220,flex:'none'}}/><main style={{flex:1,minWidth:0,padding:24}}>
        <Pool 行={[]} 总数={0} 当前页={1} pageSize={20} 快捷数={快捷数} 属性数={{全部:0,线索池:0,商机池:0,订单池:0,客户池:0}} 截断={false} 库里有 隐藏历史数={隐藏数} filters={{keyword,attr:'',quick:'',sort:'',channelId:'',projChannel:'',phase:'',createdFrom:'',createdTo:'',hist,follow:'',followFrom:'',followTo:''}} 能标无效 能恢复 能分配 users={[]} 持有={null}/>
      </main></div></BusinessProvider></App>);
    // 1024 宽：左边 220 的导航 + 内容区 24 内边距，同 app 外框
    window.__render=(quick='',三态)=>createRoot(document.getElementById('root')).render(<App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}>
      <div style={{display:'flex'}}><nav style={{width:220,flex:'none'}}/><main style={{flex:1,minWidth:0,padding:24}}>
        <Pool 行={行} 总数={1} 当前页={1} pageSize={20} 快捷数={快捷数} 属性数={{全部:99999,线索池:33333,商机池:33333,订单池:33333,客户池:33333}} 截断={false} 库里有 filters={{keyword:'',attr:'订单池',quick,sort:'',phoneIncomplete:三态?.筛??''}} 能标无效 能恢复 能分配 users={[]} 持有={null} 三态开={!!三态} 号码不全数={三态?9999:null}/>
      </main></div></BusinessProvider></App>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, loader: { ".css": "empty" }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [公海插件], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });
async function open(开: boolean, width = 1366) {
  const page = await browser.newPage({ viewport: { width, height: 900 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://route.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://route.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
  await page.evaluate(w => (window as unknown as { __render: (x: boolean) => void }).__render(w), 开);
  await page.locator(".ant-card").first().waitFor();
  return { page, errors };
}

it("多项目客户的公海走法：只读说明，没有二选一", async () => {
  const { page, errors } = await open(true);
  try {
    const 卡 = page.locator(".ant-card").filter({ hasText: "多项目客户的公海走法" });
    await 卡.waitFor();
    expect(await 卡.innerText()).toContain("项目退回、超时只进线索公海，客户不动");
    expect(await 卡.locator("input[type=radio]").count()).toBe(0);
    expect(await page.locator("[aria-label='多项目客户公海']").count()).toBe(0);
    expect(await page.getByText("项目可转让").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("开关关闭（组织规则为 null）：没有这张卡", async () => {
  const { page, errors } = await open(false);
  try {
    expect(await page.getByText("多项目客户的公海走法").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it.each([1024, 1280, 1366])("Windows %ipx：设置页不横向撑出", async (w) => {
  const { page } = await open(true, w);
  try {
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  } finally { await page.close(); }
});

it.each([1024, 1280, 1366])("Windows %ipx：阶段规则里的字数上限（M-节点-03）两格都在、默认空着写「不设」，不出卡片、不横向撑出", async (w) => {
  const { page, errors } = await open(true, w);
  try {
    const 卡 = page.locator(".ant-card").filter({ hasText: "线索验证的字数上限" });
    await 卡.waitFor();
    const 卡框 = (await 卡.boundingBox())!;
    for (const k of ["培育计划", "无效原因"]) {
      const 格 = 卡.locator(`input[aria-label='${k}字数上限']`);
      expect(await 格.inputValue(), k).toBe("");
      expect(await 格.getAttribute("placeholder"), k).toBe("不设");
      const 框 = (await 格.boundingBox())!;
      expect(框.x + 框.width, k).toBeLessThanOrEqual(卡框.x + 卡框.width);
    }
    expect(await 卡.getByRole("button", { name: "保存字数上限" }).isDisabled()).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it.each([1024, 1280, 1366])("公海页 %ipx：属性筛选 全部 / 线索池 / 商机池 / 订单池 / 客户池 一排不折行，页面不横向撑出", async (w) => {
  const page = await browser.newPage({ viewport: { width: w, height: 800 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  try {
    await page.route("http://route.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
    await page.goto("http://route.test/pool"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: 公海bundle });
    await page.evaluate(() => (window as unknown as { __render: () => void }).__render());
    const 筛 = page.locator(".ant-segmented").first();
    await 筛.waitFor();
    const 项 = await 筛.locator(".ant-segmented-item").evaluateAll(els => els.map(e => { const r = e.getBoundingClientRect(); return { 字: (e.textContent ?? "").trim(), 顶: Math.round(r.top), 高: Math.round(r.height), 选中: e.classList.contains("ant-segmented-item-selected") }; }));
    // 设计语言 G-A（现状主题）：数带千分位
    expect(项.map(x => x.字)).toEqual(["全部 99,999", "线索池 33,333", "商机池 33,333", "订单池 33,333", "客户池 33,333"]);
    // 一排：顶对齐，每一项都是单行高（不在格子里折成两行）
    expect(new Set(项.map(x => x.顶)).size).toBe(1);
    const 单行 = Math.min(...项.map(x => x.高));
    for (const x of 项) expect(x.高, x.字).toBeLessThanOrEqual(单行 + 1);
    expect(项.find(x => x.选中)?.字).toBe("订单池 33,333");
    // 设计语言 G-A（现状主题）：两行固定结构——池子行（分段 + 最右回收站开关），筛选行（搜索、入池方式、排序、更多筛选 … 列）；三个宽度都不折第三行
    const 中 = await page.evaluate(() => [".ant-segmented", ".pool-bin", ".pool-fl .ant-input-affix-wrapper", ".pool-fl .ant-select", "button[aria-label='选择要显示的列']"].map(q => { const r = document.querySelector(q)!.getBoundingClientRect(); return Math.round(r.top + r.height / 2); }));
    expect(Math.abs(中[0] - 中[1])).toBeLessThanOrEqual(3);
    expect(Math.max(...中.slice(2)) - Math.min(...中.slice(2))).toBeLessThanOrEqual(3);
    expect(中[2] - 中[0]).toBeGreaterThan(20);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

// P-公海-09（客户 11-09 回执 X1 = A）：「公海 + 标无效」在界面上统一叫「公海回收站」，公海页有入口（= 筛标了无效的）
it.each([1024, 1280, 1366])("公海页 %ipx：有「公海回收站」入口，点了筛无效；入池方式里不再叫「无效客户」；不横向撑出", async (w) => {
  const page = await browser.newPage({ viewport: { width: w, height: 800 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  try {
    await page.route("http://route.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
    await page.goto("http://route.test/pool"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: 公海bundle });
    await page.evaluate(() => (window as unknown as { __render: () => void }).__render());
    const 入口 = page.getByRole("button", { name: /公海回收站/ });
    await 入口.waitFor();
    // 设计语言 G-A（现状主题）：选了某一池，数写清是这一池里的
    expect((await 入口.innerText()).replace(/\s+/g, " ").trim()).toBe("公海回收站（订单池 9,999）");
    expect(await 入口.getAttribute("aria-pressed")).toBe("false");
    // 入口整个在屏里、单行，页面不横向撑出
    const 框 = await 入口.evaluate(e => { const r = e.getBoundingClientRect(); return { 右: r.right, 左: r.left, 高: r.height, 挡: !e.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)) }; });
    expect([框.左 >= 0, 框.右 <= w, 框.高 <= 34, 框.挡]).toEqual([true, true, true, false]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    // 入池方式下拉：那一项叫「公海回收站」
    await page.getByLabel("入池方式").click();
    const 项 = await page.locator(".ant-select-item-option").evaluateAll(els => els.map(e => (e.firstElementChild?.firstElementChild?.firstElementChild?.textContent ?? "").trim()));
    expect(项).toContain("公海回收站 9999");
    expect(项.join("|")).not.toContain("无效客户");
    await page.keyboard.press("Escape");
    // 点入口 = 筛标了无效的（地址栏参数照旧，老链接不坏）；再点一次取消
    await 入口.click();
    expect(await page.evaluate(() => (window as unknown as { __去: string[] }).__去.map(u => new URL(u, location.href).searchParams.get("quick")))).toEqual(["无效客户"]);
    expect(await 入口.getAttribute("aria-pressed")).toBe("true");
    expect(await page.locator(".ant-select").first().innerText()).toContain("公海回收站");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await 入口.click();
    expect(await page.evaluate(() => (window as unknown as { __去: string[] }).__去.map(u => new URL(u, location.href).searchParams.get("quick")))).toEqual(["无效客户", null]);
    expect(await 入口.getAttribute("aria-pressed")).toBe("false");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

// 客户池一位客户一行（11-11）：行上写「共 N 个项目」、展开后每个项目一小行（项目名、进程、入池方式 / 原因、时间、领取），三个宽度都不横向撑出
it.each([1024, 1280, 1366])("公海页 %ipx：客户池并成一行、展开逐个领，长名字省略不撑破", async (w) => {
  const page = await browser.newPage({ viewport: { width: w, height: 800 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  try {
    await page.route("http://route.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
    await page.goto("http://route.test/pool"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: 公海bundle });
    await page.evaluate(() => (window as unknown as { __render2: () => void }).__render2());
    const 开 = page.getByRole("button", { name: /展开 .* 名下 3 个项目/ });
    await 开.waitFor();
    // 设计语言 G-A（现状主题，G5）：「N 个项目」灰字，不用胶囊
    expect(await page.locator("tr[data-row-key='k:k1']").innerText()).toContain("3 个项目");
    await 开.click();
    const 子行 = page.locator(".pool-sub-row");
    await 子行.first().waitFor();
    expect(await 子行.count()).toBe(3);
    // 最近进公海的在前；原负责人是我的那个领取灰着
    expect(await 子行.first().innerText()).toContain("二期扩建项目3");
    const 领 = page.locator(".pool-sub-row").getByRole("button", { name: /^领取/ });
    expect(await 领.evaluateAll(els => els.map(e => (e as HTMLButtonElement).disabled))).toEqual([false, false, true]);
    const 框 = await page.evaluate(() => {
      const 表 = document.querySelector(".ant-table")!.getBoundingClientRect();
      return [...document.querySelectorAll(".pool-sub-row")].map(r => {
        const b = r.getBoundingClientRect();
        const 按 = r.querySelector("button")!.getBoundingClientRect();
        return { 内: b.right <= 表.right + 1 && b.left >= 表.left - 1, 按钮在屏: 按.right <= window.innerWidth && 按.left >= 0, 单行: b.height <= 40 };
      });
    });
    for (const x of 框) expect(x).toEqual({ 内: true, 按钮在屏: true, 单行: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    // 勾这一行 = 勾下面能领的项目（原负责人是我的那个不交上去，提示里说原因）
    await page.locator("tr[data-row-key='k:k1'] .ant-checkbox-input").check();
    await page.locator(".list-sel").getByRole("button", { name: /^领\s*取$/ }).click();
    // P-界面-41（11-15）：批量领取先在选择条里原地确认
    await page.locator(".list-sel").getByRole("button", { name: /确认领取/ }).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __调?: unknown[][] }).__调?.length ?? 0)).toBe(1);
    const 调 = await page.evaluate(() => (window as unknown as { __调: unknown[][] }).__调[0]);
    expect([调[0], 调[2]]).toEqual([[], ["3", "2"]]);
    // 收起
    await page.getByRole("button", { name: /收起/ }).click();
    await expect.poll(() => page.locator(".pool-sub-row:visible").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

// 客户三态 C14（11-12 三态界面 B 组）：「号码不全 N」收在「更多筛选」里，三态开着筛选行和关着一模一样（1024 有筛选时外面放不下，会折出第三行）
it.each([1024, 1280, 1366])("公海页 %ipx：三态开着「号码不全 N」在更多筛选里，筛选行排版和关着一样；点了筛 phoneIncomplete", async (w) => {
  const 打开 = async (三态: { 筛?: string } | null) => {
    const page = await browser.newPage({ viewport: { width: w, height: 800 } }); page.setDefaultTimeout(5000);
    const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
    await page.route("http://route.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
    await page.goto("http://route.test/pool"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: 公海bundle });
    await page.evaluate((t) => (window as unknown as { __render: (q: string, t: unknown) => void }).__render("", t), 三态);
    // 设计语言 G-A（现状主题）：筛选行是 .pool-fl（池子在上面一行）
    await page.locator(".pool-fl").waitFor();
    const 排 = await page.evaluate(() => { const f = document.querySelector(".pool-fl")!; return { 高: Math.round(f.getBoundingClientRect().height), 子: [...f.children].map(c => { const b = c.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.top), Math.round(b.width)]; }) }; });
    return { page, errors, 排 };
  };
  const 关 = await 打开(null);
  try {
    await 关.page.getByRole("button", { name: /更多筛选/ }).click();
    await 关.page.getByRole("button", { name: /自定义筛选项/ }).waitFor();
    expect(await 关.page.getByRole("button", { name: /号码不全/ }).count()).toBe(0);
  } finally { await 关.page.close(); }
  for (const 三态 of [{}, { 筛: "1" }]) {
    const 开 = await 打开(三态);
    try {
      // 筛着号码不全时「更多筛选」按钮多个数字，宽度变了；其余位置都不动
      if (!三态.筛) expect(开.排).toEqual(关.排);
      else expect([开.排.高, 开.排.子.map(x => x[1])]).toEqual([关.排.高, 关.排.子.map(x => x[1])]);
      await 开.page.getByRole("button", { name: /更多筛选/ }).click();
      const 钮 = 开.page.getByRole("button", { name: /号码不全/ });
      await 钮.waitFor();
      expect((await 钮.innerText()).replace(/\s+/g, " ").trim()).toBe("号码不全 9999");
      expect(await 钮.getAttribute("aria-pressed")).toBe(三态.筛 ? "true" : "false");
      await 钮.click();
      expect(await 开.page.evaluate(() => (window as unknown as { __去: string[] }).__去.map(u => new URL(u, location.href).searchParams.get("phoneIncomplete")))).toEqual([三态.筛 ? null : "1"]);
      expect(await 开.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      expect(开.errors).toEqual([]);
    } finally { await 开.page.close(); }
  }
});

// E-604 三：公海列表小标「导入后未沟通即退回」+ 筛选，只给销售管理、总管理、系统管理员；销售看不到
it.each([[1280, true], [1280, false], [390, true], [390, false]] as const)("公海页 %ipx 能看小标=%s：小标和筛选按权限出现，一行省略 + 悬停，不横向撑出", async (w, 能) => {
  const page = await browser.newPage({ viewport: { width: w, height: 800 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://route.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  try {
    await page.goto("http://route.test/pool"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: 公海bundle });
    await page.evaluate(([c, f]) => (window as unknown as { __render3: (a: boolean, b: string) => void }).__render3(c as boolean, f as string), [能, ""]);
    await page.locator(".pool-fl").waitFor();
    const 标 = page.locator(".pool-imp-tag");
    expect(await 标.count()).toBe(能 ? 1 : 0);
    if (能) {
      expect(await 标.first().innerText()).toBe("导入后未沟通即退回");
      // 样式规则没被切断：小标右外边距 4px；公海属性标签（.pool-attr）外边距 0；12-26 去灰：不铺底，中性字 --tag-fg 加圆点
      expect(await 标.first().evaluate((e) => getComputedStyle(e).marginInlineEnd)).toBe("4px");
      // 本页没摆属性列也要验：造一个同类名的标签探针
      const 探 = await page.evaluate(() => {
        const t = document.createElement("span"); t.className = "ant-tag pool-attr"; document.body.append(t);
        const r = document.createElement("i"); r.style.color = "var(--tag-fg)"; document.body.append(r);
        const out = { margin: getComputedStyle(t).margin, bg: getComputedStyle(t).backgroundColor, color: getComputedStyle(t).color, want: getComputedStyle(r).color, dot: getComputedStyle(t, "::before").width };
        t.remove(); r.remove(); return out;
      });
      expect(探.margin).toBe("0px");
      expect(探.bg).toBe("rgba(0, 0, 0, 0)");
      expect(探.color).toBe(探.want);
      expect(探.dot).toBe("6px");
      expect(await page.locator(".pool-why-cell[title*='导入后未沟通即退回']").count()).toBe(1);
      // 一行：标签和同格的文字不折行（胶囊整颗、原因文字整段省略，UI-1208g）
      expect(await page.locator(".pool-why-cell").first().evaluate((e) => getComputedStyle(e).whiteSpace)).toBe("nowrap");
    }
    expect(await page.locator("td, .pool-card").filter({ hasText: "导入后未沟通即退回" }).count() > 0).toBe(能);
    // 手机（<768）筛选项都在底部面板里（UI-1226 丑四），宽屏仍是「更多筛选」
    await (w < 768 ? page.locator(".filter-sheet-btn") : page.getByRole("button", { name: /更多筛选/ })).click();
    const 钮 = page.getByRole("button", { name: "导入后未沟通即退回" });
    expect(await 钮.count()).toBe(能 ? 1 : 0);
    if (能) {
      await 钮.click();
      expect(await page.evaluate(() => (window as unknown as { __去: string[] }).__去.map(u => new URL(u, location.href).searchParams.get("poolTag")))).toEqual(["1"]);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

// E-679：「显示历史导入」开关：默认不勾、旁写已隐藏 N 位；勾上写 hist=1、N 消失；最后跟进筛选在更多筛选里，选档写 follow 并清掉自定义日期
it.each([[1280], [390]] as const)("公海页 %ipx：显示历史导入开关和最后跟进筛选", async (w) => {
  const page = await browser.newPage({ viewport: { width: w, height: 800 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://route.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  const 去 = () => page.evaluate(() => (window as unknown as { __去: string[] }).__去.map(u => new URL(u, location.href).search));
  try {
    await page.goto("http://route.test/pool"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: 公海bundle });
    await page.evaluate(() => (window as unknown as { __render4: (a: string, b: number, c: string) => void }).__render4("", 6, ""));
    await page.locator(".pool-fl").waitFor();
    const 框 = page.getByRole("checkbox", { name: "显示历史导入" });
    expect(await 框.count()).toBe(1);
    expect(await 框.isChecked()).toBe(false);
    expect((await page.getByTestId("pool-hist-n").innerText()).trim()).toBe("不含已隐藏的 6 位");
    await 框.click();
    expect((await 去()).at(-1)).toContain("hist=1");
    // 勾上后重画：开关是勾的、N 不摆
    await page.evaluate(() => (window as unknown as { __render4: (a: string, b: number, c: string) => void }).__render4("1", 0, ""));
    expect(await page.getByRole("checkbox", { name: "显示历史导入" }).isChecked()).toBe(true);
    expect(await page.getByTestId("pool-hist-n").count()).toBe(0);
    // 最后跟进快选：更多筛选里选「超过 90 天没动」
    // 手机（<768）筛选项都在底部面板里（UI-1226 丑四），宽屏仍是「更多筛选」
    await (w < 768 ? page.locator(".filter-sheet-btn") : page.getByRole("button", { name: /更多筛选/ })).click();
    await page.getByRole("combobox", { name: "最后跟进" }).click();
    await page.getByText("超过 90 天没动", { exact: true }).click();
    const 末 = (await 去()).at(-1)!;
    expect(末).toContain("follow=over90");
    expect(末).toContain("hist=1"); // 开关独立，改筛选不丢
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

// E-696 三.1：隐藏数为 0 且未勾选「显示历史导入」时不渲染开关；隐藏数 > 0 或已勾（hist=1）时渲染
it("公海页：隐藏数为 0 且未勾时不显示「显示历史导入」开关；隐藏数 > 0 或已勾时显示", async () => {
  const openOne = async (hist: string, n: number) => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } }); page.setDefaultTimeout(5000);
    const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
    await page.route("http://route.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
    await page.goto("http://route.test/pool"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: 公海bundle });
    await page.evaluate(([h, c]) => (window as unknown as { __render4: (a: string, b: number, c: string) => void }).__render4(h, c, ""), [hist, n] as const);
    await page.locator(".pool-fl").waitFor();
    return { page, errors };
  };
  const a = await openOne("", 0);
  try {
    expect(await a.page.getByRole("checkbox", { name: "显示历史导入" }).count()).toBe(0);
    expect(await a.page.getByTestId("pool-hist-n").count()).toBe(0);
    expect(a.errors).toEqual([]);
  } finally { await a.page.close(); }

  const b = await openOne("", 3);
  try {
    const 框 = b.page.getByRole("checkbox", { name: "显示历史导入" });
    expect(await 框.count()).toBe(1);
    expect(await 框.isChecked()).toBe(false);
    expect((await b.page.getByTestId("pool-hist-n").innerText()).trim()).toBe("不含已隐藏的 3 位");
    expect(b.errors).toEqual([]);
  } finally { await b.page.close(); }

  const c = await openOne("1", 0);
  try {
    const 框 = c.page.getByRole("checkbox", { name: "显示历史导入" });
    expect(await 框.count()).toBe(1);
    expect(await 框.isChecked()).toBe(true);
    expect(await c.page.getByTestId("pool-hist-n").count()).toBe(0);
    expect(c.errors).toEqual([]);
  } finally { await c.page.close(); }
});

// E-829 审后：带词 0 行且隐藏数 > 0：空态写「不含已隐藏的 N 位」+ 按钮一键 hist=1；隐藏数 0 时照旧
it("公海页：带关键词 0 行且有隐藏的历史导入时，空态给「显示历史导入」按钮（点了写 hist=1）", async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://route.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  try {
    await page.goto("http://route.test/pool"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: 公海bundle });
    const 画 = (h: string, n: number, k: string) => page.evaluate(([a, b, c]) => (window as unknown as { __render5: (a: string, b: number, c: string) => void }).__render5(a as string, b as number, c as string), [h, n, k] as const);
    await 画("", 4, "NO.00012");
    const 空 = page.getByTestId("pool-hist-empty");
    await 空.waitFor();
    expect(await 空.innerText()).toContain("不含已隐藏的 4 位");
    expect(await 空.innerText()).toContain("勾「显示历史导入」可看");
    await 空.getByRole("button", { name: "显示历史导入" }).click();
    expect((await page.evaluate(() => (window as unknown as { __去: string[] }).__去.map(u => new URL(u, location.href).search))).at(-1)).toContain("hist=1");
    // 隐藏数为 0：不摆
    await 画("", 0, "NO.00012");
    await page.locator(".list-none").first().waitFor();
    expect(await page.getByTestId("pool-hist-empty").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

// globals.css 里 .pool-attr / .pool-imp-tag 两条规则的选择器要完整（审查 E-604：曾被新规则插进中间切断）
it("globals.css：.pool-attr 和 .pool-imp-tag 选择器完整、各占一行", () => {
  const css = 读全局样式();
  expect(css).toMatch(/^:root:root \.ant-tag\.pool-attr \{ margin: 0; \}$/m);
  expect(css).toMatch(/^:root:root \.ant-tag\.ant-tag\.ant-tag\.pool-imp-tag \{ margin-inline-end: 4px; \}$/m);
});
