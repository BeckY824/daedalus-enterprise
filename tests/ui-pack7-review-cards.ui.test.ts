/**
 * UI pack7 复盘页卡片（T-0235 / T-0237 / T-0238 的样式半、T-0246）。
 *
 *   真浏览器 + 真 antd + globals.css + overview/review-cards.css + channels/chan-kpi-cards.css（渠道数字条）：
 *   T-0235 复盘卡（待办列表 / 数据页的卡）没有 1px 边、内层圆角 12（--r-inner）、无阴影，卡与卡之间 ≥ 16
 *   T-0237 任务数字条（12-25 一轮审看起一整条）、数据 6 格 / 4 格、渠道 6 格各是独立白卡（格距 16、格自己没边、统计条外框没了）；选中的那张铺品牌浅底、没有环和底边条；
 *          超时预警里「规则未开启」那条没有第二层框
 *   T-0238 复盘里的下拉（看谁 / 导入批次 / 卡点 / 沟通方式）高 32、带 1px --input-line 边（和列表筛选行一套）
 *   暗色（data-mode="dark"）：同样没边、没有阴影
 *   全宽：1024 / 1280 / 1366 / 390 都不横向撑出
 * T-0919 起和公海、客户页同一套白块：灰底、无描边无阴影、块间距和格距都是 16。
 * 不依赖「今天」：待办行不带日期。
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";
import { 读全局样式, 读样式文件 } from "./css-read";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "ui-pack7-review-cards", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(u){(window.__去||=[]).push(u)},replace(u){(window.__去||=[]).push(u)},prefetch(){}});export const useSearchParams=()=>new URLSearchParams(window.__sp||'');export const usePathname=()=>location.pathname;");
  stub(/^next\/link$/, "export default function L({children,prefetch,...p}){return <a {...p}>{children}</a>}");
  stub(/project\/home-cards$/, "export const 即将逾期天数=3; export const 项目页回收筛={名:'3 天内回公海的项目',说明:''};");
  stub(/overview\/CustomerWorldMap$/, "export default function M(){return null}");
  stub(/(^|\/)demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
  stub(/customer-detail-actions$|follow-pick-actions$|customers\/\[id\]\/actions$|actions\/task-actions$/, 补全动作桩("src/actions/customer-detail-actions.ts", "export const toggleTask=async()=>({ok:true}),completePlan=async()=>({ok:true});export const 沟通可选项目=async()=>({ok:true,项目们:null,能建项目:true});"));
  stub(/board-fill-action$|\/project-actions$|project-member-actions$|project-rule-actions$|project-verify-actions$|project-create-actions$|project-profile-actions$|project-edit-actions$|project-followup-actions$|projects\/actions$/, 补全动作桩("src/actions/project-actions.ts", "export const 记项目沟通Action=async()=>({ok:true});"));
  stub(/follow-method-actions$/, 补全动作桩("src/actions/follow-method-actions.ts", "export const 沟通方式选项=async()=>null;export const 发起主体选项=async()=>null;export const 我常用的沟通方式=async()=>null;", "async()=>null"));
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {flushSync} from 'react-dom';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import DataShell from '@/packs/board/ui/overview/DataShell';
    import BoardTodos from '@/packs/board/ui/overview/BoardTodos';
    import FilterSelect from '@/components/FilterSelect';
    import {KPI排,复盘提醒排} from '@/packs/board/ui/overview/ReviewSummary';
    const root=createRoot(document.getElementById('root'));
    const 包=(x)=><ConfigProvider locale={zhCN}><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}><div style={{padding:'0 16px'}}>{x}</div></BusinessProvider></App></ConfigProvider>;
    const 行=(n)=>Array.from({length:n},(_,i)=>({key:'task:'+i,kind:'task',id:String(i),时间:null,明确钟点:true,内容:'第'+i+'条跟进',customerId:'c'+i,customerName:'客户'+i,projectName:null,ownerId:'u1',ownerName:'负责人',组:'逾期',去:'/projects/p'+i}));
    window.__任务=()=>{window.__sp='tab=todo';flushSync(()=>root.render(包(
      <DataShell view="现在" 项目 页签="todo" 选人={{选项:[{value:'u1',label:'负责人'}],当前:'',我:'u1'}}>
        <BoardTodos 数={{计数:{overdue:3,today:2,week:1,all:6},总数:3,页:1,行:行(3)}} 布局="list" 卡="overdue" 只看自己={false} 看全员={true}/>
      </DataShell>)))};
    window.__数据=()=>{window.__sp='tab=data';flushSync(()=>root.render(包(
      <DataShell view="现在" 项目 页签="data" 选人={{选项:[{value:'u1',label:'负责人'}],当前:'',我:'u1'}} 批次={{当前:'',选项:[{value:'',label:'全部批次'},{value:'b1',label:'批次一'}]}}>
        <div className="rv-sheet">
        <KPI排 名="现在手上" 格们={Array.from({length:6},(_,i)=>({k:'指标'+i,值:String(i),注:'说明'+i,去:i%2?'/projects':undefined}))}/>
        <KPI排 名="阶段" 列={4} 格们={Array.from({length:4},(_,i)=>({k:'阶段'+i,值:String(i),注:'说明'}))}/>
        <复盘提醒排 分布={{总数:2,按主体:[{主体:'报价',数:2}],按状态:[]}} 预警={[]} 将回公海={null}/>
        </div>
      </DataShell>)))};
    window.__下拉=()=>{flushSync(()=>root.render(包(<div><FilterSelect className="rbk-sel fp-sel" aria-label="卡点类型" value="" options={[{value:'',label:'全部类型'},{value:'a',label:'甲'}]}/><FilterSelect className="rtalk-m fp-sel" aria-label="沟通方式" value="" options={[{value:'',label:'全部方式'},{value:'a',label:'电话'}]}/></div>)))};
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(width: number, 画: "__任务" | "__数据" | "__下拉", 暗 = false): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  page.setDefaultTimeout(5000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://pack7.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<!doctype html><meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://pack7.test");
  if (暗) await page.evaluate(() => document.documentElement.setAttribute("data-mode", "dark"));
  await page.addStyleTag({ content: 读全局样式() });
  if (暗) await page.addStyleTag({ content: 读样式文件("dark.css") });
  await page.addStyleTag({ path: path.resolve("src/packs/board/ui/overview/review-cards.css") });
  await page.addScriptTag({ content: bundle });
  await page.evaluate((k) => (window as unknown as Record<string, () => void>)[k](), 画);
  return { page, errors };
}
const 变量色 = (page: Page, 名: string) => page.evaluate((n) => { const d = document.createElement("i"); d.style.color = `var(${n})`; document.body.append(d); const c = getComputedStyle(d).color; d.remove(); return c; }, 名);
/** 带 LA_SHOT 目录时拍玻璃、深色各一张（看图用，不参与断言） */
async function 拍(page: Page, 名: string) {
  if (!process.env.LA_SHOT) return;
  await page.screenshot({ path: `${process.env.LA_SHOT}/review-${名}-1440-frost.png` });
  const 标 = await page.addStyleTag({ content: 读样式文件("dark.css") + 读样式文件("antd-dark.css") });
  await page.evaluate(() => document.documentElement.setAttribute("data-mode", "dark"));
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${process.env.LA_SHOT}/review-${名}-1440-dark.png` });
  await page.evaluate(() => document.documentElement.removeAttribute("data-mode"));
  await 标.evaluate((e) => (e as Element).remove());
}
const 不溢出 = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const 样式 = (page: Page, 选: string, n = 0) => page.locator(选).nth(n).evaluate((el) => {
  const c = getComputedStyle(el);
  return { 边: ["Top", "Right", "Bottom", "Left"].map((s) => parseFloat(c.getPropertyValue(`border-${s.toLowerCase()}-width`))), 圆角: c.borderTopLeftRadius, 影: c.boxShadow, 底: c.backgroundColor, 高: el.getBoundingClientRect().height, 左: el.getBoundingClientRect().left, 右: el.getBoundingClientRect().right, 上: el.getBoundingClientRect().top, 下: el.getBoundingClientRect().bottom };
});

/** 12-26：内容放进白玻璃模块（29-glass-card.css）——1px 边、圆角 16；浅色带 --glass-shadow，暗色无影 */
const 玻璃影 = (page: Page) => page.evaluate(() => { const s = document.createElement("span"); s.style.boxShadow = "var(--glass-shadow)"; document.body.append(s); const c = getComputedStyle(s).boxShadow; s.remove(); return c; });

// 依据：用户 12-25 一轮审看，任务页四张卡换成一条数字条（公用件 MetricStrip）
it("T-0235 / T-0237 任务页签：数字条一整块白玻璃模块；4 项不各做成卡，选中只标签加粗", async () => {
  for (const w of [390, 768, 1024, 1199, 1200, 1240, 1280, 1366, 1440, 1536]) {
    const { page, errors } = await 开(w, "__任务");
    await page.locator(".btodo-strip").waitFor();
    if (w === 1440) await 拍(page, "todo");
    const 项 = page.locator(".btodo-strip .kit-metric");
    expect(await 项.count()).toBe(4);
    const 条 = await 样式(page, ".btodo-strip");
    const 影 = await 玻璃影(page);
    expect([条.边, 条.圆角, 条.影], `${w} 数字条一张玻璃卡`).toEqual([[1, 1, 1, 1], "16px", 影]);
    for (let i = 0; i < 4; i++) {
      const s = await 样式(page, ".btodo-strip .kit-metric", i);
      expect([s.影, s.底], `${w} 项 ${i} 不是卡`).toEqual(["none", "rgba(0, 0, 0, 0)"]);
    }
    // 选中的是「逾期」（卡 = overdue）：不画框、不铺底、没有底边条，只标签加粗
    const 选中 = await 项.nth(0).evaluate((el) => ({ on: el.hasAttribute("data-on"), 影: getComputedStyle(el).boxShadow, 重: getComputedStyle(el.querySelector(".kit-metric-k")!).fontWeight, 条: getComputedStyle(el, "::after").content }));
    expect([选中.on, 选中.影, 选中.重]).toEqual([true, "none", "600"]);
    expect(["none", "normal"]).toContain(选中.条);
    const 表卡 = await 样式(page, 'section[aria-label="待办列表"]');
    expect([表卡.边, 表卡.圆角, 表卡.影]).toEqual([[1, 1, 1, 1], "16px", 影]);
    // 数字条与下面的卡间距 = 模块间距 --wmod-gap
    expect(Math.round(表卡.上 - 条.下)).toBe(10);
    // T-0246：筛着逾期，看板 / 列表胶囊还在
    expect(await page.locator(".btodo-lay").count(), `${w} 胶囊`).toBe(1);
    expect(await 不溢出(page), `${w} 不横滚`).toBe(true);
    expect(errors).toEqual([]);
    await page.close();
  }
});

// UI-1226 戊三（用户 12-25 一轮审看）：数据页签十个数字收成两条数字条，每格不套框（原「每格独立白卡」作废）；12-26 每块一张玻璃模块
it("T-0237 / T-0238 数据页签：6 格 + 4 格两条数字条里每格不套框；超时预警一张玻璃模块、「规则未开启」没有第二层框；看谁 / 导入批次 高 32、带边框", async () => {
  for (const w of [390, 768, 1024, 1199, 1200, 1240, 1280, 1366, 1440, 1536]) {
    const { page, errors } = await 开(w, "__数据");
    await page.locator(".kit-metrics").first().waitFor();
    if (w === 1440) await 拍(page, "data");
    for (const [名, n] of [["现在手上", 6], ["阶段", 4]] as const) {
      const 排 = page.locator(`ul[aria-label="${名}"] .kit-metric`);
      expect(await 排.count()).toBe(n);
      for (let i = 0; i < n; i++) {
        const s = await 排.nth(i).evaluate((el) => { const c = getComputedStyle(el); return { 边: ["top", "right", "bottom"].map((x) => parseFloat(c.getPropertyValue(`border-${x}-width`))), 影: c.boxShadow }; });
        expect(s.边, `${w} ${名} ${i} 没框`).toEqual([0, 0, 0]);
        expect(s.影).toBe("none");
      }
    }
    const 警 = page.locator('section[aria-label="超时预警"]');
    const 卡 = await 样式(page, 'section[aria-label="超时预警"]');
    expect([卡.边, 卡.圆角, 卡.影]).toEqual([[1, 1, 1, 1], "16px", await 玻璃影(page)]); // 12-26：每块一张玻璃卡
    const 里 = await 警.locator(".btodo-notice").evaluate((el) => { const c = getComputedStyle(el); return { 边: parseFloat(c.borderTopWidth), 底: c.backgroundColor, 圆角: c.borderTopLeftRadius }; });
    expect(里.边, `${w} 预警卡里没有第二层框`).toBe(0);
    expect(里.底).toBe("rgba(0, 0, 0, 0)");
    for (const 选 of [".data-shell-who .ant-select, .data-shell-who.ant-select", ".data-shell-batch.ant-select, .data-shell-batch .ant-select"]) {
      const 框 = page.locator(选).first();
      if (await 框.count() === 0 || !(await 框.isVisible())) continue; // 390 看谁收成按钮
      const s = await 框.evaluate((el) => { const c = getComputedStyle(el); return { 高: el.getBoundingClientRect().height, 边: parseFloat(c.borderTopWidth) }; });
      expect(s.高, `${w} ${选}`).toBe(32);
      expect(s.边).toBe(1);
      expect(await 框.evaluate((el) => getComputedStyle(el).borderTopColor), `${w} ${选} 边线色`).toBe(await 变量色(page, "--input-line"));
    }
    expect(await 不溢出(page), `${w} 不横滚`).toBe(true);
    expect(errors).toEqual([]);
    await page.close();
  }
});

it("T-0238 卡点 / 沟通的下拉高 32、带边框", async () => {
  const { page } = await 开(1280, "__下拉");
  for (const 类 of [".rbk-sel", ".rtalk-m"]) {
    const s = await page.locator(类).first().evaluate((el) => ({ 高: el.getBoundingClientRect().height, 边: parseFloat(getComputedStyle(el).borderTopWidth) }));
    expect(s, 类).toEqual({ 高: 32, 边: 1 });
  }
  await page.close();
});

it("暗色：卡 / KPI 一样是带细边的玻璃模块、没有阴影", async () => {
  const { page } = await 开(1280, "__任务", true);
  await page.locator(".btodo-strip").waitFor();
  for (const 选 of [".btodo-strip", 'section[aria-label="待办列表"]']) {
    const s = await 样式(page, 选);
    expect([s.边, s.圆角, s.影], 选).toEqual([[1, 1, 1, 1], "16px", "none"]);
  }
  await page.close();
});

// 我们的样子「数字条」：渠道六个数和首页、复盘同一个件，一条（原「6 张独立白卡」作废），12-26 整条放进一张玻璃模块
it("渠道 6 格 KPI：一条公用数字条放在一张玻璃模块里，里面不再套框；宽屏一行六个，相邻一条细竖线", async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await page.setContent("<!doctype html><meta charset='utf-8'><div id='x'></div>");
  await page.addStyleTag({ content: 读全局样式() });
  await page.addStyleTag({ path: path.resolve("src/packs/channels/ui/chan-kpi-cards.css") });
  await page.evaluate(() => { document.getElementById("x")!.innerHTML = `<section class="chan-dash"><div class="chan-dash-nums"><div class="kit-metrics"><ul class="kit-metrics-l">${"<li class='kit-metric'><span class='kit-metric-k'>标签</span><span class='kit-metric-v'><span class='chan-dash-kv'>1</span></span></li>".repeat(6)}</ul></div></div></section>`; });
  const 条 = await 样式(page, ".chan-dash-nums");
  expect([条.边, 条.圆角, 条.影]).toEqual([[1, 1, 1, 1], "16px", await 玻璃影(page)]);
  for (const 选 of [".chan-dash-nums .kit-metrics", ".chan-dash-nums .kit-metric"]) {
    const s = await 样式(page, 选);
    expect([s.边, s.影, s.底], 选).toEqual([[0, 0, 0, 0], "none", "rgba(0, 0, 0, 0)"]);
  }
  const 项 = page.locator(".chan-dash-nums .kit-metric");
  const 上 = await 项.evaluateAll((es) => es.map((e) => Math.round(e.getBoundingClientRect().top)));
  expect(上.length).toBe(6);
  expect(new Set(上).size).toBe(1);
  expect(await 项.nth(1).evaluate((e) => getComputedStyle(e, "::before").width)).toBe("1px");
  await page.close();
});
