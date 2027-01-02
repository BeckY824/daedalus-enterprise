/**
 * 公海页确认与反馈（11-15 PR6，原型 pool.*；规则 P-界面-40 / 41 / 43 / 44）：
 *   P-界面-40 公海那几项「不确认不生效」：单个领取（原地确认）、批量领取（选择条原地确认）、标无效（后果框）、批量分配（选人 → 后果框）——
 *     只点到确认前、或点了取消，server action 一次都不调
 *   P-界面-41：领取确认写名额 / 收回 / 不能领回；号码不全并进确认（不另弹框）；确认连点只领一次
 *   P-界面-43：「分配给同事」写全，页面上没有「…」；单个分配走选人框（可搜、↑↓ 回车）
 *   P-界面-44：回收站行上直接「恢复」，一步完成、底部撤销条
 *   权限被挡（server 回 ok:false）：原因就地写出来，不出撤销条、不说成功
 *   Windows 1024 / 1280 / 1366 + 超长名字：确认展开后按钮在屏里、点得到，后果在格子里折行，页面不横向撑出
 * 设计语言 G-A（11-22）：领取确认在这一行下面的确认条（.pool-ask，表格展开行，K4），下面用 确认处() 找；排版（各宽度按钮点得中）见 ent-design-ga-layout.ui.test.ts
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";

let browser: Browser, bundle: string;
type W = { __调: Record<string, unknown[][]>; __挡?: boolean; __回?: (a: unknown[]) => unknown; __预览?: unknown; __render: (o?: { 持有?: { 有: number; 上限: number } | null; 候选信息?: unknown; 无效原因选项?: string[]; 能恢复?: boolean; 多人?: number; 转走?: boolean; 项目行?: boolean }) => void; __撤客户?: unknown; __撤项目?: unknown };

beforeAll(async () => {
  const plugin: Plugin = { name: "pool-confirm-boundaries", setup(b) {
    const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
    // 每个 action 记下调了什么；window.__挡 = true 时回「没权限」
    const 记 = (名: string, 成: string, 挡: string) => `async(...a)=>{const w=window;(w.__调[${JSON.stringify(名)}]=w.__调[${JSON.stringify(名)}]||[]).push(a);await new Promise(r=>setTimeout(r,60));return w.__挡?${挡}:${成}}`;
    const 公海成 = "(window.__回?window.__回(a):{ok:true,updated:a[0].length,unchanged:0,原负责人:a[0].map(id=>({id,值:''})),项目:{领到:a[2]||[],没领到:[]},给谁:{id:'u1',name:'同事'}})";
    stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
    stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
    stub(/pool-claim-actions$|customers\/pool-actions$/, `export const 领取=${记("领取", 公海成, "{ok:false,error:'只有销售、销售管理、总管理能领'}")},分配公海=${记("分配公海", 公海成, "{ok:false,error:'只有总管理和销售管理能分配'}")},撤销公海=async()=>window.__撤客户??{ok:true,updated:1};`);
    stub(/board-fill-action$|\/project-actions$|project-member-actions$|project-rule-actions$|project-verify-actions$|project-create-actions$|project-profile-actions$|project-edit-actions$|project-followup-actions$/, 补全动作桩("src/actions/project-actions.ts", "export const 领取项目=async()=>({ok:true,updated:0});"));
    stub(/(^|\/)demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
    stub(/^\.\/actions$|\/pool-mark-actions$/, `export const 标无效客户=${记("标无效", "{ok:true,updated:1,unchanged:0}", "{ok:false,error:'只有总管理和销售管理能标无效客户'}")},恢复有效客户=${记("恢复", "{ok:true,updated:1,unchanged:0,能撤:!window.__不能撤}", "{ok:false,error:'只有系统管理员或回收站副手能恢复无效客户'}")},分配公海项目=${记("分配公海项目", "{ok:true,分到:a[0],没分到:[],给谁:{id:'u1',name:'同事'}}", "{ok:false,error:'没权限'}")},撤销公海项目=async(...a)=>{(window.__调.撤销公海项目??=[]).push(a);return window.__撤项目??{ok:true,updated:1}};`);
    b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
  } };
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import Pool from '@/app/(app)/pool/PoolView';
    import {原因手写Provider} from '@/components/ReasonWriteGate';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import {快捷们} from '@/lib/enterprise/unified-pool';
    const 快捷数=Object.fromEntries(快捷们.map(k=>[k,9]));
    const 时=new Date().toISOString();
    const 客=(id,名,o={})=>({id,种:'客户',customerId:id,projectId:null,客户名:名,项目名:null,进程:null,属性:'客户池',最后跟进:null,入池时间:时,创建时间:时,类:'主动退回',累计:1,进程明细:null,入池原因:'—',快捷:'首次退回',原负责人是我:false,...o});
    const 长='某某超长名字的智能制造装备与工业自动化系统集成有限公司华东区域销售服务中心';
    const 行=[客('c1',长),客('c2','蓝湾科技',{号码不全:true}),客('c3','Sahara Games',{类:'无效',快捷:'无效客户',...(window.__无效说明?{无效说明:window.__无效说明}:{})})];
    const 项行=客('p1','北辰文旅',{种:'项目',customerId:'c9',projectId:'p1',项目名:'二期扩容',属性:'线索池'});
    const users=[{id:'u1',name:'李想',email:'a'},{id:'u2',name:'周宁',email:'b'},{id:'u3',name:'一位名字特别特别长的同事欧阳某某某',email:'c'}];
    window.__调={};
    let root;
    const 多=(n)=>Array.from({length:n},(_,i)=>({id:'m'+i,name:'同事'+String(i).padStart(2,'0'),email:'m'+i}));
    window.__render=(o={})=>{ root=root||createRoot(document.getElementById('root')); root.render(<App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}><原因手写Provider 门槛={window.__手写||null}>
      <div style={{display:'flex'}}><nav style={{width:220,flex:'none'}}/><main style={{flex:1,minWidth:0,padding:24}}>
        <Pool 行={o.项目行?[...行,项行]:行} 总数={o.项目行?4:3} 当前页={1} pageSize={20} 快捷数={快捷数} 属性数={{全部:3,线索池:0,商机池:0,订单池:0,客户池:3}} 截断={false} 库里有 filters={{keyword:'',attr:'',quick:'',sort:''}} 渠道筛选项={[]} 能标无效 能恢复={o.能恢复??true} 能分配 users={o.多人?[...users,...多(o.多人)]:users} 候选信息={o.候选信息} 无效原因选项={o.无效原因选项} 持有={o.持有??null} 三态开 转走预览={o.转走?async(ids)=>{(window.__调.转走预览??=[]).push([ids]);await new Promise(r=>setTimeout(r,80));if(window.__预览==='坏')throw new Error('x');return window.__预览??{项目数:0,项目:[]}}:undefined}/>
      </main></div></原因手写Provider></BusinessProvider></App>); };
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, loader: { ".css": "empty" }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function open(width = 1366, o: { 挡?: boolean; 无效说明?: string } = {}) {
  const page = await browser.newPage({ viewport: { width, height: 800 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://route.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://route.test/pool"); await page.addStyleTag({ content: 读全局样式() }); await page.evaluate((话) => { (window as unknown as { __无效说明?: string }).__无效说明 = 话; }, o.无效说明); await page.addScriptTag({ content: bundle }); // 行数据在载入时就定，要先放
  await page.evaluate((挡) => { const w = window as unknown as W; w.__挡 = 挡; w.__render(); }, !!o.挡);
  // 窄屏把表格藏了、换成卡片，等看得见的那一个
  await page.locator("[data-row-key='c1']:visible").first().waitFor();
  return { page, errors };
}
const 调 = (page: Page, 名: string) => page.evaluate((n) => ((window as unknown as W).__调[n] ?? []).length, 名);
const 行 = (page: Page, id: string) => page.locator(`tr[data-row-key='${id}']`);
const 撤销条 = (page: Page) => page.locator(".undo-bar");
/** 领取确认在哪：这一行下面的确认条（展开行 .pool-ask-tr） */
const 确认处 = (page: Page, id: string) => page.locator(`tr.pool-ask-tr:has(.pool-ask[data-for='${id}'])`);

