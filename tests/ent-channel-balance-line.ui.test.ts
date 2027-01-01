/**
 * T-1135 渠道详情抽屉里的余额提醒线：低于才标、改线保存、看别人 / 没权限只看、390 宽不横滚。
 * 从渠道页点开详情（外壳写法同 ent-channel-main-stopped）。
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import { readFileSync } from "node:fs";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "balance-line", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/(^|\/)demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
  stub(/customer-detail-actions$|^(\.\/|\.\.\/)actions$|^@\/packs\/channels\/ui\/actions$/, `const f=async()=>({ok:true,id:'x'});
    export const saveChannel=f,toggleChannel=f,deleteChannel=f,saveMainChannel=f,toggleMainChannel=f,deleteMainChannel=f,addChannelInvest=f,deleteChannelInvest=f,listChannelFunnel=async()=>[];
    export const listChannelInvests=async()=>({ok:true,能录:window.__o.能录,rows:window.__o.投入});
    export const setChannelBalanceLine=async(...a)=>{window.__调.push(a);return window.__o.失败?{ok:false,error:'没有权限改这个渠道'}:{ok:true}};`);
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';import {我Provider} from '@/lib/me-client';
    import {切换视图Provider} from '@/components/ViewAsContext';
    import ChannelsView from '@/packs/channels/ui/ChannelsView';
    const users=[{id:'me',name:'小王',email:'s1',role:'ADMIN',active:true}];
    const 统={关联线索:0,有效线索:0,关联商机:0,关联订单:0,关联项目:0,累计成交:[],当前投入:[],产出比:null,产出比说明:'还没录投入',累计运营天数:3,线索转商机:{分子:0,分母:0,比例:null},商机转订单:{分子:0,分母:0,比例:null}};
    window.__调=[];
    window.__画=(o)=>{
      window.__o=o;
      const row={id:'c1',name:'渠道甲',phone:null,remark:null,active:true,attr:'公域引流',platform:'渠道甲',mainId:'m1',strategies:[],endDate:null,createdAt:'2001-01-01T00:00:00.000Z',updatedAt:'2001-01-01T00:00:00.000Z',createdByName:'QA',channelOwnerId:'me',channelOwnerName:'小王',统计:统,客户数:0,投入数:0,项目数:0,提醒线:o.线,提醒线币种:o.线===null?null:'CNY',余额:o.余额};
      createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={DEFAULT_BUSINESS}><我Provider value={{id:'me',name:'小王'}}><切换视图Provider value={o.看别人}>
        <ChannelsView 看板底数={o.判开?{本月:{},本季:{},全部:{},市场判定开:true}:undefined} rows={[row]} users={users} 属性选项={['公域引流']} 能管={o.能录} 能录={o.能录} 主渠道们={[{id:'m1',name:'渠道甲',allowSub:false,selfDev:false,category:null,active:true,sort:0,ownerId:null,ownerName:null,attr:null}]} 两层/>
      </切换视图Provider></我Provider></BusinessProvider></App></ConfigProvider>);
    };
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 笔 = (kind: string, amount: number, currency = "CNY") => ({ id: kind + currency + amount, amount, currency, kind, date: "2001-01-01T00:00:00.000Z", remark: null, createdByName: "QA" });
/** 充 5000、花 3200，余额 1800 */
const 一组 = [笔("充值", 5000), 笔("消耗", 3200)];
type 参 = { 线?: number | null; 投入?: ReturnType<typeof 笔>[]; 能录?: boolean; 看别人?: boolean; 失败?: boolean; 宽?: number };

