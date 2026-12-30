/**
 * 设计语言 C-A1（11-22）渠道看板 + 抽屉 · 排版门槛：50 个渠道、长渠道名、金额过亿，1024 / 1280 / 1366 / 390 不横向溢出、点得中。
 *
 *   页头：标题后写渠道个数；「按子渠道 / 按主渠道」和时段钮在页头（UI-1226），新建渠道在最右（D31）
 *   数字条（UI-1226，公用 MetricStrip）：六个数一条、数字 --fs-num 26；说明换行不截（D33）；成交额 / 投入缩写「¥ 1.28 亿」、悬停看全值（D39）；ⓘ 和「?」点击区 ≥28（D05）；
 *        「投入待录入」并进投入格，「去补录 ›」只给能录的（P-渠道-16）；390 两列三行（不横滑）
 *   左漏斗右胶囊三选一（分布 / 线索 TOP5 / 低效预警）；两道转化夹在漏斗层间写「→ x%」（P-渠道-19/20/21），流失率进悬停，不用浅蓝底（P-渠道-18）
 *   低效渠道：行首橙圆点，不整块黄底（P-渠道-22）；进公海：创建人下拉写「全部创建人」，数字列右对齐
 *   390：进公海默认收成一行标题，「展开」点得中；漏斗、三选一照开，胶囊 44 高
 *   抽屉：三块卡头（编辑在基本信息卡头），标签无冒号、不折行，空值「—」，投入空态句、无插图
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "ca1-layout", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/^@\/app\/\(app\)\/demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
  stub(/^\.\/actions$|^@\/packs\/channels\/ui\/actions$/, `const f=async()=>({ok:true,id:'x'});
    export const saveChannel=f,toggleChannel=f,deleteChannel=f,saveMainChannel=f,toggleMainChannel=f,deleteMainChannel=f,addChannelInvest=f,deleteChannelInvest=f;
    export const listChannelInvests=async()=>({ok:true,能录:window.__能录!==false,rows:[]});`);
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';import {我Provider} from '@/lib/me-client';
    import ChannelsView from '@/packs/channels/ui/ChannelsView';
    const 长='某某超长跨境电商直播间合作渠道华东区旗舰店'.repeat(2);
    const users=[{id:'me',name:'小王',email:'s1',role:'SALES',active:true},{id:'u2',name:'小李',email:'s2',role:'SALES',active:true}]; // 两个人：负责人列才会摆（单人库不问归属，列藏起来）
    const 统=(n)=>({关联线索:n,有效线索:n,已判定:n,关联商机:1,关联订单:0,关联项目:n,累计成交:[],当前投入:[],产出比:null,产出比说明:'还没录投入',累计运营天数:3,线索转商机:{分子:1,分母:n,比例:1/n},商机转订单:{分子:0,分母:0,比例:null}});
    const 行=(i)=>({id:'c'+i,name:'渠道'+i+长,phone:null,remark:null,active:true,attr:i%3?'公域引流':'私域转化'+长,platform:'渠道'+i+长,mainId:'m1',strategies:[],endDate:null,createdAt:'2000-10-01T00:00:00.000Z',updatedAt:'2000-10-01T00:00:00.000Z',createdByName:'QA',channelOwnerId:i%2?'me':'u2',channelOwnerName:i%2?'小王':'小李',统计:统(40+i),客户数:0,投入数:i<3?1:0,项目数:0});
    const rows=Array.from({length:50},(_,i)=>行(i));
    const 格=(i)=>({线索:i<4?900-i*10:40+i,已判定:i<4?800:30,有效:i<4?20:20,商机:i<4?0:3,订单:i<4?0:1,成交:[{币种:'CNY',合计:i===5?12800000000:3000000+i}],投入:i<3?[{币种:'CNY',合计:5326000}]:[],起线索:i<4?900:40+i,起有效:20,起转商机:i<4?0:3,起有效转商机:i<4?0:3});
    const 份=()=>Object.fromEntries(rows.map((r,i)=>[r.id,格(i)]));
    const 底数={本月:份(),本季:份(),全部:份()};
    const 公格=(n)=>({线索:100,进:n,方式:{超时回收:1,被退回:n-1,回收站:0,判无效:0,验证判无效:0,离职交接:0},退回因:{['客户说预算要再批一下'+长]:n-1},无效因:{},验证无效因:{}});
    const 公底=Object.fromEntries(rows.slice(0,6).map((r,i)=>[r.id,{me:公格(12-i)}]));
    const 公海={视角:'市场管理',创建人们:[{id:'me',name:'小王'}],底:{本月:公底,本季:公底,全部:公底}};
    const 壳=(x)=>createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}><我Provider value={{id:'me',name:'小王'}}>{x}</我Provider></BusinessProvider></App></ConfigProvider>);
    window.__画=(o)=>壳(<ChannelsView rows={rows} users={users} 属性选项={['公域引流']} 能管={o.能管!==false} 能录={o.能录!==false} 看板底数={底数} 公海={o.公海===false?null:公海} 两层 主渠道们={[{id:'m1',name:'主渠道'+长,active:true,allowSub:true,attr:null,ownerId:null,owner:null}]}/>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, loader: { ".css": "empty" }, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

/** 内容区按真实页面算：≥768 左边留 232 侧栏 + 24 页边距；390 没侧栏、16 边距 */
async function 打开(width: number, o: Record<string, unknown> = {}, 触屏 = false): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width, height: width === 1366 ? 1100 : 900 }, hasTouch: 触屏, isMobile: 触屏 }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  const 窄 = width < 768;
  const 壳 = 窄 ? "padding:0 16px" : "margin-left:232px;padding:0 24px";
  await page.route("http://ca1.test/**", (r) => r.fulfill({ contentType: "text/html", body: `<meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><div id='root' style='${壳}'></div>` }));
  await page.goto("http://ca1.test/channels");
  await page.addStyleTag({ content: 读全局样式() });
  // 页面自己 import 的渠道页样式（page.tsx）
  for (const f of ["chan-kpi-cards", "chan-drawer", "chan-cell-cards", "chan-default-cols"]) await page.addStyleTag({ path: path.resolve(`src/packs/channels/ui/${f}.css`) });
  await page.evaluate((x) => { (window as unknown as { __能录: boolean }).__能录 = x; }, o.能录 !== false);
  await page.addScriptTag({ content: bundle });
  await page.evaluate((x) => (window as unknown as { __画: (o: unknown) => void }).__画(x), o);
  await page.locator(".chan-dash").waitFor();
  return { page, errors };
}
const 不溢出 = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
async function 点得中(page: Page, loc: import("playwright").Locator) {
  await loc.scrollIntoViewIfNeeded();
  const b = (await loc.boundingBox())!;
  expect(b.x).toBeGreaterThanOrEqual(0);
  expect(b.x + b.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  return loc.evaluate((e, [x, y]) => { const h = document.elementFromPoint(x, y); return !!h && (h === e || e.contains(h)); }, [b.x + b.width / 2, b.y + b.height / 2] as const);
}

/**
 * 像手指那样点按：按下停 150ms 再抬起（真机一次点按大约这么久）。Playwright 的 tap() 是一瞬间的，
 * 触屏上 pointerenter（按下就来）延时 100ms 打开那一步赶不上，原来 trigger 带 click 的「开了又被 click 切回关」测不出来
 */
async function 指点(page: Page, loc: import("playwright").Locator) {
  await loc.scrollIntoViewIfNeeded();
  const b = (await loc.boundingBox())!;
  const s = await page.context().newCDPSession(page);
  const 点 = [{ x: b.x + b.width / 2, y: b.y + b.height / 2 }];
  await s.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: 点 });
  await page.waitForTimeout(150);
  await s.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await s.detach();
}

