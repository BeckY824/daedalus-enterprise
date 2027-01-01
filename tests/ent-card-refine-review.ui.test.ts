import { 读样式文件 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";
/* 卡片改进 · 第三阶段（11-23，原型-卡片改进-20261123「改后」；用户 11-23 定最终外观：现状主题、白页面底 + 白卡）：复盘任务页、首页指标卡在真浏览器里量。
   真 DataShell + BoardTodos、真 HomeCards + globals.css，只桩掉服务端动作（桩照 ent-design-rb-layout）。钉的是：
   数字条（逾期 / 今天到期 / 本周到期 / 全部待办）一整条、不套框，选中只标签加粗（12-25 一轮审看）；
   390 是 2×2；页签行没有底线；看板列之间只留白；首页指标是一行小字（标签 13 灰、不铺底；12-25 首页甲）；
   外观只剩一套（11-23 删了换皮主题和底色开关），这些就是默认样子；暗黑跟着 token */
let browser: Browser, bundle: string;
const plugin: Plugin = { name: "card-refine-review", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/link$/, "import React from 'react';export default function L({href,prefetch,...p}){return <a href={href} {...p}/>}");
  stub(/^next\/navigation$/, "const 记=(u)=>{(window.__去||(window.__去=[])).push(u)};export const useRouter=()=>({push:记,refresh(){},replace:记,prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);");
  stub(/(^|\/)demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
  stub(/customer-detail-actions$|follow-pick-actions$|customers\/\[id\]\/actions$|actions\/task-actions$/, 补全动作桩("src/actions/customer-detail-actions.ts", "export const toggleTask=async()=>({ok:true}),completePlan=async()=>({ok:true});export const 沟通可选项目=async()=>({ok:true,项目们:null,能建项目:true});"));
  stub(/board-fill-action$|\/project-actions$|project-member-actions$|project-rule-actions$|project-verify-actions$|project-create-actions$|project-profile-actions$|project-edit-actions$|project-followup-actions$|projects\/actions$/, 补全动作桩("src/actions/project-actions.ts", "export const 记项目沟通Action=async()=>({ok:true});"));
  stub(/follow-method-actions$/, 补全动作桩("src/actions/follow-method-actions.ts", "export const 沟通方式选项=async()=>null;export const 发起主体选项=async()=>null;export const 我常用的沟通方式=async()=>null;", "async()=>null"));
  b.onLoad({ filter: /.*/, namespace: "stub" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import DataShell from '@/packs/board/ui/overview/DataShell';
    import BoardTodos from '@/packs/board/ui/overview/BoardTodos';
    import HomeCards from '@/app/(app)/dashboard/HomeCards';
    import {BusinessProvider} from '@/lib/business-client';
    import {DEFAULT_BUSINESS} from '@/lib/business-config';
    const 长='某某超长名字的智能制造装备与工业自动化系统集成有限公司华东区域销售总监';
    const 天前=(n)=>new Date(Date.now()-n*86400000).toISOString();
    const 行=(前,n,组)=>Array.from({length:n},(_,i)=>({
      key:前+':'+i, kind:'task', id:前+i, 时间:天前(3+i), 明确钟点:true,
      内容:'第'+i+'条：'+长+'的方案回访和报价确认', customerId:'c'+i, customerName:长+i, projectName:'华东二期产线改造项目'+长,
      ownerId:'u1', ownerName:'很长很长的负责人名字', 组, 去:'/projects/p'+i,
    }));
    const root=()=>window.__root||(window.__root=createRoot(document.getElementById('root')));
    window.__画=(o)=>{
      const 计数={overdue:o.逾期??3,today:1,week:0,all:6};
      const 看板={计数,列:{overdue:{总数:3,行:行('overdue',3,'逾期')},today:{总数:1,行:行('today',1,'今天')},later:{总数:2,行:行('later',2,'以后')}}};
      root().render(<App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}>
        <DataShell view="现在" 项目 页签="todo" 选人={{选项:[{value:'u1',label:'小王'}],当前:''}}>
          <BoardTodos 数={{计数,总数:6,页:1,行:[]}} 看板={o.卡&&o.卡!=='all'?undefined:看板} 布局="board" 卡={o.卡??'all'} 只看自己={false} 看全员={true}/>
        </DataShell>
      </BusinessProvider></App>);
    };
    window.__首页=()=>root().render(<div className="cli cli-empty"><div className="cli-ck"><div className="cli-ck-g">
      <div className="cli-col cli-frame"><div style={{height:240}}/></div>
      <HomeCards 数={{"month-new":591,key:123,"no-follow":4802,"due-soon":0}}/>
    </div></div></div>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" });
  bundle = r.outputFiles[0].text; browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

type 参 = { 首页?: boolean; 卡?: string; 逾期?: number; 暗?: boolean };
/** 壳照 ent-design-rb-layout：正文在 main.app-content 里，电脑宽左边让出左栏 220、正文内边距 22 / 26 */
async function 开(width: number, o: 参 = {}) {
  const 手 = width < 768;
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, hasTouch: 手 });
  const page = await ctx.newPage(); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  const 属 = ` data-mode="${o.暗 ? "dark" : "light"}"`;
  const 壳 = `<div class='has-ai-fab'><main class='main app-content'><div id='root'></div></main></div>`;
  await page.route("http://card-refine.test/**", r => r.fulfill({ contentType: "text/html", body: `<!doctype html><html${属}><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><style>body{margin:0;background:var(--page-bg)}</style>${壳}</html>` }));
  await page.goto(`http://card-refine.test/${o.首页 ? "dashboard" : "overview"}`);
  // 和 layout.tsx 同序：globals → antd-dark → dark（dark.css 只在 data-mode="dark" 下生效，浅色也挂上无妨）
  for (const f of ["globals.css", "antd-dark.css", "dark.css"]) await page.addStyleTag({ content: 读样式文件(f) });
  if (!o.首页) await page.addStyleTag({ path: path.resolve("src/packs/board/ui/overview/review-cards.css") }); // 和 overview/page.tsx 一样
  await page.addStyleTag({ content: 手 ? ".app-content{display:block}" : ".app-content{display:block;margin-left:220px;padding:22px 26px}" });
  await page.addScriptTag({ content: bundle });
  if (o.首页) { await page.evaluate(() => (window as unknown as { __首页: () => void }).__首页()); await page.locator(".home-cards").waitFor(); }
  else { await page.evaluate(a => (window as unknown as { __画: (o: object) => void }).__画(a), o as object); await page.locator(".btodo-strip").waitFor(); }
  await page.waitForTimeout(300);
  return { page, errors, close: () => ctx.close() };
}
const 量变量 = (page: Page, v: string, 属 = "color") => page.evaluate(([v, 属]) => { const s = document.createElement("span"); s.style.setProperty(属, `var(${v})`); document.body.append(s); const c = getComputedStyle(s).getPropertyValue(属); s.remove(); return c; }, [v, 属]);

const 框 = async (l: import("playwright").Locator) => { const b = (await l.boundingBox())!; return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) }; };
const 字 = (l: import("playwright").Locator) => l.first().evaluate(e => { const s = getComputedStyle(e); return { 号: s.fontSize, 重: s.fontWeight, 色: s.color, 行高: s.lineHeight }; });
/** 选中那一格的底边色条（::after）：相对格子的左右缩进、离底边、高、色 */
/** 选中那一格的整圈描边 + 浅光环（inset box-shadow，12-08 UI-1208f D1 取代原来的底边色条）：返回两圈的色 */
const 环 = (l: import("playwright").Locator) => l.evaluate(e => { const v = getComputedStyle(e).boxShadow; const 段 = v.match(/rgba?\([^)]*\)/g) ?? []; return { 有环: v !== "none", 圈数: 段.length, 里: 段[0] ?? "", 外: 段[1] ?? "", 底条: getComputedStyle(e, "::after").content !== "none" }; });
const 不横滚 = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

