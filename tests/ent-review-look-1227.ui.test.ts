/**
 * 复盘页三处样子（用户 12-25）：
 *  1. 页签行没有整行灰底线和下划线；四个页签是和右边「我的 / 团队」同一种胶囊（仍是 Tabs 语义）
 *  2. 「回收提醒」和「项目下一步逾期」之间空 --rv-gap
 *  3. 四张数字卡选中不画蓝框、不填色，只卡名加粗换主文字色；键盘焦点照旧
 */
import { 读全局样式 } from "./css-read";
import { beforeAll, afterAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import fs from "node:fs";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";

let browser: Browser; let bundle: string;
const plugin: Plugin = { name: "ent-review-look-1227", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/link$/, "import React from 'react';export default function L({href,prefetch,...p}){return <a href={href} {...p}/>}");
  stub(/^next\/navigation$/, "const 记=(u)=>{(window.__去||(window.__去=[])).push(u)};export const useRouter=()=>({push:记,refresh(){},replace:记});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);");
  stub(/(^|\/)demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
  stub(/customer-detail-actions$|follow-pick-actions$|customers\/\[id\]\/actions$|actions\/task-actions$/, 补全动作桩("src/actions/customer-detail-actions.ts", "export const toggleTask=async()=>({ok:true}),completePlan=async()=>({ok:true});export const 沟通可选项目=async()=>({ok:true,项目们:null,能建项目:true});"));
  stub(/board-fill-action$|\/project-actions$|project-member-actions$|project-rule-actions$|project-verify-actions$|project-create-actions$|project-profile-actions$|project-edit-actions$|project-followup-actions$|projects\/actions$/, 补全动作桩("src/actions/project-actions.ts", "export const 记项目沟通Action=async()=>({ok:true});"));
  stub(/follow-method-actions$/, 补全动作桩("src/actions/follow-method-actions.ts", "export const 沟通方式选项=async()=>null;export const 发起主体选项=async()=>null;export const 我常用的沟通方式=async()=>window.__习惯??null;", "async()=>null"));
  stub(/plans\/PlansProjectGroup$/, "export default function G({项目}){return <ul>{项目.map((x)=><li key={x.key}>{x.项目名}</li>)}</ul>}");
  b.onLoad({ filter: /.*/, namespace: "stub" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import DataShell from '@/packs/board/ui/overview/DataShell';
    import BoardTodos from '@/packs/board/ui/overview/BoardTodos';
    import BoardProjectNext from '@/packs/board/ui/overview/BoardProjectNext';
    import {BusinessProvider} from '@/lib/business-client';
    import {DEFAULT_BUSINESS} from '@/lib/business-config';
    const 长=location.search.includes('short')?'样例客户':'某某超长名字的智能制造装备与工业自动化系统集成有限公司华东区域销售中心';
    const 组们=['逾期','逾期','今天','本周','以后'];
    const 行=(n)=>Array.from({length:n},(_,i)=>({
      key:(i%2?'plan:':'task:')+i, kind:i%2?'plan':'task', id:String(i), 时间:i===n-1?null:'2000-10-'+String(20+(i%9)).padStart(2,'0')+'T09:00:00.000Z', 明确钟点:true,
      内容:'第'+i+'条：'+长+'的方案回访和报价确认', customerId:'c'+i, customerName:长+i, projectName:i%3?'华东二期产线改造项目'+长:null,
      ownerId:'u1', ownerName:'很长很长的负责人名字', 组:组们[i%5], 去:'/projects/p'+i,
      ...(i===1?{接手自:长+'的原负责人'}:i===2?{接手自:'乙'}:{}),
    }));
    const 列行=(前,n)=>行(n).map((x,i)=>({...x,key:前+':'+i,时间:前==='later'&&i===n-1?null:x.时间,projectLevel:i%2?'S':null}));
    window.__画=(o)=>{
      const 长2='样例公司';
      const n=o.行数??8;
      const 计数=o.计数??{overdue:3,today:2,week:1,all:45};
      const 数=o.看板?undefined:{计数, 总数:o.总数??n, 页:o.页??1, 行:行(n).map((x,i)=>o.公海&&i<2?{...x,客户在公海:true,ownerId:'me'}:x)};
      const 看板=o.看板?{计数, 列:{
        overdue:{总数:o.看板.overdue??10,行:列行('overdue',Math.min(8,o.看板.overdue??10))},
        today:{总数:o.看板.today??0,行:列行('today',Math.min(8,o.看板.today??0))},
        later:{总数:o.看板.later??3,行:列行('later',Math.min(8,o.看板.later??3))},
      }}:undefined;
      createRoot(document.getElementById('root')).render(<App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}>
        <DataShell view="现在" 项目 页签="todo" 选人={{选项:[{value:'u1',label:长},{value:'me',label:'我自己'}],当前:o.当前??'',我:o.我}}>
          <BoardTodos 数={数} 看板={看板} 布局={o.布局} 回收={o.回收} 卡={o.卡??'all'}  只看自己={false} 看全员={true} 我id={o.公海?'me':undefined} 我是系统管理员={!!o.管理员}/>
          <BoardProjectNext 行={Array.from({length:o.逾期项目??0},(_,i)=>({key:'p'+i,id:'p'+i,项目名:'样例项目'+i}))} 总数={o.逾期项目??0} 范围词="团队" 只有我={false}/>
        </DataShell>
      </BusinessProvider></App>);
    };
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" });
  bundle = r.outputFiles[0].text; browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 打开(o: Record<string, unknown> = {}, width = 1280, 地址 = "/overview", 减弱 = false): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion: 减弱 ? "reduce" : "no-preference" }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://ent.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto(`http://ent.test${地址}`);
  await page.addStyleTag({ content: 读全局样式() });
  await page.addStyleTag({ content: fs.readFileSync(path.resolve("src/packs/board/ui/overview/review-cards.css"), "utf8") });
  await page.addScriptTag({ content: bundle });
  await page.evaluate((x) => (window as unknown as { __画: (o: unknown) => void }).__画(x), o);
  await page.locator(".btodo-strip").waitFor();
  return { page, errors };
}

const 样 = (page: Page, sel: string) => page.locator(sel).first().evaluate((e) => { const c = getComputedStyle(e); return { 高: Math.round(e.getBoundingClientRect().height), 圆角: c.borderTopLeftRadius, 底: c.backgroundColor, 影: c.boxShadow, 色: c.color, 重: c.fontWeight }; });
const 回收开 = { 开: true, 总数: 5, 条: [{ 阶段: "线索", 节点: "初步接触", 天数: 30, 数: 5 }] };

it("页签行：没有灰底线和下划线，页签和右边「我的 / 团队」同一种胶囊，仍是 Tabs", async () => {
  for (const w of [1366, 1024, 390]) {
    const { page, errors } = await 打开({ 看板: {}, 我: "me" }, w);
    const nav = ".data-shell-tabs > .ant-tabs-nav";
    expect(await page.locator(nav).evaluate((e) => getComputedStyle(e, "::before").borderBottomWidth)).toBe("0px");
    expect(await page.locator(".data-shell-tabs .ant-tabs-ink-bar").evaluateAll((es) => es.filter((e) => (e as HTMLElement).offsetWidth > 0).length)).toBe(0);
    const 条 = await 样(page, `${nav} .ant-tabs-nav-list`);
    const 中 = await 样(page, `${nav} .ant-tabs-tab-active`);
    const 中字 = await 样(page, `${nav} .ant-tabs-tab-active .ant-tabs-tab-btn`);
    const 平字 = await 样(page, `${nav} .ant-tabs-tab:not(.ant-tabs-tab-active) .ant-tabs-tab-btn`);
    expect(条.高, `${w}`).toBe(w < 768 ? 44 : 32);
    if (w < 768) expect((await 样(page, ".data-shell-who-btn")).高).toBe(44);
    if (w >= 1024) {
      const 段 = await 样(page, ".data-shell-scope");
      const 段中 = await 样(page, ".data-shell-scope .ant-segmented-item-selected");
      const 段中字 = await 样(page, ".data-shell-scope .ant-segmented-item-selected .ant-segmented-item-label");
      expect([条.高, 条.圆角, 条.底]).toEqual([段.高, 段.圆角, 段.底]);
      expect([中.高, 中.圆角, 中.底, 中.影]).toEqual([段中.高, 段中.圆角, 段中.底, 段中.影]);
      expect([中字.色, 中字.重]).toEqual([段中字.色, 段中字.重]);
      const a = (await page.locator(`${nav} .ant-tabs-nav-list`).boundingBox())!, b = (await page.locator(".data-shell-scope").boundingBox())!;
      expect(Math.abs(a.y - b.y), `${w} 一行对齐`).toBeLessThanOrEqual(1);
    }
    expect(中字.色).not.toBe(平字.色);
    // 四个页签都在，不折进「⋯」，不横滚
    for (const n of ["任务", "卡点", "沟通", "数据"]) expect(await page.getByRole("tab", { name: n }).isVisible(), `${w} ${n}`).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(await page.getByRole("tab", { name: "任务" }).getAttribute("aria-selected")).toBe("true");
    await page.getByRole("tab", { name: "任务" }).focus();
    await page.keyboard.press("ArrowRight"); await page.keyboard.press("Enter");
    await page.waitForFunction(() => (window as unknown as { __去?: string[] }).__去?.some((u) => u.includes("tab=block")));
    expect(errors).toEqual([]);
    await page.close();
  }
});

it.each([
  ["回收没开（一条）", { 开: false, 条: [], 总数: 0 }],
  ["回收开着（整块）", 回收开],
  ["没有回收提醒", undefined],
])("项目下一步逾期和上面空一个块间距：%s", async (_n, 回收) => {
  const { page } = await 打开({ 看板: {}, 回收, 逾期项目: 2 });
  const 块 = await page.locator(".btodo-wrap > section").evaluateAll((es) => es.map((e) => e.getBoundingClientRect().bottom));
  const 下 = (await page.locator('[data-testid="board-project-next"]').boundingBox())!;
  const 前 = (await page.locator(".btodo-wrap > section").nth(0).boundingBox())!;
  expect(Math.round(下.y - 块[块.length - 1])).toBe(10); // 模块间距 --wmod-gap
  if (块.length > 1) expect(Math.round((await page.locator(".btodo-wrap > section").nth(1).boundingBox())!.y - (前.y + 前.height))).toBe(10);
  await page.close();
});

it("没有逾期项目：待办下面不多出空白", async () => {
  const { page } = await 打开({ 看板: {}, 回收: 回收开 });
  expect(await page.locator('[data-testid="board-project-next"]').count()).toBe(0);
  expect(await page.locator(".data-shell-body").evaluate((e) => [...e.children].map((c) => c.className))).toEqual(["btodo-wrap"]);
  expect(await page.locator(".btodo-wrap").evaluate((e) => { const 末 = e.querySelector(":scope > section:last-of-type")!; return Math.round(e.getBoundingClientRect().bottom - 末.getBoundingClientRect().bottom); })).toBe(0);
  await page.close();
});

it.each([1366, 1024, 390])("数字卡选中不画框不填色，只卡名加粗换主文字色（%ipx）", async (w) => {
  for (const [i, 卡] of ["overdue", "today", "week", "all"].entries()) {
    const { page } = await 打开(卡 === "all" ? { 看板: {}, 卡 } : { 卡 }, w);
    const 卡们 = page.locator(".btodo-strip .kit-metric");
    const 别 = (i + 1) % 4;
    const 读 = (k: number) => 卡们.nth(k).evaluate((e) => { const c = getComputedStyle(e); const n = getComputedStyle(e.querySelector(".kit-metric-k")!); return { 影: c.boxShadow, 底: c.backgroundColor, 框: c.outlineStyle, 名色: n.color, 名重: n.fontWeight }; });
    const 中 = await 读(i), 平 = await 读(别);
    expect(await 卡们.nth(i).locator(".kit-metric-v").getAttribute("aria-pressed")).toBe("true");
    expect(中.影).toBe("none");
    expect(中.底).toBe(平.底);
    expect([中.名重, 平.名重]).toEqual(["600", "400"]);
    expect(中.名色).not.toBe(平.名色);
    // 鼠标点了不出框；键盘走到照旧叠浅灰（全站焦点，24-focus.css）
    await 卡们.nth(i).click();
    expect((await 读(i)).影).toBe("none");
    expect((await 读(i)).框).toBe("none");
    await page.keyboard.press("Tab"); await page.keyboard.press("Shift+Tab");
    expect(await 卡们.nth(i).locator(".kit-metric-v").evaluate((e) => e.matches(":focus-visible") && getComputedStyle(e).backgroundImage.includes("linear-gradient"))).toBe(true);
    await page.close();
  }
});