it("单个领取：先原地确认、写清后果；取消不调；确认连点只领一次，之后底部撤销条", async () => {
  const { page, errors } = await open();
  try {
    await page.evaluate(() => (window as unknown as W).__render({ 持有: { 有: 3, 上限: 10 } }));
    const r = 行(page, "c1");
    const q = 确认处(page, "c1");
    await r.getByRole("button", { name: /^领取/ }).click();
    const 确认 = q.getByRole("button", { name: "确认领取" });
    await 确认.waitFor();
    const 后果 = await q.locator(".pool-why").innerText();
    expect(后果).toContain("收回公海");
    expect(后果).toContain("不能再领回");
    expect(await 调(page, "领取")).toBe(0);
    // 取消 → 回到「领取」，什么都没做
    await q.getByRole("button", { name: "取消" }).click();
    await r.getByRole("button", { name: /^领取/ }).waitFor();
    await expect.poll(() => q.locator(".pool-why").count()).toBe(0); // 后果收回去有一下收起动画（原型 pool.claim），等它放完
    expect(await 调(page, "领取")).toBe(0);
    // 再来：确认连点三下只领一次
    await r.getByRole("button", { name: /^领取/ }).click();
    await 确认.click(); await 确认.click({ force: true }).catch(() => {}); await 确认.click({ force: true }).catch(() => {});
    await expect.poll(() => 撤销条(page).count(), { timeout: 10000 }).toBe(1);
    expect(await 调(page, "领取")).toBe(1);
    expect(await 撤销条(page).innerText()).toContain("已领取");
    // 不再弹 antd 顶部提示
    expect(await page.locator(".ant-message-notice").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("号码不全并进领取确认（不另弹框）", async () => {
  const { page } = await open();
  try {
    const r = 行(page, "c2");
    const q = 确认处(page, "c2");
    await r.getByRole("button", { name: /^领取/ }).click();
    await q.getByRole("button", { name: "确认领取" }).waitFor();
    expect(await q.locator(".pool-why").innerText()).toContain("号码不全，领到后记得补全");
    expect(await page.getByRole("dialog").count()).toBe(0);
  } finally { await page.close(); }
});

// 11-20 c2 实操：行内领客户不列名下会一起转走的项目（客户详情页领取前会列）。和详情页同一份数（转走项目预览of）、同一种列法（项目名一行一个，同事在推的只说个数）
it.each([1024, 1280, 1366])("%ipx 行内领客户：原地确认里列出会一起转走的项目，长名字省略不撑出；没项目不列、数不出来不拦", async (w) => {
  const { page, errors } = await open(w);
  try {
    const 长项目 = "超长项目名字".repeat(12);
    await page.evaluate((长) => { const x = window as unknown as W; x.__预览 = { 项目数: 3, 项目: [{ name: 长, 客户: "蓝湾科技", 负责人: "线索公海" }, { name: "二期扩容", 客户: "蓝湾科技" }], 同事: { 项目数: 1 } }; x.__render({ 转走: true }); }, 长项目);
    const r = 行(page, "c1");
    const q = 确认处(page, "c1");
    await r.getByRole("button", { name: /^领取/ }).click();
    await q.getByRole("button", { name: "确认领取" }).waitFor();
    const 名单 = q.locator(".pool-carry");
    await 名单.waitFor();
    expect(await 调(page, "转走预览")).toBe(1);
    expect(JSON.parse(await page.evaluate(() => JSON.stringify((window as unknown as W).__调.转走预览[0])))).toEqual([["c1"]]);
    const 字 = await 名单.innerText();
    expect(字).toContain("会一起转走的 3 个项目");
    expect(字).toContain("二期扩容（蓝湾科技）");
    expect(字).toContain("线索公海");
    expect(字).toContain("有 1 个同事在推的项目");
    // 项目名一行一个、放不下省略：每一项不比名单宽，整页不横滚
    expect(await 名单.locator("li").evaluateAll((ls) => ls.every((l) => l.scrollWidth >= l.clientWidth && l.getBoundingClientRect().right <= l.parentElement!.getBoundingClientRect().right + 1))).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `宽 ${w}`).toBe(true);
    // 确认键照旧在屏里点得到（名单长在名字那一格下面，不挤操作格）
    const 键 = q.getByRole("button", { name: "确认领取" });
    expect(await 键.evaluate((el) => { const b = el.getBoundingClientRect(); const 顶 = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return b.right <= innerWidth && (el === 顶 || el.contains(顶)); })).toBe(true);
    await 键.click();
    await expect.poll(() => 调(page, "领取")).toBe(1);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("行内领客户：名下没有会一起走的项目不列；预览取不到也不拦领取；项目行、没给预览的不去取", async () => {
  const { page, errors } = await open();
  try {
    await page.evaluate(() => { const x = window as unknown as W; x.__预览 = { 项目数: 0, 项目: [] }; x.__render({ 转走: true }); });
    let r = 行(page, "c1");
    let q = 确认处(page, "c1");
    await r.getByRole("button", { name: /^领取/ }).click();
    await q.getByRole("button", { name: "确认领取" }).waitFor();
    await expect.poll(() => 调(page, "转走预览")).toBe(1);
    await page.waitForTimeout(150);
    expect(await q.locator(".pool-carry").count()).toBe(0);
    await q.getByRole("button", { name: "取消" }).click();
    await page.evaluate(() => { (window as unknown as W).__预览 = "坏"; });
    r = 行(page, "c2");
    q = 确认处(page, "c2");
    await r.getByRole("button", { name: /^领取/ }).click();
    await q.getByRole("button", { name: "确认领取" }).click();
    await expect.poll(() => 调(page, "领取")).toBe(1);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("批量领取：选择条原地变确认；不点确认 / 点取消都不领，确认后才领", async () => {
  const { page } = await open();
  try {
    await 行(page, "c1").locator(".ant-checkbox-input").check();
    await 行(page, "c2").locator(".ant-checkbox-input").check();
    const 条 = page.locator(".list-sel");
    await 条.getByRole("button", { name: /^领\s*取$/ }).click();
    const 问 = 条.getByRole("group", { name: "确认批量领取" });
    await 问.waitFor();
    expect(await 问.innerText()).toContain("领取 2 个");
    expect(await 问.innerText()).toContain("不能再领回");
    expect(await 调(page, "领取")).toBe(0);
    await 问.getByRole("button", { name: /取\s*消/ }).click();
    await 条.getByRole("button", { name: /^领\s*取$/ }).waitFor();
    expect(await 调(page, "领取")).toBe(0);
    await 条.getByRole("button", { name: /^领\s*取$/ }).click();
    await 条.getByRole("button", { name: /确认领取/ }).click();
    await expect.poll(() => 调(page, "领取")).toBe(1);
    await expect.poll(() => 撤销条(page).count()).toBe(1);
  } finally { await page.close(); }
});

// 手机宽出卡片、没有批量（手机卡没给 批量），窄的那档取 768
it.each([1440, 768])("批量领取连点两下不越过确认（%i 宽）：确认钮刚出现时不收点击", async (w) => {
  const { page } = await open(w);
  try {
    for (const id of ["c1", "c2"]) await page.locator(`[data-row-key='${id}']:visible .ant-checkbox-input`).first().check();
    const 条 = page.locator(".list-sel");
    // 第二下直接打在确认钮上（不管两颗钮在不在同一处）：绕开 playwright 的可点等待
    await 条.getByRole("button", { name: /^领\s*取$/ }).evaluate(async (b: HTMLButtonElement) => {
      b.click();
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      [...document.querySelectorAll<HTMLButtonElement>(".pool-batch-ask button")].find((x) => x.textContent?.includes("确认领取"))!.click();
    });
    expect(await 调(page, "领取")).toBe(0);
    await 条.getByRole("button", { name: /确认领取/ }).click();
    await expect.poll(() => 调(page, "领取")).toBe(1);
  } finally { await page.close(); }
});

it.each([1440, 390])("批量分配选人框左下那句不被两颗键挤成窄列（%i 宽）", async (w) => {
  const { page } = await open(1440);
  try {
    await 行(page, "c1").locator(".ant-checkbox-input").check();
    await 行(page, "c2").locator(".ant-checkbox-input").check();
    await page.locator(".list-sel").getByRole("button", { name: "分配给同事" }).click();
    await page.getByRole("option", { name: /周宁/ }).click();
    await page.getByRole("button", { name: /下一步：分给 周宁/ }).waitFor();
    if (w !== 1440) await page.setViewportSize({ width: w, height: 800 }); // 手机卡片没有批量条，框开着再收窄
    const 量 = () => page.locator(".pool-pick-eff").evaluate((el) => ({ 句: el.getBoundingClientRect().width, 脚: el.parentElement!.getBoundingClientRect().width, 出: el.parentElement!.scrollWidth - el.parentElement!.clientWidth }));
    await expect.poll(async () => (await 量()).句, { timeout: 10_000 }).toBeGreaterThan(200);
    expect((await 量()).出).toBeLessThanOrEqual(0);
  } finally { await page.close(); }
});

it("标成无效：后果框分条写，取消不标；确认才标", async () => {
  const { page } = await open();
  try {
    await 行(page, "c1").getByRole("button", { name: /更多操作/ }).click();
    const 菜单 = page.locator(".ant-dropdown-menu");
    await 菜单.waitFor();
    // P-界面-43：写全，不用「…」
    expect(await 菜单.innerText()).toContain("分配给同事");
    expect(await 菜单.innerText()).not.toMatch(/…|\.\.\./);
    await page.getByRole("menuitem", { name: "标成无效客户" }).click();
    const 框 = page.getByRole("dialog");
    await 框.waitFor();
    expect(await 框.innerText()).toContain("谁都领不了");
    expect(await 框.innerText()).toContain("系统管理员、回收站副手");
    await 框.getByRole("button", { name: /取\s*消/ }).click();
    await expect.poll(() => page.getByRole("dialog").count()).toBe(0);
    expect(await 调(page, "标无效")).toBe(0);
    await 行(page, "c1").getByRole("button", { name: /更多操作/ }).click();
    await page.getByRole("menuitem", { name: "标成无效客户" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "标成无效" }).click();
    await expect.poll(() => 调(page, "标无效")).toBe(1);
  } finally { await page.close(); }
});

it("批量分配：选人框选好人后进后果框，取消不分；单个分配选人框可搜、回车即分、给撤销条", async () => {
  const { page } = await open();
  try {
    await 行(page, "c1").locator(".ant-checkbox-input").check();
    await 行(page, "c2").locator(".ant-checkbox-input").check();
    const 条 = page.locator(".list-sel");
    expect(await 条.innerText()).not.toMatch(/…/);
    await 条.getByRole("button", { name: "分配给同事" }).click();
    await page.getByRole("option", { name: /周宁/ }).click();
    await page.getByRole("button", { name: /下一步：分给 周宁/ }).click();
    const 框 = page.getByRole("dialog").filter({ hasText: "把 2 个分配给 周宁" });
    await 框.waitFor();
    expect(await 框.innerText()).toContain("号码不全");
    expect(await 调(page, "分配公海")).toBe(0);
    await 框.getByRole("button", { name: /取\s*消/ }).click();
    await expect.poll(() => page.getByRole("dialog").filter({ hasText: "把 2 个分配给" }).count()).toBe(0);
    expect(await 调(page, "分配公海")).toBe(0);
    // 单个：搜 + 回车即分（P-界面-40「选人框里写后果」一类：框里写了后果，点人就是确认）
    await 行(page, "c1").getByRole("button", { name: /更多操作/ }).click();
    await page.getByRole("menuitem", { name: "分配给同事" }).click();
    const 搜 = page.getByLabel("搜同事名字");
    await 搜.waitFor();
    // 打开时不替人选（3704 实操：默认选中项目创建人一点就分出去了）：主键灰着、底下写「先选一位同事」，回车不分
    expect(await page.locator(".pool-pick-eff").innerText()).toContain("先选一位同事");
    expect(await page.getByRole("dialog").getByRole("button", { name: /^分\s*配$/ }).isDisabled()).toBe(true);
    await 搜.press("Enter");
    expect(await 调(page, "分配公海")).toBe(0);
    await 搜.fill("周");
    await 搜.press("ArrowDown");
    expect(await page.locator(".pool-pick-eff").innerText()).toContain("会收到通知");
    await 搜.press("Enter");
    await expect.poll(() => 调(page, "分配公海")).toBe(1);
    await expect.poll(() => 撤销条(page).count()).toBe(1);
    expect(await 撤销条(page).innerText()).toContain("分给 同事");
  } finally { await page.close(); }
});

it("分给管理范围外的同事：撤销条写清撤不了、找谁，不给撤销钮，390 不横滚（T-1076）", async () => {
  const { page, errors } = await open(390);
  try {
    await page.evaluate(() => { (window as unknown as W).__回 = (a) => ({ ok: true, updated: (a[0] as string[]).length, unchanged: 0, 原负责人: (a[0] as string[]).map((id) => ({ id, 值: "" })), 项目: { 领到: [], 没领到: [] }, 给谁: { id: "u1", name: "周宁" }, 撤不了: "撤不了：周宁不在你的管理范围，要收回请让对方退回公海，或找总管理" }); });
    await page.getByRole("button", { name: /更多操作/ }).first().click();
    await page.getByRole("menuitem", { name: "分配给同事" }).click();
    const 搜 = page.getByLabel("搜同事名字");
    await 搜.fill("周");
    await 搜.press("ArrowDown");
    await 搜.press("Enter");
    await expect.poll(() => 撤销条(page).count()).toBe(1);
    expect(await 撤销条(page).innerText()).toContain("撤不了：周宁不在你的管理范围");
    expect(await 撤销条(page).getByRole("button", { name: /^撤销/ }).count()).toBe(0);
    await page.keyboard.press("ControlOrMeta+z");
    expect(await 调(page, "撤销公海")).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("回收站：行上直接「恢复」（P-界面-44），一步完成、给撤销条；无效行没有「⋯」", async () => {
  const { page } = await open();
  try {
    const r = 行(page, "c3");
    expect(await r.getByRole("button", { name: /更多操作/ }).count()).toBe(0);
    expect(await r.getByRole("button", { name: /^领取/ }).count()).toBe(0);
    await r.getByRole("button", { name: /恢\s*复/ }).click();
    await expect.poll(() => 调(page, "恢复")).toBe(1);
    await expect.poll(() => 撤销条(page).count()).toBe(1);
    expect(await 撤销条(page).innerText()).toContain("已恢复");
  } finally { await page.close(); }
});
it("回收站：服务端说这个人撤不了（只有恢复权、不能标无效）的，恢复后不摆撤销条，只写已恢复（T-0991）", async () => {
  const { page } = await open();
  try {
    await page.evaluate(() => { (window as unknown as { __不能撤: boolean }).__不能撤 = true; });
    await 行(page, "c3").getByRole("button", { name: /恢\s*复/ }).click();
    await expect.poll(() => page.locator(".pool-note").count()).toBe(1);
    expect(await page.locator(".pool-note").innerText()).toContain("已恢复");
    expect(await 撤销条(page).count()).toBe(0);
  } finally { await page.close(); }
});

it("权限被挡：领取 / 批量领取 / 标无效 / 分配 / 恢复都不提示成功，原因就地写出来", async () => {
  const { page, errors } = await open(1366, { 挡: true });
  try {
    // 单个领取
    const r = 行(page, "c1");
    const q = 确认处(page, "c1");
    await r.getByRole("button", { name: /^领取/ }).click();
    await q.getByRole("button", { name: "确认领取" }).click();
    await expect.poll(() => q.locator(".pool-row-err").count()).toBe(1);
    expect(await q.locator(".pool-row-err").innerText()).toContain("只有销售");
    // 批量领取
    await 行(page, "c2").locator(".ant-checkbox-input").check();
    const 条 = page.locator(".list-sel");
    await 条.getByRole("button", { name: /^领\s*取$/ }).click();
    await 条.getByRole("button", { name: /确认领取/ }).click();
    await expect.poll(() => 条.locator(".pool-err").count()).toBe(1);
    await 条.getByRole("group", { name: "确认批量领取" }).getByRole("button", { name: /^取\s*消$/ }).click();
    // 标无效：框不关，原因在框里
    await 行(page, "c1").getByRole("button", { name: /更多操作/ }).click();
    await page.getByRole("menuitem", { name: "标成无效客户" }).click();
    const 框 = page.getByRole("dialog");
    await 框.getByRole("button", { name: "标成无效" }).click();
    await expect.poll(() => 框.innerText()).toContain("只有总管理和销售管理能标无效客户");
    await 框.getByRole("button", { name: /取\s*消/ }).click();
    await expect.poll(() => page.getByRole("dialog").count()).toBe(0);
    // 单个分配：框不关，原因在框里
    await 行(page, "c1").getByRole("button", { name: /更多操作/ }).click();
    await page.getByRole("menuitem", { name: "分配给同事" }).click();
    await page.getByLabel("搜同事名字").press("ArrowDown");
    await page.getByLabel("搜同事名字").press("Enter");
    await expect.poll(() => page.locator(".pool-pick-eff").innerText()).toContain("只有总管理和销售管理能分配");
    await page.getByRole("dialog").getByRole("button", { name: /取\s*消/ }).click();
    // 恢复：按钮里写没恢复上
    await 行(page, "c3").getByRole("button", { name: /恢\s*复/ }).click();
    await expect.poll(() => 行(page, "c3").innerText()).toContain("没恢复上");
    // 全程没有撤销条、没有「已领取 / 已恢复 / 已把」
    expect(await 撤销条(page).count()).toBe(0);
    expect(await page.locator("body").innerText()).not.toMatch(/已领取|已恢复|已把|已分给/);
    expect(await page.locator(".ant-message-notice").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it.each([1024, 1280, 1366])("Windows %ipx + 超长同事名：分配选人框里折行不撑破，页面不横向撑出", async (w) => {
  const { page, errors } = await open(w);
  try {
    await 行(page, "c1").getByRole("button", { name: /更多操作/ }).click();
    await page.getByRole("menuitem", { name: "分配给同事" }).click();
    const 人 = page.getByRole("option", { name: /欧阳/ });
    await 人.waitFor();
    expect(await 人.evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("标成无效带原因（P-界面-42）：字典项是小块，选「其他」原地写；没选好确认点不了；原因交给服务端", async () => {
  const { page, errors } = await open();
  try {
    await page.evaluate(() => (window as unknown as W).__render({ 无效原因选项: ["联系方式无效", "重复线索", "其他"] }));
    await 行(page, "c1").getByRole("button", { name: /更多操作/ }).click();
    await page.getByRole("menuitem", { name: "标成无效客户" }).click();
    const 框 = page.getByRole("dialog");
    const 是 = 框.getByRole("button", { name: "标成无效" });
    await 是.waitFor();
    expect(await 框.getByRole("radiogroup", { name: "无效原因" }).getByRole("radio").allInnerTexts()).toEqual(["联系方式无效", "重复线索", "其他"]);
    expect(await 是.isDisabled()).toBe(true);
    await 框.getByRole("radio", { name: "其他" }).click();
    expect(await 是.isDisabled()).toBe(true);
    await 框.getByLabel("无效原因：其他的具体内容").fill("客户已注销");
    await 是.click();
    await expect.poll(() => 调(page, "标无效")).toBe(1);
    expect(await page.evaluate(() => (window as unknown as W).__调["标无效"][0])).toEqual([["c1"], "其他：客户已注销"]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("分配选人框（P-界面-43）：按部门分组，写持有 / 上限，满了的置灰点不了、回车跳过", async () => {
  const { page, errors } = await open();
  try {
    await page.evaluate(() => (window as unknown as W).__render({ 候选信息: { u1: { 组: "销售一组", 组序: 1, 持有: 10, 上限: 10 }, u2: { 组: "销售二组", 组序: 2, 持有: 3, 上限: 10 }, u3: { 组: "", 持有: null, 上限: null } } }));
    await 行(page, "c1").getByRole("button", { name: /更多操作/ }).click();
    await page.getByRole("menuitem", { name: "分配给同事" }).click();
    const 单 = page.getByRole("listbox", { name: "同事" });
    await 单.waitFor();
    expect(await 单.getByRole("group").evaluateAll(els => els.map(e => e.getAttribute("aria-label")))).toEqual(["销售一组", "销售二组", "没分部门"]);
    const 满 = 单.getByRole("option", { name: /李想/ });
    expect(await 满.getAttribute("aria-disabled")).toBe("true");
    expect(await 满.innerText()).toContain("满了 · 10 / 10");
    expect(await 单.getByRole("option", { name: /周宁/ }).innerText()).toContain("3 / 10");
    await 满.click({ force: true });
    expect(await 调(page, "分配公海")).toBe(0);
    // 打开时没有选中；↓ 落在第一个选得了的人（周宁），跳过满了的李想，再回车
    expect(await page.getByRole("button", { name: /^分给/ }).count()).toBe(0);
    await page.getByLabel("搜同事名字").press("ArrowDown");
    expect(await page.getByRole("button", { name: /^分给/ }).innerText()).toContain("周宁");
    await page.getByLabel("搜同事名字").press("Enter");
    await expect.poll(() => 调(page, "分配公海")).toBe(1);
    expect(await page.evaluate(() => (window as unknown as W).__调["分配公海"][0][1])).toBe("u2");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("领取确认后（原型 pool.claim / pool.undo）：按钮处「已领取 ✓」、行滑出；撤销后滑回、按钮复原，不另弹提示", async () => {
  const { page, errors } = await open(1366);
  try {
    const r = 行(page, "c1");
    await r.getByRole("button", { name: /^领取/ }).click();
    await 确认处(page, "c1").getByRole("button", { name: "确认领取" }).click();
    await r.locator(".anticon-check").waitFor();
    expect(await r.innerText()).toContain("已领取");
    await expect.poll(() => r.getAttribute("class")).toContain("pool-row-leave");
    await 撤销条(page).getByRole("button", { name: /撤销/ }).click();
    await expect.poll(() => r.getAttribute("class")).toContain("pool-row-back");
    expect(await r.getAttribute("class")).not.toContain("pool-row-leave");
    await r.getByRole("button", { name: /^领取/ }).waitFor();
    expect(await page.locator(".ant-message-notice").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("390 卡片：无效客户那句带日期和长原因也折行写全，不把页面撑宽（T-1889）", async () => {
  const { page, errors } = await open(390, { 无效说明: "3 月 2 日标的无效，原因：客户工厂已经搬走、电话换了也联系不上，同事上门两次都没见到人" });
  try {
    await page.addStyleTag({ content: "nav{display:none!important}" }); // 测试壳的假侧栏 220 宽，手机上没有
    await page.evaluate(() => (window as unknown as W).__render({ 能恢复: false }));
    const 因 = page.locator("li[data-row-key='c3'] .pool-op-why:visible", { hasText: "3 月 2 日" });
    await 因.waitFor();
    // 这张卡里谁伸出屏幕：列出来，红了直接看到是哪个
    expect(await page.locator("li[data-row-key='c3']:visible").evaluate((li) => [li, ...li.querySelectorAll("*")].filter((e) => e.getBoundingClientRect().right > 391).map((e) => `${e.className} ${Math.round(e.getBoundingClientRect().right)}`))).toEqual([]);
    expect(await 因.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    // 按钮还在名字那一行，这句在它们下面
    expect(await page.locator("li[data-row-key='c3']:visible").evaluate((li) => { const 框 = (s: string) => li.querySelector(s)!.getBoundingClientRect(); const 名 = 框(".dl-card-name"), 钮 = 框(".pool-op button, .dl-card-act button"), 句 = 框(".pool-op-why"); return { 同行: 钮.top < 名.bottom && 钮.bottom > 名.top, 在下: 句.top >= 名.bottom - 1 }; })).toEqual({ 同行: true, 在下: true });
    if (process.env.SHOT_1889) await page.screenshot({ path: process.env.SHOT_1889 });
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it.each([1024, 1280])("回收站（原型 pool.bin）%ipx：不能恢复的人看到领取灰着、原因一行省略号（悬停看全文），不被表格右边裁掉", async (w) => {
  const { page, errors } = await open(w);
  try {
    await page.evaluate(() => (window as unknown as W).__render({ 能恢复: false }));
    const r = 行(page, "c3");
    const 因 = r.locator(".pool-op-why");
    await 因.waitFor();
    expect(await 因.innerText()).toBe("标了无效，要系统管理员先恢复");
    expect(await r.getByRole("button", { name: /^领取/ }).isDisabled()).toBe(true);
    const 量 = await 因.evaluate((el) => {
      const x = el.getBoundingClientRect();
      const 格 = el.closest("td")!.getBoundingClientRect();
      const 框 = el.closest(".ant-table-container")!.getBoundingClientRect();
      const 顶 = document.elementFromPoint(x.left + x.width / 2, x.top + x.height / 2);
      return { 没截: el.scrollWidth <= el.clientWidth + 1, 在格里: x.right <= 格.right + 1, 在表里: x.right <= 框.right + 1, 看得见: !!顶 && el.contains(顶) };
    });
    // 操作列 1440 以下都是 104 宽放不下整句：一行省略号、整句在 title 里（c35331fd5）
    expect(量).toEqual({ 没截: false, 在格里: true, 在表里: true, 看得见: true });
    expect(await 因.getAttribute("title")).toBe("标了无效，要系统管理员先恢复");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("分配选人框（原型 pool.assign）：打开时没有默认选中（上次分给的也不替人选），↓ 选中后带勾、滚到看得见", async () => {
  const { page, errors } = await open();
  try {
    await page.evaluate(() => { localStorage.setItem("pool-assign-recent", JSON.stringify(["m27"])); (window as unknown as W).__render({ 多人: 30 }); });
    await 行(page, "c1").getByRole("button", { name: /更多操作/ }).click();
    await page.getByRole("menuitem", { name: "分配给同事" }).click();
    const 单 = page.getByRole("listbox", { name: "同事" });
    await 单.waitFor();
    // 最近分配给：还在，一点就选；但打开时谁都没选中
    expect(await page.locator(".pool-pick-recent").innerText()).toContain("同事27");
    expect(await page.getByRole("button", { name: /^分给/ }).count()).toBe(0);
    expect(await 单.locator("[aria-selected=true]").count()).toBe(0);
    expect(await 单.locator(".pool-pick-ok").count()).toBe(0);
    // ↓ 从没选中落在第一位
    await page.getByLabel("搜同事名字").press("ArrowDown");
    const 首 = 单.getByRole("option", { name: /李想/ });
    await expect.poll(() => 首.getAttribute("aria-selected")).toBe("true");
    expect(await 首.locator(".pool-pick-ok").count()).toBe(1);
    expect(await page.getByRole("button", { name: /^分给/ }).innerText()).toContain("李想");
    expect(await 调(page, "分配公海")).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

// 复审 11-26 S2：客户行、项目行一起领了，撤销时两部分各说各的——客户那句后面接「另撤销 N 个项目」；
// 一边撤成、另一边 ok:false 不再盖掉整条成「撤销不了」，按「撤成一部分」写（出错样式、整句）
it.each([
  ["客户那句 + 另撤销项目", { ok: true, updated: 1, 提示: "这位刚才已经撤回公海了" }, { ok: true, updated: 1 }, "已撤销；这位刚才已经撤回公海了；另撤销 1 个项目", "撤了"],
  ["客户撤成、项目撤不了", { ok: true, updated: 1 }, { ok: false, error: "已经有人动过了" }, "已撤销 1 位客户；项目没撤销：已经有人动过了", "半"],
  ["客户撤不了、项目撤成", { ok: false, error: "负责人刚被别人改过，这次没有撤销，刷新看看" }, { ok: true, updated: 1 }, "已撤销 1 个项目；客户没撤销：负责人刚被别人改过，这次没有撤销，刷新看看", "半"],
  // 复审 S-f：客户撤成一部分（服务端整句「已撤销 N 位；M 位……没有撤销」）、项目撤成：「另撤销 N 个项目」挪到没撤成的原因前面
  ["客户撤成一部分、项目撤成", { ok: true, updated: 1, 提示: "已撤销 1 位；1 位负责人刚被别人改过，这次没有撤销", 有没撤成: true }, { ok: true, updated: 1 }, "已撤销 1 位；另撤销 1 个项目；1 位负责人刚被别人改过，这次没有撤销", "半"],
  // 项目那边一个都没撤成、服务端没带话（逐个撤、updated 0）：撤销条上说是项目、说为什么，不落「已经有人动过了」这句老话，表格上方也不另冒一条
  ["客户撤成、项目一个没撤成", { ok: true, updated: 1 }, { ok: true, updated: 0 }, "已撤销 1 位客户；1 个项目刚才有人动过，这次没有撤销", "半"],
] as const)("客户 + 项目一起领后撤销：%s", async (_名, 客户回, 项目回, 应, 态) => {
  const { page, errors } = await open();
  try {
    await page.evaluate(([客, 项]) => { const w = window as unknown as W; w.__撤客户 = 客; w.__撤项目 = 项; w.__render({ 项目行: true }); }, [客户回, 项目回] as const);
    await 行(page, "p1").waitFor();
    await 行(page, "c1").locator(".ant-checkbox-input").check();
    await 行(page, "p1").locator(".ant-checkbox-input").check();
    const 条 = page.locator(".list-sel");
    await 条.getByRole("button", { name: /^领\s*取$/ }).click();
    await 条.getByRole("button", { name: /确认领取/ }).click();
    await expect.poll(() => 调(page, "领取")).toBe(1);
    await expect.poll(() => 撤销条(page).count()).toBe(1);
    await 撤销条(page).getByRole("button", { name: /撤销/ }).click();
    await expect.poll(() => 撤销条(page).getAttribute("data-state")).toBe(态);
    expect(await 撤销条(page).locator(".undo-t").innerText()).toBe(应);
    expect(await 撤销条(page).innerText()).not.toContain("撤销不了");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

// 小修 1126-g 第 1 条：只勾项目行（分配走整包撤销）时项目一个都没撤成、客户那一半撤成了，服务端在 提示 里带回客户那句——
// 不再报「撤销不了」（ok:false），按「撤成一部分」写
it.each([
  ["项目 0 个撤成、整包客户那一半撤成了，不报撤销不了", { ok: true, updated: 0, unchanged: 1, 提示: "已撤销 1 位客户" }, "已撤销 1 位客户；1 个项目刚才有人动过，这次没有撤销", "半"],
  // 小修 1126-g 第 4 条：另一个标签页先撤回了这个项目（服务端回 已撤回）：算撤成，不说「有人动过」
  ["另一个标签页先撤回了，说已经撤回公海、不说有人动过", { ok: true, updated: 0, unchanged: 0, 已撤回: 1, 提示: "这个项目刚才已经撤回公海了" }, "已撤销；这个项目刚才已经撤回公海了", "撤了"],
] as const)("只勾项目行撤销：%s", async (_名, 项目回, 应, 态) => {
  const { page, errors } = await open();
  try {
    await page.evaluate((项) => { const w = window as unknown as W; w.__撤项目 = 项; w.__render({ 项目行: true }); }, 项目回);
    await 行(page, "p1").waitFor();
    await 行(page, "p1").locator(".ant-checkbox-input").check();
    const 条 = page.locator(".list-sel");
    await 条.getByRole("button", { name: /^领\s*取$/ }).click();
    await 条.getByRole("button", { name: /确认领取/ }).click();
    await expect.poll(() => 调(page, "领取")).toBe(1);
    await expect.poll(() => 撤销条(page).count()).toBe(1);
    await 撤销条(page).getByRole("button", { name: /撤销/ }).click();
    await expect.poll(() => 撤销条(page).getAttribute("data-state")).toBe(态);
    expect(await 撤销条(page).locator(".undo-t").innerText()).toBe(应);
    expect(await 撤销条(page).innerText()).not.toContain("撤销不了");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

// T-0993：随客户没撤（移交没了结）和出错没撤的是不同的项目，两样都已在 提示 里说了，不再说「有人动过」；再点只交出错那个
it("领三个项目撤销：撤成 1、随客户没撤 1、出错 1，不多说「有人动过」；再点只交出错那个", async () => {
  const { page, errors } = await open();
  try {
    const 话 = "已撤销 1 个项目；1 个项目跟着客户一起没撤；1 个项目没撤成，可以再点一次撤销";
    await page.evaluate((t) => {
      const w = window as unknown as W;
      w.__回 = (a) => ({ ok: true, updated: 0, unchanged: 0, 原负责人: [], 项目: { 领到: ["p1", "p2", "p3"], 没领到: [] }, 领: a[0] });
      w.__撤项目 = { ok: true, updated: 1, unchanged: 2, 有没撤成: true, 随客户没撤: 1, 没撤完: { 项目: ["p3"], 客户: [] }, 提示: t };
      w.__render({ 项目行: true });
    }, 话);
    await 行(page, "p1").waitFor();
    await 行(page, "p1").locator(".ant-checkbox-input").check();
    const 条 = page.locator(".list-sel");
    await 条.getByRole("button", { name: /^领\s*取$/ }).click();
    await 条.getByRole("button", { name: /确认领取/ }).click();
    await expect.poll(() => 撤销条(page).count()).toBe(1);
    await 撤销条(page).getByRole("button", { name: /撤销/ }).click();
    await expect.poll(() => 撤销条(page).getAttribute("data-state")).toBe("半");
    expect(await 撤销条(page).locator(".undo-t").innerText()).toBe(话);
    await page.evaluate(() => { (window as unknown as W).__撤项目 = { ok: true, updated: 1, unchanged: 0 }; });
    await 撤销条(page).getByRole("button", { name: /撤销/ }).click();
    await expect.poll(() => 撤销条(page).getAttribute("data-state")).toBe("撤了");
    expect(await page.evaluate(() => (window as unknown as W).__调.撤销公海项目.map((a) => a[1]))).toEqual([["p1", "p2", "p3"], ["p3"]]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

// 11-30 公海分配 / 领取混着标了无效的客户：服务端回 无效说明（逐个列名），公海页和客户列表页同一句（G13）
const 无效话 = (动: "分" | "领") => `这几个是无效客户，没${动}：Sahara Games、另一个无效客户`;
async function 装回(page: Page, 话: string, 分: boolean) {
  await page.evaluate(([t, f]) => { (window as unknown as W).__回 = (a) => ({ ok: true, updated: 1, unchanged: 0, 没权限: 1, 无效: 1, 无效说明: t, 原负责人: [{ id: (a[0] as string[])[0], 值: "" }], 项目: { 领到: [], 没领到: [] }, ...(f ? { 给谁: { id: "u1", name: "同事" } } : {}) }); }, [话, 分] as [string, boolean]);
}
it("批量领取混着标了无效的：回执里带「是无效客户，没领」和客户名", async () => {
  const { page, errors } = await open();
  try {
    await 装回(page, 无效话("领"), false);
    await 行(page, "c1").locator(".ant-checkbox-input").check();
    await 行(page, "c3").locator(".ant-checkbox-input").check();
    const 条 = page.locator(".list-sel");
    await 条.getByRole("button", { name: /^领\s*取$/ }).click();
    await 条.getByRole("group", { name: "确认批量领取" }).getByRole("button", { name: /确\s*认/ }).click();
    await page.locator(".pool-note").waitFor();
    const 话 = await page.locator(".pool-note").innerText();
    expect(话).toContain("是无效客户，没领");
    expect(话).toContain("Sahara Games");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("批量分配混着标了无效的：回执里带「是无效客户，没分」和客户名", async () => {
  const { page, errors } = await open();
  try {
    await 装回(page, 无效话("分"), true);
    await 行(page, "c1").locator(".ant-checkbox-input").check();
    await 行(page, "c3").locator(".ant-checkbox-input").check();
    const 条 = page.locator(".list-sel");
    await 条.getByRole("button", { name: "分配给同事" }).click();
    await page.getByRole("option", { name: /周宁/ }).click();
    await page.getByRole("button", { name: /下一步：分给 周宁/ }).click();
    const 框 = page.getByRole("dialog").filter({ hasText: "分配给 周宁" });
    await 框.waitFor();
    await 框.getByRole("button", { name: /^分\s*配$/ }).click();
    await page.locator(".pool-note").waitFor();
    const 话 = await page.locator(".pool-note").innerText();
    expect(话).toContain("是无效客户，没分");
    expect(话).toContain("Sahara Games");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it.each([[true, 1366], [true, 390], [false, 1366]])("T-1086 公海标无效：开关 %s（%i 宽）", async (开, 宽) => {
  const { page, errors } = await open(宽);
  try {
    await page.evaluate((v) => { const w = window as unknown as W & { __手写: unknown }; w.__手写 = v ? { 字: 10, 词: 5 } : null; w.__render(); }, 开);
    await page.locator("[data-row-key='c1']:visible").first().getByRole("button", { name: /更多操作/ }).click();
    await page.getByRole("menuitem", { name: "标成无效客户" }).click();
    const 框 = page.getByRole("dialog");
    await 框.waitFor();
    if (!开) expect(await 框.getByRole("textbox").count()).toBe(0);
    else {
      const 键 = 框.getByRole("button", { name: "标成无效" });
      expect(await 键.isDisabled()).toBe(true);
      await 框.getByRole("textbox", { name: "无效原因" }).fill("对方今年没有预算了，明年再说"); // 编造
      await 键.click();
      await expect.poll(() => page.evaluate(() => JSON.stringify((window as unknown as W).__调["标无效"] ?? []))).toContain("对方今年没有预算了");
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("接手人在管理范围外：单个选人框、批量确认框都先说撤不了；范围内照旧写 8 秒可撤销；只分项目行照旧能撤", async () => {
  const { page, errors } = await open();
  try {
    await page.evaluate(() => (window as unknown as W).__render({ 项目行: true, 候选信息: { u2: { 组: "", 持有: null, 上限: null, 撤不了: true } } }));
    const 菜单开 = async (id: string) => {
      await 行(page, id).getByRole("button", { name: /更多操作/ }).click();
      await page.getByRole("menuitem", { name: "分配给同事" }).click();
    };
    const 后果 = page.locator(".pool-pick-eff");
    const 指 = async (名: string) => {
      const 搜 = page.getByLabel("搜同事名字");
      await 搜.fill(名);
      await 搜.press("ArrowDown");
      await expect.poll(() => 后果.innerText()).toContain("会收到通知");
      return 后果.innerText();
    };
    const 关 = async () => { await page.keyboard.press("Escape"); await page.getByLabel("搜同事名字").waitFor({ state: "hidden" }); };
    const 撤不了话 = "TA 不在你的管理范围，分完撤不了，要收回请让对方退回或找总管理";
    await 菜单开("c1");
    expect(await 指("周")).toContain(撤不了话);
    expect(await 后果.innerText()).not.toContain("可撤销");
    expect(await 指("李")).toContain("8 秒内可撤销");
    await 关();
    await 菜单开("p1");
    expect(await 指("周")).toContain("8 秒内可撤销");
    await 关();
    await 行(page, "c1").getByRole("checkbox").check();
    await page.getByRole("button", { name: "分配给同事", exact: true }).click();
    await page.getByLabel("搜同事名字").fill("周");
    await page.getByLabel("搜同事名字").press("ArrowDown");
    await page.getByRole("button", { name: /下一步/ }).click();
    await page.getByText(撤不了话).waitFor();
    expect(await page.getByText("分完 8 秒内可撤销").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