// 依据：用户 12-25 一轮审看，任务页改数字条和清单行（公用件 MetricStrip / TaskRow）；12-26 内容放进白玻璃模块，条和清单各一张
it("数字条一整条（1024 / 1280）：一个白玻璃模块（1px 边、圆角 16、--glass-shadow）；四项一行、相邻一条细竖线；页签行没有底线", async () => {
  for (const w of [1024, 1280]) {
    const { page, errors, close } = await 开(w);
    try {
      const 线 = await 量变量(page, "--line-soft", "border-top-color");
      const 条 = page.locator(".btodo-strip");
      expect(await 条.evaluate(e => { const s = getComputedStyle(e); return `${s.borderTopWidth} ${s.borderTopLeftRadius} ${s.boxShadow} ${s.backgroundImage}`; }), `宽 ${w}`).toBe(`1px 16px ${await 量变量(page, "--glass-shadow", "box-shadow")} ${await 量变量(page, "--glass", "background-image")}`);
      const 格 = page.locator(".btodo-strip .kit-metric");
      expect(await 格.count()).toBe(4);
      const 格框 = await Promise.all([0, 1, 2, 3].map(i => 框(格.nth(i))));
      expect(new Set(格框.map(b => b.y)).size, `宽 ${w}：一行`).toBe(1);
      const 边 = await 格.evaluateAll(es => es.slice(1).map(e => { const s = getComputedStyle(e, "::before"); return `${s.width} ${s.backgroundColor} ${getComputedStyle(e).borderTopWidth}`; }));
      expect(new Set(边), `宽 ${w}：项间竖线`).toEqual(new Set([`1px ${线} 0px`]));
      // 页签行不画底线（用户 12-25）：antd Tabs nav 的 ::before
      expect(await page.locator(".data-shell-tabs > .ant-tabs-nav").evaluate(e => getComputedStyle(e, "::before").borderBottomWidth)).toBe("0px");
      const 单 = await 框(page.locator('section[aria-label="待办列表"]'));
      const 条框 = await 框(条);
      expect(单.y - (条框.y + 条框.h), `宽 ${w}：卡距`).toBe(10);
      expect(await 不横滚(page)).toBe(true);
      expect(errors).toEqual([]);
    } finally { await close(); }
  }
});

