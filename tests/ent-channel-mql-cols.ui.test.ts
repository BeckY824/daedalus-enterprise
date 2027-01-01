/**
 * 渠道页 MQL 合格率 / SQL 有效率两列（T-0098 审后修）：
 *   1) 开关开着，1280 / 1440 的子渠道表、主渠道表：负责人列不被钉住的操作列盖住、页面不横滚
 *   2) 两列的百分比和页面顶部同一个格式（一位小数）：200 判 199 合格 = 99.5%，顶部和列表一致
 *   3) 管理员给渠道设了默认列、本人没调过：不按宽收，勾了的「投入产出比」1280 看得见（类名、宽度扣减不生效）
 * 渠道名、数字全是编造的；没有时钟依赖。
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import { readFileSync } from "node:fs";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, bundle: string;
const 默认列样式 = readFileSync("src/packs/channels/ui/chan-default-cols.css", "utf8") + readFileSync("src/packs/channels/ui/chan-kpi-cards.css", "utf8");
const plugin: Plugin = { name: "mql-cols", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/(^|\/)demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
  stub(/customer-detail-actions$|^\.\/actions$|^@\/packs\/channels\/ui\/actions$/, `const f=async()=>({ok:true,id:'x'});
    export const setChannelBalanceLine=f,saveChannel=f,toggleChannel=f,deleteChannel=f,saveMainChannel=f,toggleMainChannel=f,deleteMainChannel=f,addChannelInvest=f,deleteChannelInvest=f;
    export const listChannelInvests=async()=>({ok:true,能录:true,rows:[]});`);
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';import {themeConfig} from '@/lib/theme';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';import {我Provider} from '@/lib/me-client';
    import {列表默认列Provider} from '@/lib/list-cols-client';
    import ChannelsView from '@/packs/channels/ui/ChannelsView';
    const users=[{id:'me',name:'小王',email:'s1',role:'SALES',active:true},{id:'u2',name:'李四五',email:'s2',role:'SALES',active:true}];
    const 统=(i)=>({关联线索:1234+i,已流失:12,有效线索:199,已判定:200,市场判过:200,市场判合格:199,关联商机:234+i,关联订单:123+i,关联项目:1567+i,累计成交:[{币种:'CNY',合计:12345678+i}],累计成交待核:0,当前投入:[{币种:'CNY',合计:2345678+i}],产出比:5.26,产出比说明:null,累计运营天数:365,线索转商机:{分子:1,分母:40,比例:0.1234},商机转订单:{分子:0,分母:0,比例:null}});
    const 行=(i)=>({id:'c'+i,name:'渠道'+i+'某某跨境直播间合作渠道',phone:null,remark:null,active:true,attr:'公域引流',platform:'平台甲',mainId:'m1',strategies:[],endDate:null,createdAt:'2000-10-01T00:00:00.000Z',updatedAt:'2000-10-01T00:00:00.000Z',createdByName:'QA',channelOwnerId:i%2?'u2':'me',channelOwnerName:i%2?'李四五':'小王',统计:统(i),客户数:0,投入数:0,项目数:0});
    const rows=Array.from({length:4},(_,i)=>行(i));
    const 格=(i)=>({线索:1234+i,已判定:200,有效:199,市场判过:200,市场判合格:199,商机:234,订单:123,成交:[{币种:'CNY',合计:12345678}],投入:[{币种:'CNY',合计:2345678}],起线索:1234,起有效:199,起转商机:234,起有效转商机:234});
    const 份=()=>Object.fromEntries(rows.map((r,i)=>[r.id,格(i)]));
    const 底数={本月:份(),本季:份(),全部:份(),市场判定开:true};
    const 壳=(x,管)=>createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN} theme={themeConfig}><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}><我Provider value={{id:'me',name:'小王'}}><列表默认列Provider value={管||{}}>{x}</列表默认列Provider></我Provider></BusinessProvider></App></ConfigProvider>);
    window.__画=(o)=>壳(<ChannelsView rows={rows} users={users} 属性选项={['公域引流']} 能管 能录 看板底数={底数} 公海={null} 两层 主渠道们={[{id:'m1',name:'平台甲',active:true,allowSub:true,attr:null,ownerId:null,owner:null}]}/>,o.管);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, loader: { ".css": "empty" }, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 打开(width: number, 管?: Record<string, string[]>): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width, height: 2400 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://mc.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><div id='root' style='margin-left:232px;padding:0 24px'></div>" }));
  await page.goto("http://mc.test/channels");
  await page.addStyleTag({ content: 读全局样式() });
  await page.addStyleTag({ content: 默认列样式 });
  await page.addScriptTag({ content: bundle });
  await page.evaluate((o) => (window as unknown as { __画: (x: unknown) => void }).__画(o), { 管 });
  await page.locator(".chan-dash").waitFor();
  await page.locator(".chan-list .ant-table-tbody tr.ant-table-row").first().waitFor();
  await page.waitForTimeout(400); // 补宽在 effect 里量完再画一次
  return { page, errors };
}

/** 依据（用户 12-25 一轮审看）：负责人写在名下、独立列默认收起；量这一列先从「列」里勾出来 */
const 开负责人列 = async (page: Page) => {
  await page.getByRole("button", { name: "选择要显示的列" }).click();
  await page.locator(".ant-dropdown:not(.ant-dropdown-hidden), .ant-popover:not(.ant-popover-hidden)").getByText("负责人", { exact: true }).click();
  await page.keyboard.press("Escape");
  await page.locator(".chan-list .ant-table-thead th", { hasText: "负责人" }).waitFor();
  await page.waitForTimeout(400);
};
/** 负责人列的内容不被钉住的操作列盖住：每行负责人格里的头像 + 名字，右沿不越过操作列表头的左沿 */
const 负责人被盖 = (page: Page) => page.evaluate(() => {
  const 表头们 = [...document.querySelectorAll<HTMLElement>(".chan-list .ant-table-thead th")];
  const 钉 = 表头们.filter((th) => th.classList.contains("ant-table-cell-fix-end"));
  const 负 = 表头们.findIndex((th) => th.textContent?.trim() === "负责人");
  if (负 < 0 || !钉.length) return { 问: ["没找到负责人列或钉住的操作列"] };
  const 钉左 = Math.min(...钉.map((x) => x.getBoundingClientRect().left));
  const 问: string[] = [];
  for (const tr of document.querySelectorAll(".chan-list .ant-table-tbody tr.ant-table-row")) {
    const td = tr.children[负] as HTMLElement;
    // 格里所有文字（头像字 + 名字）的外框；放不下时名字会伸到右边，右沿以它为准
    const 区 = document.createRange(); 区.selectNodeContents(td);
    const r = 区.getBoundingClientRect();
    if (r.right > 钉左 + 0.5) 问.push(`负责人内容右沿 ${r.right.toFixed(1)} > 操作列左沿 ${钉左.toFixed(1)}`);
    const tr0 = td.getBoundingClientRect();
    const 中 = document.elementFromPoint(Math.min(r.right, tr0.right) - 2, tr0.top + tr0.height / 2);
    if (!中 || !td.contains(中)) 问.push(`负责人格右端被别的东西盖住：${中 ? (中 as HTMLElement).className : "无"}`);
  }
  return { 问 };
});
const 页不横滚 = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