/** 数字条里的一格（data-testid 见 ChannelDash） */
const 格 = (page: Page, k: "lead" | "valid" | "opp" | "order" | "deal" | "cost") => page.getByTestId(`chan-k-${k}`);
const 切到 = (page: Page, 名: string) => page.locator(".chan-dash-tabs").getByText(名, { exact: true }).click();

/** 从元素中心偏 (dx, dy) 的点都落在它（或它里面）上：量 ::after 撑出来的点击区 */
async function 偏点中(loc: import("playwright").Locator, 偏: [number, number][]) {
  await loc.scrollIntoViewIfNeeded();
  const b = (await loc.boundingBox())!;
  return loc.evaluate((e, 点) => 点.every(([x, y]) => { const h = document.elementFromPoint(x, y); return !!h && (h === e || e.contains(h)); }),
    偏.map(([dx, dy]) => [b.x + b.width / 2 + dx, b.y + b.height / 2 + dy] as [number, number]));
}

it.each([1024, 1280, 1366, 390])("%ipx：50 个长名渠道、成交过亿不横向溢出；页头计数、口径在页头、数字条 26 号不截", async (w) => {
  const { page, errors } = await 打开(w);
  try {
    expect(await 不溢出(page)).toBe(true);
    expect(await page.locator(".page-head .page-count").innerText()).toBe("50");
    // 口径切换在页头标题旁（UI-1226 第 1 条），看板头不再摆
    expect(await page.locator(".chan-dash-bar [aria-label='统计口径']").count()).toBe(0);
    expect(await page.locator(".page-head [aria-label='统计口径']").count()).toBe(1);
    // 依据（用户 12-25 一轮审看）：看板头的「总览」和时段钮去掉，只留右侧说明
    expect(await page.locator(".chan-dash-bar h2, .chan-dash-bar .ant-segmented").count()).toBe(0);
    expect(await page.locator(".chan-dash-bar").innerText()).toContain("按全部 50 个渠道算");
    // 新建渠道在页头动作最右
    const 动作 = await page.locator(".page-head-a .ant-btn").allInnerTexts();
    expect(动作[动作.length - 1]).toMatch(/新建渠道/);
    // 数字条：一条六个数，数字 26、说明行不截（没有省略号、内容不超出格子）
    expect(await page.locator(".chan-dash-nums .kit-metric").count()).toBe(6);
    const kv = await page.locator(".chan-dash-nums .kit-metric-v").evaluateAll((es) => es.map((e) => getComputedStyle(e).fontSize));
    expect(new Set(kv)).toEqual(new Set(["26px"]));
    const 截 = await page.locator(".chan-dash-nums .kit-metric").evaluateAll((ks) => ks.flatMap((k) => [...k.querySelectorAll(".kit-metric-v, .kit-metric-n, .chan-dash-ks")].filter((e) => getComputedStyle(e).textOverflow === "ellipsis" || (e.clientWidth > 0 && e.scrollWidth > e.clientWidth + 1)).map((e) => `${e.className}:${(e as HTMLElement).innerText}:${e.scrollWidth}/${e.clientWidth}`)));
    expect(截).toEqual([]);
    // 成交额缩写（过亿），悬停出全值（antd Tooltip，不只靠 title）
    const 成交 = 格(page, "deal").locator(".chan-dash-kv");
    expect(await 成交.innerText()).toMatch(/^¥ [\d.]+ 亿$/);
    await 成交.hover();
    expect(await page.getByRole("tooltip").filter({ hasText: /^¥ [\d,]+$/ }).first().innerText()).toMatch(/^¥ 12,9\d{2},\d{3},\d{3}$/);
    // 投入待录入并进投入格；能录才有「去补录 ›」；没有虚线条
    const 投入 = 格(page, "cost");
    expect(await 投入.innerText()).toMatch(/47 个渠道没录/);
    const 补 = 投入.getByRole("button", { name: /去补录/ });
    expect(await 点得中(page, 补)).toBe(true);
    // 「去补录 ›」点击区 28 高：中心上下 13.5px 还点得到它（字只有 19 高）
    expect(await 偏点中(补, [[0, -13.5], [0, 13.5]])).toBe(true);
    expect(await page.locator(".chan-dash-empty").count()).toBe(0);
    // ⓘ 点击区 ≥28：中心往外 13.5px（上下左右）还点得到它
    expect(await 偏点中(格(page, "opp").locator(".sc-info"), [[13.5, 0], [-13.5, 0], [0, 13.5], [0, -13.5]])).toBe(true);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("键盘 Tab 到看板 ⓘ / 「?」（商机 / 订单 / 预警规则 / 进公海）和漏斗「→ x%」，提示照样出（trigger 带 focus，同金额格；原来只认悬停）", async () => {
  const { page, errors } = await 打开(1366);
  try {
    const 要: [string, RegExp][] = [
      ['[data-testid="chan-k-opp"] .sc-info', /按头一回到商机/], ['[data-testid="chan-k-order"] .sc-info', /按头一回进订单/],
      ['.chan-dash-q[aria-label="预警规则"]', /线索（不算系统补建的）不少于/], ['.chan-dash-q[aria-label="进公海怎么算"]', /这段时间进公海/],
      [".chan-dash-rate:has(.chan-dash-fun-side)", /流失/],
    ];
    for (const [选, 字] of 要) {
      if (选.includes("预警规则")) await 切到(page, "低效预警");
      const q = page.locator(选).first();
      await q.scrollIntoViewIfNeeded();
      // 紧挨着它前面放一颗钮、先聚焦它，再按一下 Tab：焦点是键盘走过去的，不是鼠标
      await q.evaluate((e) => { const b = document.createElement("button"); b.id = "tab-前"; e.before(b); b.focus(); });
      await page.keyboard.press("Tab");
      expect(await q.evaluate((e) => document.activeElement === e)).toBe(true);
      await page.getByRole("tooltip").filter({ hasText: 字 }).first().waitFor({ state: "visible" });
      await page.evaluate(() => document.getElementById("tab-前")?.remove());
    }
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("漏斗层间写转化率「→ x%」不写流失率、不用浅蓝底；漏斗与三选一并排同高；低效渠道橙圆点不铺底；进公海写「全部创建人」、数字右对齐", async () => {
  const { page, errors } = await 打开(1366);
  try {
    const 漏斗 = await page.locator(".chan-dash-fun-side").allInnerTexts();
    expect(漏斗).toHaveLength(2);
    for (const t of 漏斗) expect(t).toMatch(/^→ /);
    expect(漏斗.join("")).not.toMatch(/−/);
    // 有效率一行 + 两道转化，都夹在漏斗里
    const 层 = page.locator(".chan-dash-fun > .chan-dash-tier");
    expect(await 层.count()).toBe(3);
    expect(await 层.evaluateAll((es) => es.map((e) => getComputedStyle(e).backgroundColor))).toEqual(Array(3).fill("rgba(0, 0, 0, 0)"));
    const 两块 = await page.locator(".chan-dash-duo > .chan-dash-cell").evaluateAll((es) => es.map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.height), getComputedStyle(e).backgroundColor, getComputedStyle(e).borderTopWidth]; }));
    expect(两块).toHaveLength(2);
    expect(两块[1]).toEqual(两块[0]);
    expect(两块[0].slice(2)).toEqual(["rgba(0, 0, 0, 0)", "1px"]);
    await 切到(page, "低效预警");
    const 预警 = page.locator('.chan-dash-pane[data-pane="预警"]');
    expect((await 预警.locator(".chan-dash-h").innerText()).replace(/\s+/g, "")).toMatch(/低效渠道预警（3）/);
    expect(await 预警.locator(".chan-dot.is-warn").count()).toBe(3);
    expect(await 预警.locator("li").first().evaluate((e) => getComputedStyle(e).backgroundColor)).toMatch(/rgba\(0, 0, 0, 0\)|transparent/);
    await 预警.locator("li button").first().click();
    await page.locator(".ant-drawer").waitFor();
    await page.keyboard.press("Escape");
    const 公海 = page.locator(".chan-dash-pool");
    expect(await 公海.locator(".ant-select-content, .ant-select-selection-item").first().innerText()).toBe("全部创建人");
    expect((await 公海.locator(".chan-dash-h").innerText()).replace(/\s+/g, "")).toMatch(/进公海.*（57）/);
    const 右 = await 公海.locator("li b").evaluateAll((bs) => bs.map((b) => Math.round(b.getBoundingClientRect().right)));
    expect(new Set(右).size).toBe(1);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("390：数字条 2 列 3 行、不横滑（U272）；进公海默认收成一行标题，「展开」点击区 44 点得中；漏斗、三选一照开", async () => {
  const { page, errors } = await 打开(390);
  try {
    const 量 = await page.locator(".chan-dash-nums .kit-metrics-l").evaluate((e) => {
      const 卡 = [...e.children].map((k) => k.getBoundingClientRect());
      const 头 = document.querySelector(".chan-list .ant-table-thead") ?? document.querySelector(".chan-list")!;
      const 表头 = Math.round(头.getBoundingClientRect().top + scrollY);
      return { 列: new Set(卡.map((r) => Math.round(r.left))).size, 行: new Set(卡.map((r) => Math.round(r.top))).size, 可滑: e.scrollWidth - e.clientWidth, 高: Math.round(e.getBoundingClientRect().height), 页横滚: document.documentElement.scrollWidth - innerWidth, 焦: e.getAttribute("tabindex"), 表头 };
    });
    console.log("T-1146 渠道 390", JSON.stringify(量));
    expect(量.列).toBe(2);
    expect(量.行).toBe(3);
    expect(量.可滑).toBeLessThanOrEqual(1);
    expect(量.页横滚).toBeLessThanOrEqual(0);
    expect(量.焦).toBe(null);
    expect(await page.locator(".chan-dash-fun").isVisible()).toBe(true);
    const 胶囊 = await page.locator(".chan-dash-tabs .ant-segmented-item-label").evaluateAll((es) => es.map((e) => Math.round(e.getBoundingClientRect().height)));
    expect(胶囊).toHaveLength(3);
    for (const h of 胶囊) expect(h).toBeGreaterThanOrEqual(44);
    const 卡 = page.locator(".chan-dash-pool");
    expect(await 卡.getAttribute("class")).toContain("is-fold");
    expect(await page.locator(".chan-dash-pool-list").isVisible()).toBe(false);
    const 钮 = 卡.locator(".chan-fold");
    expect(await 点得中(page, 钮)).toBe(true);
    // 点击区 44：中心上下左右 21.5px 还点得到（::after 撑，钮本身不撑高标题行）
    expect(await 偏点中(钮, [[0, -21.5], [0, 21.5], [-21.5, 0], [21.5, 0]])).toBe(true);
    await 钮.click();
    expect(await page.locator(".chan-dash-pool-list").isVisible()).toBe(true);
    await 切到(page, "线索 TOP5");
    expect(await page.getByTestId("chan-dash-top").isVisible()).toBe(true);
    expect(await 不溢出(page)).toBe(true);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
  // 宽屏不收：没有「展开」钮
  const 宽 = await 打开(1366);
  try {
    expect(await 宽.page.locator(".chan-fold").evaluateAll((bs) => bs.map((b) => getComputedStyle(b).display))).toEqual(["none"]);
    expect(await 宽.page.locator(".chan-dash-pool-list").isVisible()).toBe(true);
  } finally { await 宽.page.close(); }
});

it("不能录投入（市场管理以外）：投入格写没录几个，没有「去补录 ›」", async () => {
  const { page } = await 打开(1366, { 能录: false, 能管: false, 公海: false });
  try {
    const 投入 = 格(page, "cost");
    expect(await 投入.innerText()).toMatch(/个渠道没录/);
    expect(await 投入.getByRole("button", { name: /去补录/ }).count()).toBe(0);
    expect(await page.getByRole("button", { name: /新建渠道/ }).count()).toBe(0);
  } finally { await page.close(); }
});

/** 抽屉字段一行一个、名左值右（T-1238）：按标签找到同一格里的值 */
async function 字段值(抽: import("playwright").Locator, 名: string) {
  return 抽.locator(".ant-descriptions-item-container").filter({ has: 抽.page().locator(".ant-descriptions-item-label", { hasText: 名 }) }).locator(".ant-descriptions-item-content");
}

it.each([1366, 390])("抽屉 %ipx：基本信息卡头有「编辑」、标签无冒号不折行、空值「—」、投入空态句无插图、录一笔投入是 ghost", async (w) => {
  const { page, errors } = await 打开(w);
  try {
    const 行 = w < 768 ? ".chan-list .dl-card" : ".ant-table-tbody tr.ant-table-row"; // 手机宽一行一张卡（UI-1226）
    await page.locator(行).first().waitFor();
    await page.locator(`${行} button.chan-name`).first().click();
    const 抽 = page.locator(".ant-drawer").filter({ has: page.locator("section[aria-label='基本信息']") });
    await 抽.waitFor();
    await 抽.getByText("还没有投入记录").waitFor();
    expect(await 抽.locator(".ant-empty").count()).toBe(0);
    expect(await 抽.locator(".ant-drawer-extra").count()).toBe(0);
    const 基本 = 抽.locator("section[aria-label='基本信息']");
    // 抽屉滑进来要一会儿：等它停在屏内
    await expect.poll(async () => { const b = await 基本.boundingBox(); return b ? Math.round(b.x + b.width) : 99999; }).toBeLessThanOrEqual(w);
    expect(await 点得中(page, 基本.locator(".kit-sec-h").getByRole("button", { name: /编辑/ }))).toBe(true);
    const 标签 = 抽.locator(".chan-desc .ant-descriptions-item-label");
    expect((await 标签.allInnerTexts()).some((t) => /[：:]$/.test(t.trim()))).toBe(false);
    const 折 = await 标签.evaluateAll((ls) => ls.some((l) => l.getBoundingClientRect().height > 30));
    expect(折).toBe(false);
    expect(await 抽.locator("section[aria-label='统计'] .kit-sec-h h2").innerText()).toBe("统计 · 全部时间");
    // 投入产出比没录 → 「—」，原因进悬停
    const 比 = await 字段值(抽, "投入产出比");
    expect((await 比.innerText()).trim()).toBe("—");
    // 「当前投入 —」是淡字 --text-muted（对比度够 4.5，UI-1226 己丁），不是墨色
    const 投 = await 字段值(抽, "当前投入");
    expect((await 投.innerText()).trim()).toBe("—");
    const [投色, 空色] = await 投.evaluate((c) => {
      const t = document.createElement("i"); t.style.color = "var(--text-muted)"; c.appendChild(t);
      const r = [getComputedStyle(c.querySelector(".muted") ?? c).color, getComputedStyle(t).color]; t.remove(); return r;
    });
    expect(投色).toBe(空色);
    const 录 = 抽.getByRole("button", { name: /录一笔投入/ });
    expect(await 录.getAttribute("class")).not.toContain("ant-btn-primary");
    expect(await 点得中(page, 录)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("页头计数跟当前视图走：按子渠道写渠道个数，切「按主渠道」写主渠道个数；TOP5 条宽按 5% 一档给类", async () => {
  const { page, errors } = await 打开(1366);
  try {
    expect(await page.locator(".page-count").innerText()).toBe("50");
    expect(await page.getByTestId("chan-dash-top").locator(".chan-dash-top-bar i").nth(1).getAttribute("class")).toBe("chan-w100");
    // 按子渠道时不写「看板按子渠道算」；切到按主渠道，看板一起按主渠道算
    expect(await page.locator(".chan-dash-basis").count()).toBe(0);
    await page.locator(".page-head [aria-label='统计口径']").getByText("按主渠道").click();
    await expect.poll(() => page.locator(".page-count").innerText()).toBe("1");
    expect(await page.locator(".page-count").getAttribute("aria-label")).toBe("共 1 个主渠道");
    // 2-一-1：看板跟着按主渠道算，不再有「看板按子渠道算」的灰字
    expect(await page.locator(".chan-dash-basis").count()).toBe(0);
    await expect.poll(() => page.locator(".chan-dash-hint").innerText()).toMatch(/按全部 1 个主渠道算/);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("390 触屏：点按数字条缩写金额出全值；抽屉里「投入产出比 —」点按出原因", async () => {
  const { page, errors } = await 打开(390, {}, true);
  try {
    const 成交 = 格(page, "deal").locator(".chan-dash-kv");
    await 成交.scrollIntoViewIfNeeded();
    await 指点(page, 成交);
    const 全值 = page.getByRole("tooltip").filter({ hasText: /^¥ 12,9\d{2},\d{3},\d{3}$/ }).first();
    await 全值.waitFor();
    // 点按出来要留住：原来 trigger 带 click，mouseenter 开、click 又关，不到 250ms 就没了
    await page.waitForTimeout(500);
    expect(await 全值.isVisible()).toBe(true);
    const 投入 = 格(page, "cost").locator(".chan-dash-kv");
    expect(await 投入.innerText()).toBe("¥ 1,598 万");
    await 指点(page, 投入);
    await page.getByRole("tooltip").filter({ hasText: "¥ 15,978,000" }).first().waitFor();
    // 抽屉：没录投入的渠道，投入产出比「—」点按出原因
    // 手机宽一行一张卡（UI-1226）：从卡片上的渠道名点进抽屉
    await page.locator(".chan-list .dl-card").first().waitFor();
    await page.locator(".chan-list .dl-card button.chan-name").nth(5).tap();
    const 抽 = page.locator(".ant-drawer").filter({ has: page.locator("section[aria-label='基本信息']") });
    await 抽.waitFor();
    const 横 = (await 字段值(抽, "投入产出比")).locator(".chan-empty-tip");
    await expect.poll(async () => { const b = await 横.boundingBox(); return b ? Math.round(b.x) : 99999; }).toBeLessThan(390);
    await 指点(page, 横);
    const 因 = page.getByRole("tooltip").filter({ hasText: "还没录投入" }).first();
    await 因.waitFor();
    await page.waitForTimeout(500);
    expect(await 因.isVisible()).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

/*
  UI-04（1213A）渠道页视觉余项（度量类：mini 绿不算数，以 PR CI 为准）
  1-二-2 数字条六个标签都只占一行；ⓘ 与文字不贴（公用件的 --s1 = 4）；成交额副标题不留单字行
  2-一-2d 1440 / 1280：底表「负责人」整列入屏（不被推到钉住的操作列底下）、没有内部横滚
*/
/** 依据（用户 12-25 一轮审看）：负责人写在名下、独立列默认收起；量这一列先从「列」里勾出来 */
const 开负责人列 = async (page: Page) => {
  await page.getByRole("button", { name: "选择要显示的列" }).click();
  const 层 = page.locator(".ant-dropdown:not(.ant-dropdown-hidden), .ant-popover:not(.ant-popover-hidden)");
  await expect.poll(() => page.locator("[class*='-enter-active'], [class*='-appear-active']").count()).toBe(0); // 面板还在展开就点会点空（T-1303）
  await 层.getByText("负责人", { exact: true }).click();
  await expect.poll(() => 层.getByRole("checkbox", { name: "负责人", exact: true }).isChecked()).toBe(true);
  await page.keyboard.press("Escape");
  await page.locator(".chan-list .ant-table-thead th", { hasText: "负责人" }).waitFor();
  await page.waitForTimeout(400);
};

it.each([1440, 1280])("%ipx：数字条标签一行、ⓘ 与文字隔开；底表负责人入屏、不内部横滚", async (w) => {
  const { page, errors } = await 打开(w);
  try {
    await page.locator(".ant-table-tbody tr.ant-table-row").first().waitFor();
    await page.evaluate(() => document.fonts.ready);
    const 标签 = await page.locator(".chan-dash-nums .kit-metric-k").evaluateAll((els) => els.map((e) => {
      const t = e.firstChild!;
      const q = e.querySelector(".sc-info") as HTMLElement | null;
      const r = document.createRange(); r.selectNodeContents(t);
      const 行高 = parseFloat(getComputedStyle(e).lineHeight) || r.getBoundingClientRect().height;
      return { 字: t.textContent!, 高: Math.round(e.getBoundingClientRect().height), 行高: Math.round(行高), 距: q ? Math.round(q.getBoundingClientRect().left - r.getBoundingClientRect().right) : 99 };
    }));
    expect(标签.length).toBe(6);
    for (const x of 标签) { expect(x.高, x.字).toBeLessThanOrEqual(x.行高 + 8); expect(x.距, x.字).toBeGreaterThanOrEqual(4); }
    // 成交额：成交过亿、币种只有一个 → 副标题那行不存在（不留孤儿字）
    expect(await 格(page, "deal").locator(".chan-dash-ks").count()).toBe(0);
    // 底表：负责人列整格落在表框里、在钉住的操作列左边；表格没有内部横滚
    await 开负责人列(page);
    const 表 = await page.evaluate(() => {
      const 内 = document.querySelector(".chan-list .ant-table-content") as HTMLElement;
      const 头 = [...document.querySelectorAll(".chan-list .ant-table-thead th")] as HTMLElement[];
      const 人 = 头.find((th) => th.innerText.trim() === "负责人")!.getBoundingClientRect();
      const 作 = 头.find((th) => th.classList.contains("ant-table-cell-fix-end"))!.getBoundingClientRect();
      const 框 = 内.getBoundingClientRect();
      return { 横滚: 内.scrollWidth - 内.clientWidth, 人左: Math.round(人.left - 框.left), 人右: Math.round(人.right), 作左: Math.round(作.left), 框右: Math.round(框.right) };
    });
    expect(表.横滚).toBeLessThanOrEqual(1);
    expect(表.人左).toBeGreaterThanOrEqual(0);
    expect(表.人右).toBeLessThanOrEqual(表.作左 + 1);
    expect(表.作左).toBeLessThanOrEqual(表.框右);
    expect(await 不溢出(page)).toBe(true);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