it("数字条选中：不画框、不铺底、没有底边色条，只标签 600、主文字色（12-25）；悬停只数字变蓝；字：标签 13 灰、大数 600", async () => {
  const { page, errors, close } = await 开(1280);
  try {
    const [墨, 灰, 蓝] = await Promise.all([量变量(page, "--ink"), 量变量(page, "--text-muted"), 量变量(page, "--brand")]);
    const 中 = page.locator(".btodo-strip .kit-metric[data-on]");
    expect(await 中.locator(".kit-metric-k").innerText()).toBe("全部待办");
    expect(await 中.evaluate(e => getComputedStyle(e).backgroundColor)).toBe("rgba(0, 0, 0, 0)");
    expect(await 环(中)).toMatchObject({ 有环: false, 底条: false });
    expect(await 字(中.locator(".kit-metric-k"))).toMatchObject({ 号: "13px", 重: "600", 色: 墨 });
    const 平 = page.locator(".btodo-strip .kit-metric:not([data-on])");
    expect(await 字(平.locator(".kit-metric-k"))).toMatchObject({ 号: "13px", 重: "400", 色: 灰 });
    expect(await 字(平.locator(".kit-metric-v"))).toMatchObject({ 重: "600" });
    const 今 = 平.nth(1);
    await 今.locator(".kit-metric-v").hover(); await page.waitForTimeout(300);
    expect(await 今.evaluate(e => { const s = getComputedStyle(e); return { 底: s.backgroundColor, 影: s.boxShadow, 移: s.transform }; })).toEqual({ 底: "rgba(0, 0, 0, 0)", 影: "none", 移: "none" });
    expect(await 今.locator(".kit-metric-v").evaluate(e => getComputedStyle(e).color)).toBe(蓝);
    expect((await 环(今)).有环).toBe(false);
    expect(errors).toEqual([]);
  } finally { await close(); }
});

it("390：数字条 2×2，选中「今天到期」（右上项）也不画框", async () => {
  const { page, errors, close } = await 开(390, { 卡: "today" });
  try {
    const 格 = page.locator(".btodo-strip .kit-metric");
    const 框们 = await Promise.all([0, 1, 2, 3].map(i => 框(格.nth(i))));
    expect([框们[1].y, 框们[2].x, 框们[3].y], "两行两列").toEqual([框们[0].y, 框们[0].x, 框们[2].y]);
    const 中 = 格.nth(1);
    expect(await 中.locator(".kit-metric-v").getAttribute("aria-pressed")).toBe("true");
    expect(await 环(中)).toMatchObject({ 有环: false, 底条: false });
    expect(await 不横滚(page)).toBe(true);
    expect(errors).toEqual([]);
  } finally { await close(); }
});