for (const w of [1280, 1440]) {
  for (const 视图 of ["子渠道", "主渠道"] as const) {
    it(`开关开着 ${w}：${视图}表负责人列不被钉住的操作列盖住、页面不横滚`, async () => {
      const { page, errors } = await 打开(w);
      try {
        if (视图 === "主渠道") {
          await page.locator("[aria-label='统计口径']").getByText("按主渠道").click();
          await page.locator(".chan-list .ant-table-thead th", { hasText: "子渠道数" }).waitFor();
        }
        expect(await page.locator(".chan-list .ant-table-thead th", { hasText: "MQL 合格率" }).count()).toBe(1);
        await 开负责人列(page);
        expect(await 负责人被盖(page)).toEqual({ 问: [] });
        expect(await 页不横滚(page)).toBe(true);
        expect(errors).toEqual([]);
      } finally { await page.close(); }
    });
  }
}

it("200 判 199 合格：列表两列和页面顶部都是 99.5%（一位小数，同一个格式函数）", async () => {
  const { page, errors } = await 打开(1440);
  try {
    const 表 = await page.locator(".chan-list .ant-table-tbody tr.ant-table-row").first().innerText();
    const 头 = await page.locator(".chan-list .ant-table-thead th").allInnerTexts();
    const 行格 = await page.locator(".chan-list .ant-table-tbody tr.ant-table-row").first().locator("td").allInnerTexts();
    expect(行格[头.findIndex((t) => t.includes("MQL 合格率"))]).toBe("99.5%");
    expect(行格[头.findIndex((t) => t.includes("SQL 有效率"))]).toBe("99.5%");
    expect(表).not.toContain("99.50%");
    expect(await page.locator(".chan-dash").innerText()).toContain("99.5%");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("管理员给渠道设了默认列、本人没调过：1280 不按宽收，勾了的投入产出比看得见；没设管理员列时照旧收起", async () => {
  const 有 = await 打开(1280, { channels: ["关联线索", "产出比"] });
  try {
    expect(await 有.page.locator(".chan-list th.dl-col-产出比").isVisible()).toBe(true);
    expect(await 有.page.locator(".chan-list .dl-dflt").count()).toBe(0);
    await 有.page.getByRole("button", { name: "选择要显示的列" }).click();
    expect(await 有.page.getByRole("checkbox", { name: "投入产出比" }).isChecked()).toBe(true);
    expect(await 页不横滚(有.page)).toBe(true);
  } finally { await 有.page.close(); }
  const 无 = await 打开(1280);
  try {
    expect(await 无.page.locator(".chan-list .dl-dflt").count()).toBe(1);
    expect(await 无.page.locator(".chan-list th.dl-col-attr").isVisible()).toBe(false);
    expect(await 无.page.locator(".chan-list th.dl-col-产出比").isVisible()).toBe(true);
  } finally { await 无.page.close(); }
});

it("1366×900（T-1098）：底表默认露出商机、成交、投入产出比（负责人写在名下），列数不增；首屏看得到表头和前几行", async () => {
  const { page, errors } = await 打开(1366);
  try {
    await page.setViewportSize({ width: 1366, height: 900 });
    await page.waitForTimeout(300);
    const 露 = (await page.locator(".chan-list .ant-table-thead th").evaluateAll((ths) => ths.filter((t) => (t as HTMLElement).offsetWidth > 0).map((t) => (t.textContent ?? "").trim())));
    const 量 = await page.evaluate(() => {
      const r = (s: string) => document.querySelector(s)!.getBoundingClientRect();
      const 行 = document.querySelectorAll(".chan-list .ant-table-tbody tr.ant-table-row");
      return { 看板高: Math.round(r(".chan-dash").height), 看板顶: Math.round(r(".chan-dash").top), 表头底: Math.round(r(".chan-list .ant-table-thead").bottom), 第二行底: Math.round(行[1].getBoundingClientRect().bottom), 第三行底: Math.round(行[2].getBoundingClientRect().bottom) };
    });
    console.log("T-1098 渠道 1366", JSON.stringify({ 露, ...量 }));
    for (const 名 of ["关联商机", "累计成交", "投入产出比"]) expect(露.some((t) => t.includes(名)), `${名} 应默认露出：${露.join("/")}`).toBe(true);
    // 依据（用户 12-25 一轮审看）：负责人写在名下淡字里，独立列默认收起
    expect(露).not.toContain("负责人");
    expect(await page.locator(".chan-list .ant-table-tbody .chan-sub").first().innerText()).toMatch(/小王|李四五/);
    expect(露.length).toBeLessThanOrEqual(10);
    expect(await 页不横滚(page)).toBe(true);
    // 夹具里没有外壳顶栏（约 56）：前两行按 900 - 56 算，第三行在 900 内
    expect(量.第二行底).toBeLessThanOrEqual(844);
    expect(量.第三行底).toBeLessThanOrEqual(900);
    // 「线索 TOP5」是右侧胶囊里的一格，点了才看得到
    expect(await page.getByTestId("chan-dash-top").isVisible()).toBe(false);
    await page.locator(".chan-dash-tabs").getByText("线索 TOP5").click();
    expect(await page.getByTestId("chan-dash-top").isVisible()).toBe(true);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("UI-1226 丑二：数字条「SQL 有效线索」一行放下（市场判定开着）", async () => {
  const { page } = await 打开(1440);
  try {
    const 签 = page.getByTestId("chan-k-valid").locator(".kit-metric-k");
    const 量 = await 签.evaluate((e) => ({ 高: e.getBoundingClientRect().height, 字: e.textContent!.trim(), 行高: parseFloat(getComputedStyle(e).lineHeight) }));
    console.log("[丑二] 数字条", JSON.stringify(量));
    expect(量.高).toBeLessThan(量.行高 * 1.6);
    expect(量.字).not.toContain("（");
  } finally { await page.close(); }
});