async function 打开详情({ 线 = 5000, 投入 = 一组, 能录 = true, 看别人 = false, 失败 = false, 宽 = 1366 }: 参 = {}) {
  const page = await browser.newPage({ viewport: { width: 宽, height: 900 }, hasTouch: 宽 < 768, isMobile: 宽 < 768 }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://balline.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><div id='root' style='padding:0 16px'></div>" }));
  await page.goto("http://balline.test/channels"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
  await page.evaluate((o) => (window as unknown as { __画: (o: unknown) => void }).__画(o), { 线, 投入, 能录, 看别人, 失败 });
  await page.locator(宽 < 768 ? ".chan-list .dl-card .chan-name" : ".chan-list .ant-table-tbody tr.ant-table-row .chan-name").first().click();
  const 抽屉 = page.locator(".ant-drawer");
  // 投入记录读回来（骨架换掉）之后才有这一段
  await 抽屉.getByText("投入记录").first().waitFor();
  await expect.poll(() => 抽屉.locator(".ant-skeleton").count()).toBe(0);
  return { page, errors, 块: 抽屉.locator(".chan-bal") };
}
const 调了 = (page: Page) => page.evaluate(() => (window as unknown as { __调: unknown[][] }).__调);
const 金额框 = (page: Page) => page.getByLabel("提醒线金额");
const 保存键 = (page: Page) => page.locator(".chan-bal-line button.save-btn");

it("余额低于提醒线：余额那个数有标记、颜色不同、看得见", async () => {
  const { page, errors, 块 } = await 打开详情({ 线: 5000 });
  try {
    const 低 = 块.locator(".chan-bal-low");
    await 低.waitFor();
    expect(await 低.count()).toBe(1);
    expect(await 低.innerText()).toContain("1,800");
    const 色 = (i: number) => 块.locator(".chan-bal-num").nth(i).evaluate((e) => getComputedStyle(e).color);
    expect(await 色(2)).not.toBe(await 色(0));
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it.each([
  ["余额等于提醒线", 1800],
  ["余额高于提醒线", 1000],
  ["没设提醒线", null],
])("%s：没有标记", async (_名, 线) => {
  const { page, errors, 块 } = await 打开详情({ 线 });
  try {
    await 金额框(page).waitFor();
    expect(await 块.innerText()).toContain("1,800");
    expect(await 块.locator(".chan-bal-low").count()).toBe(0);
    expect((await 金额框(page).inputValue()).replace(/,/g, "").replace(/\.00$/, "")).toBe(线 === null ? "" : String(线));
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("填新的提醒线点保存：带对的渠道、数、币种调一次，标记跟着新线变", async () => {
  const { page, errors, 块 } = await 打开详情({ 线: 1000 });
  try {
    await 金额框(page).fill("2500.5");
    expect(await 调了(page)).toEqual([]);
    await 保存键(page).click();
    await 块.locator(".chan-bal-low").waitFor();
    expect(await 调了(page)).toEqual([["c1", 2500.5, "CNY"]]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("保存失败：写出原因、填的数还在、标记仍按原来的线", async () => {
  const { page, errors, 块 } = await 打开详情({ 线: 1000, 失败: true });
  try {
    await 金额框(page).fill("3000");
    await 保存键(page).click();
    await page.getByText("没有权限改这个渠道").first().waitFor();
    expect(await 调了(page)).toEqual([["c1", 3000, "CNY"]]);
    expect((await 金额框(page).inputValue()).replace(/,/g, "").replace(/\.00$/, "")).toBe("3000");
    expect(await 块.locator(".chan-bal-low").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it.each([
  ["看别人时", { 看别人: true }],
  ["没权限的人", { 能录: false }],
])("%s：只写提醒线是多少，没有改的入口", async (_名, o) => {
  const { page, errors, 块 } = await 打开详情({ 线: 5000, ...o });
  try {
    await 块.waitFor();
    expect(await 块.innerText()).toMatch(/低于\s*[¥￥]?\s*5,000[\s\S]*提醒/);
    expect(await 块.locator("input, button, .ant-select").count()).toBe(0);
    expect(await 块.locator(".chan-bal-low").count()).toBe(1);
    expect(await 调了(page)).toEqual([]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("没权限的人：没设线写「不提醒」；没设线又没充过值，整块不摆", async () => {
  const 有充值 = await 打开详情({ 线: null, 能录: false });
  try {
    await 有充值.块.waitFor();
    expect(await 有充值.块.innerText()).toContain("不提醒");
    expect(await 有充值.块.locator("input, button").count()).toBe(0);
  } finally { await 有充值.page.close(); }
  const 没充值 = await 打开详情({ 线: null, 能录: false, 投入: [笔("消耗", 100)] });
  try {
    expect(await 没充值.块.count()).toBe(0);
    expect(await 没充值.page.getByLabel("提醒线金额").count()).toBe(0);
  } finally { await 没充值.page.close(); }
});

it.each([
  ["能改的人", true],
  ["只看的人", false],
])("宽 390、两个币种的大数，%s：不横滚，整块在屏内", async (_名, 能录) => {
  const 大 = [笔("充值", 987654321098.76), 笔("消耗", 1.23), 笔("充值", 123456789012.34, "USD")];
  const { page, errors, 块 } = await 打开详情({ 线: 999999999999, 投入: 大, 能录, 宽: 390 });
  try {
    await 块.waitFor();
    // 等抽屉滑进来停稳再量
    await expect.poll(() => page.locator(".ant-drawer-content-wrapper").evaluate((e) => Math.round(e.getBoundingClientRect().right)), { timeout: 10_000 }).toBeLessThanOrEqual(390);
    const 量 = await 块.evaluate((el) => {
      const 身 = el.closest(".ant-drawer-body")!;
      const 出 = [el, ...el.querySelectorAll("*")].filter((x) => { const r = x.getBoundingClientRect(); return r.width > 1 && (r.left < -0.5 || r.right > 390.5); }).map((x) => x.className);
      return { 页: document.documentElement.scrollWidth - innerWidth, 身: 身.scrollWidth - 身.clientWidth, 块: el.scrollWidth - el.clientWidth, 出 };
    });
    expect(量.页).toBeLessThanOrEqual(0);
    expect(量.身).toBeLessThanOrEqual(0);
    expect(量.块).toBeLessThanOrEqual(0);
    expect(量.出).toEqual([]);
    expect(await 保存键(page).count()).toBe(能录 ? 1 : 0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

async function 打开列表(宽: number, 低: boolean) {
  const page = await browser.newPage({ viewport: { width: 宽, height: 900 }, hasTouch: 宽 < 768, isMobile: 宽 < 768 }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://balline.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><div id='root' style='padding:0 16px'></div>" }));
  await page.goto("http://balline.test/channels");
  await page.addStyleTag({ content: 读全局样式() + readFileSync("src/packs/channels/ui/chan-default-cols.css", "utf8") });
  await page.addScriptTag({ content: bundle });
  await page.evaluate((o) => (window as unknown as { __画: (o: unknown) => void }).__画(o), { 线: 5000, 投入: 一组, 能录: false, 看别人: false, 判开: true, 余额: [{ 币种: "CNY", 合计: 低 ? 1800 : 9000, 低 }] });
  await page.locator(宽 < 768 ? ".chan-list .dl-card .chan-name" : ".chan-list tr.ant-table-row .chan-name").first().waitFor();
  const 数 = () => page.locator(".chan-list").evaluate((el) => {
    const 看得见 = (x: Element) => x.getClientRects().length > 0;
    const 标 = [...el.querySelectorAll(".ant-tag")].filter((x) => x.textContent === "余额低" && 看得见(x));
    return { 名旁: 标.filter((x) => x.classList.contains("chan-low-mini")).length, 列里: 标.filter((x) => !x.classList.contains("chan-low-mini")).length };
  });
  return { page, errors, 数 };
}

it.each([
  [1280, true, { 名旁: 1, 列里: 0 }],
  [1680, true, { 名旁: 0, 列里: 1 }],
  [1280, false, { 名旁: 0, 列里: 0 }],
  [1680, false, { 名旁: 0, 列里: 0 }],
])("列表宽 %i，余额低=%s：「余额低」小标只在余额列收起时出现在渠道名旁", async (宽, 低, 应) => {
  const { page, errors, 数 } = await 打开列表(宽, 低);
  try {
    await expect.poll(数).toEqual(应);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("列表宽 390，余额低：不横滚", async () => {
  const { page, errors, 数 } = await 打开列表(390, true);
  try {
    expect((await 数()).名旁).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