it("看板：三列之间只留白不画线；列头 13 · 600、计数 13 灰（没有小胶囊）；390 一列", async () => {
  for (const w of [1280, 390]) {
    const { page, errors, close } = await 开(w);
    try {
      const 列 = page.locator(".btodo-board > .btodo-col");
      const 列框 = await Promise.all([0, 1, 2].map(i => 框(列.nth(i))));
      expect(new Set(await 列.evaluateAll(es => es.map(e => { const s = getComputedStyle(e); return `${s.borderTopWidth} ${s.borderLeftWidth}`; })))).toEqual(new Set(["0px 0px"]));
      if (w === 1280) {
        expect(new Set(列框.map(b => b.y)).size, "列顶对齐").toBe(1);
        expect(列框[1].x - (列框[0].x + 列框[0].w), "列间留白").toBeGreaterThanOrEqual(16);
      } else {
        expect(new Set(列框.map(b => b.x)).size, "一列").toBe(1);
      }
      expect(await 字(page.locator(".btodo-col-h > b"))).toMatchObject({ 号: "13px", 重: "600" });
      expect(await page.locator(".btodo-col-h > .btodo-col-n").first().evaluate(e => { const s = getComputedStyle(e); return `${s.fontSize} ${s.color} ${s.backgroundColor}`; })).toBe(`13px ${await 量变量(page, "--count-fg")} rgba(0, 0, 0, 0)`);
      expect(await 不横滚(page)).toBe(true);
      expect(errors).toEqual([]);
    } finally { await close(); }
  }
});

// 12-25 用户定首页甲：指标不再是卡、不铺底，是框下面一行小字（标签灰、数 600），手机可点高 44
it("首页指标（1280 / 390）：一行小字——整条和每格都不铺底、不描边、无影；标签 13 灰、数 600 墨色；悬停只变字色；不横滚", async () => {
  for (const w of [1280, 390]) {
    const { page, errors, close } = await 开(w, { 首页: true });
    try {
      const 卡 = page.locator(".home-cards > .home-kpi-card");
      expect(await 卡.count()).toBe(4);
      const 皮 = (e: Element) => { const s = getComputedStyle(e); return `${s.borderTopWidth} ${s.backgroundColor} ${s.boxShadow}`; };
      const 无皮 = "0px rgba(0, 0, 0, 0) none";
      expect(new Set(await 卡.locator(".home-kpi-head").evaluateAll(es => es.map(e => { const s = getComputedStyle(e); return `${s.borderTopWidth} ${s.backgroundColor} ${s.boxShadow}`; }))), `宽 ${w}`).toEqual(new Set([无皮]));
      expect(await 卡.first().evaluate(皮)).toBe(无皮);
      expect(await page.locator(".home-cards").evaluate(皮)).toBe(无皮);
      expect(await 字(卡.locator(".home-card-k"))).toMatchObject({ 号: "13px", 重: "400", 色: await 量变量(page, "--text-muted") });
      expect(await 字(卡.first().locator(".home-card-v"))).toMatchObject({ 重: "600", 色: await 量变量(page, "--ink") });
      // 是 0 的照摆、字淡
      expect(await 字(卡.nth(3).locator(".home-card-v"))).toMatchObject({ 重: "400", 色: await 量变量(page, "--text-muted") });
      if (w === 390) for (const h of await 卡.locator(".home-kpi-head").evaluateAll(es => es.map(e => e.getBoundingClientRect().height))) expect(h).toBeGreaterThanOrEqual(44);
      await 卡.first().locator(".home-kpi-head").hover(); await page.waitForTimeout(300);
      expect(await 卡.first().locator(".home-kpi-head").evaluate(皮)).toBe(无皮);
      expect(await 卡.first().locator(".home-kpi-head").evaluate(e => getComputedStyle(e).color)).toBe(await 量变量(page, "--ink"));
      expect(await 不横滚(page)).toBe(true);
      expect(errors).toEqual([]);
    } finally { await close(); }
  }
});

it("暗黑：数字条是深色玻璃模块、无影，选中不画框、不铺底，项间竖线跟暗黑的 --line-soft", async () => {
  const { page, errors, close } = await 开(1280, { 暗: true });
  try {
    const 线 = await 量变量(page, "--line-soft", "border-top-color");
    expect(await page.locator(".btodo-strip").evaluate(e => `${getComputedStyle(e).borderTopWidth} ${getComputedStyle(e).boxShadow} ${getComputedStyle(e).backgroundImage}`)).toBe(`1px none ${await 量变量(page, "--glass", "background-image")}`);
    const 中 = page.locator(".btodo-strip .kit-metric[data-on]");
    expect(await 中.evaluate(e => getComputedStyle(e).backgroundColor)).toBe("rgba(0, 0, 0, 0)");
    expect((await 环(中)).有环).toBe(false);
    expect(await page.locator(".btodo-strip .kit-metric").nth(1).evaluate(e => getComputedStyle(e, "::before").backgroundColor)).toBe(线);
    expect(errors).toEqual([]);
  } finally { await close(); }
});
