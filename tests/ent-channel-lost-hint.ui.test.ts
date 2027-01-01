/**
 * E-578 渠道页呈现（只改说法，口径不动）的界面：
 * - 筛选标签叫「渠道负责人」（外露、选了值的「渠道负责人 · 某某」标签）；
 * - 选了时段，「关联商机」列头提示写「按进商机的时间算……」，没选时段保持原文案；
 * - 「关联线索」格旁写「不含已流失 N 条」、顶部总线索小字写「= 关联线索 A + 已流失 L + 已转商机/订单 C」（三个数都写，0 也写）；按主渠道视图同样；
 * - 390 / 768 / 1024 / 1199 / 1280 / 1440 宽页面不横滚。
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, bundle: string;
const 长名 = "某某超长跨境电商直播间合作渠道（华东区）".repeat(4);
const plugin: Plugin = { name: "chan-period-boundaries", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  const 空跑 = "async()=>({ok:true})";
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/^@\/app\/\(app\)\/demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
  // 抽屉换成一块牌子：只看它拿到的是哪一档的数、标题写哪一段
  // 只有 #drawer 那条挂真抽屉
  stub(/^\.\/ChannelDrawer$|^@\/packs\/channels\/ui\/ChannelDrawer$/, "import Real from './src/packs/channels/ui/ChannelDrawer';export default function D(p){return location.hash==='#drawer'?<Real {...p}/>:<div data-testid='drawer-stub'>{(p.时段名??'全部')+'|'+String(p.row.统计?.关联线索??'空')}</div>}");
  stub(/^(\.\/|\.\.\/)actions$|^@\/packs\/channels\/ui\/actions$/, `const f=${空跑};export const setChannelBalanceLine=async()=>({ok:true});export const saveChannel=f,toggleChannel=f,deleteChannel=f,saveMainChannel=f,toggleMainChannel=f,deleteMainChannel=f,listChannelFunnel=f,addChannelInvest=f,deleteChannelInvest=f;export const listChannelInvests=async()=>({ok:true,rows:[],能录:false});`);
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';import {我Provider} from '@/lib/me-client';
    import ChannelsView from '@/packs/channels/ui/ChannelsView';
    const 长名=${JSON.stringify(长名)};
    const users=[{id:'me',name:'小王',email:'s1',role:'ADMIN',active:true},{id:'u2',name:'小李',email:'s2',role:'SALES',active:true}];
    const 统=(n,流)=>({关联线索:n,已流失:流,有效线索:n,关联商机:n?1:0,关联订单:0,关联项目:n+流,累计成交:[],当前投入:[],产出比:null,产出比说明:'还没录投入',累计运营天数:30,线索转商机:{分子:n?1:0,分母:n,比例:n?1/n:null},商机转订单:{分子:0,分母:0,比例:null},
      名单:{关联线索:{列表:n,公海:0},有效线索:{列表:n,公海:0},关联商机:{列表:n?1:0,公海:0},关联订单:{列表:0,公海:0},关联项目:{列表:n+流,公海:0}}});
    const 行=(id,name,全,全流,月,月流)=>({id,name,phone:null,remark:null,active:true,attr:'公域引流',platform:name,mainId:'m1',strategies:[],endDate:null,createdAt:'2026-10-01T00:00:00.000Z',updatedAt:'2026-10-01T00:00:00.000Z',createdByName:'QA',channelOwnerId:'u2',channelOwnerName:'小李',
      统计:统(全,全流),期统计:{本月:统(月,月流),本季:统(全,全流)}});
    const rows=[行('a',长名+'|账号一',41,12,7,3),行('b','账号二',0,1,0,0),行('c','短名',5,0,2,0)];
    const 空期={线索:0,已流失:0,关联线索:0,已转:0,已判定:0,有效:0,商机:0,订单:0,成交:[],投入:[],起线索:0,起有效:0,起转商机:0,起有效转商机:0};
    const 底数={本月:Object.fromEntries(rows.map((r)=>[r.id,{...空期,线索:r.期统计.本月.关联项目,已流失:r.期统计.本月.已流失,关联线索:r.期统计.本月.关联线索}])),本季:Object.fromEntries(rows.map((r)=>[r.id,{...空期,线索:r.统计.关联项目,已流失:r.统计.已流失,关联线索:r.统计.关联线索}])),全部:Object.fromEntries(rows.map((r)=>[r.id,{...空期,线索:r.统计.关联项目,已流失:r.统计.已流失,关联线索:r.统计.关联线索}]))};
    const 关=location.hash==='#nolost';
    const 用=关?rows.map((r)=>({...r,统计:{...r.统计,已流失:0},期统计:{本月:{...r.期统计.本月,已流失:0},本季:{...r.期统计.本季,已流失:0}}})):rows;
    const 底=关?Object.fromEntries(Object.entries(底数).map(([k,v])=>[k,Object.fromEntries(Object.entries(v).map(([i,x])=>[i,{...x,已流失:0}]))])):底数;
    createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={DEFAULT_BUSINESS}><我Provider value={{id:'me',name:'小王'}}>
      <ChannelsView rows={用} users={users} 属性选项={['公域引流']} 能管 能录 看板底数={底} 看板段={null} 主渠道们={[{id:'m1',name:长名,allowSub:true,selfDev:false,category:'三方平台',active:true,sort:1}]} 两层/>
    </我Provider></BusinessProvider></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function open(width: number, hash = "") {
  const page = await browser.newPage({ viewport: { width, height: 900 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  // 主栏 = 视口扣掉左栏 220 和页边距；手机宽没有左栏
  const 主栏 = width >= 768 ? width - 220 - 48 : width - 32;
  const 左 = width >= 768 ? 220 : 0;
  await page.route("http://lost.test/**", (r) => r.fulfill({ contentType: "text/html", body: `<meta charset='utf-8'><div id='root' style='width:${主栏}px;padding:0 ${width >= 768 ? 24 : 16}px;margin-left:${左}px'></div>` }));
  await page.goto("http://lost.test/" + hash); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
  // 手机宽出卡片（表格只藏不卸）
  await page.locator(width < 768 ? ".chan-list .dl-card" : ".ant-table-tbody tr").first().waitFor();
  return { page, errors };
}
const 列字 = async (page: Page, 名: string) => {
  const 表头 = await page.locator(".chan-list .ant-table-thead th").allInnerTexts();
  const i = 表头.findIndex((t) => t.replace("?", "").trim() === 名);
  return page.locator(".chan-list .ant-table-tbody tr.ant-table-row").evaluateAll((trs, i) => trs.map((tr) => (tr.children[i] as HTMLElement).innerText.replace(/\s+/g, " ").trim()), i);
};
/** 手机卡片：先把每张卡展开，再按小标签取那一项的字 */
const 卡字 = async (page: Page, 名: string) => {
  for (const 钮 of await page.locator(".chan-list .dl-card-more[aria-expanded='false']").all()) await 钮.click();
  return page.locator(".chan-list .dl-card").evaluateAll((卡, 名) => 卡.map((c) => {
    const 项 = [...c.querySelectorAll<HTMLElement>(".dl-card-extra")].find((e) => e.querySelector(":scope > i")?.textContent?.trim() === 名);
    return 项 ? 项.innerText.replace(名, "").replace(/\s+/g, " ").trim() : "—";
  }), 名);
};
const 档 = (page: Page, 名: string) => page.locator(".page-head [aria-label='统计周期']").getByText(名, { exact: true });
const 不横滚 = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

it("筛选标签叫渠道负责人：外露下拉、选了值的标签都带「渠道负责人」，不再有光秃秃的「负责人」", async () => {
  const { page, errors } = await open(1280);
  try {
    expect(await page.getByRole("combobox", { name: "渠道负责人" }).count()).toBe(1);
    expect(await page.getByRole("combobox", { name: "负责人", exact: true }).count()).toBe(0);
    expect(await page.getByText("渠道负责人", { exact: true }).count()).toBeGreaterThan(0);
    await page.getByRole("combobox", { name: "渠道负责人" }).click();
    await page.locator(".ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option", { hasText: "小李" }).click();
    await expect.poll(() => page.locator(".cf-chip").first().innerText().then((t) => t.replace(/\s+/g, ""))).toContain("渠道负责人·小李");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("选了时段：关联商机列头提示写按进商机的时间算；没选时段（全部）保持原文案", async () => {
  const { page, errors } = await open(1280);
  try {
    const 商机头 = () => page.locator(".chan-list .ant-table-thead th", { hasText: "关联商机" }).locator(".nowrap");
    await 商机头().hover();
    await expect.poll(() => page.getByRole("tooltip").filter({ visible: true }).last().innerText().catch(() => "")).toBe("眼下在商机阶段的项目");
    await page.mouse.move(0, 0);
    await 档(page, "本月").click();
    await 商机头().hover();
    await expect.poll(() => page.getByRole("tooltip").filter({ visible: true }).last().innerText().catch(() => "")).toContain("按进商机的时间算：这段时间里进商机的项目，不看谁建的、哪天建的");
    // 按主渠道那张表同一句
    await page.mouse.move(0, 0);
    await page.locator("[aria-label='统计口径']").getByText("按主渠道").click();
    await expect.poll(() => page.locator(".chan-list .ant-table-thead th").allInnerTexts()).toContain("子渠道数");
    await 商机头().hover();
    await expect.poll(() => page.getByRole("tooltip").filter({ visible: true }).last().innerText().catch(() => "")).toContain("按进商机的时间算");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("关联线索格旁写「不含已流失 N 条」，0 条不写；总线索三项式随时段换；按主渠道合计同样", async () => {
  const { page, errors } = await open(1280);
  try {
    expect(await 列字(page, "关联线索")).toEqual(["41 不含已流失 12 条", "— 不含已流失 1 条", "5"]);
    const 总 = page.getByTestId("chan-k-lead").locator(".chan-dash-eq");
    expect(await 总.innerText()).toBe("= 关联线索 46 + 已流失 13 + 已转商机/订单 0");
    await 档(page, "本月").click();
    await expect.poll(() => 列字(page, "关联线索")).toEqual(["7 不含已流失 3 条", "—", "2"]);
    await expect.poll(() => 总.innerText()).toBe("= 关联线索 9 + 已流失 3 + 已转商机/订单 0");
    await page.locator("[aria-label='统计口径']").getByText("按主渠道").click();
    await expect.poll(() => 列字(page, "关联线索")).toEqual(["9 不含已流失 3 条"]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("抽屉「还没填」不写子渠道（留空就是单一入口）", async () => {
  // 整行、名字两条路都要开得出抽屉
  for (const 点处 of [".chan-name", "tr.ant-table-row > td:last-child"]) {
    const { page, errors } = await open(1280, "#drawer");
    try {
      await page.locator(`.chan-list .ant-table-tbody ${点处}`).first().click();
      const 空项 = page.locator(".chan-drawer-blank");
      expect(await 空项.innerText()).toContain("运营策略");
      expect(await 空项.innerText()).not.toContain("子渠道");
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

it("没有已流失的：格子旁、总线索小字都不写", async () => {
  const { page, errors } = await open(1280, "#nolost");
  try {
    expect(await 列字(page, "关联线索")).toEqual(["41", "—", "5"]);
    expect(await page.getByTestId("chan-k-lead").locator(".chan-dash-eq").innerText()).toContain("已流失 0");
    expect(await page.locator(".chan-lost-note").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

for (const width of [390, 768, 1024, 1199, 1280, 1440]) {
  it(`有已流失的行：页面不横滚、格子里一行带省略、三项式不截断（${width} 宽）`, async () => {
    const { page, errors } = await open(width);
    try {
      expect(await 不横滚(page)).toBe(true);
      await 档(page, "本月").click();
      const 取 = width < 768 ? 卡字 : 列字;
      await expect.poll(() => 取(page, "关联线索")).toEqual(["7 不含已流失 3 条", "—", "2"]);
      expect(await 不横滚(page)).toBe(true);
      // 说明一行不折：和数字同高（单行）
      const 高 = await page.locator(".chan-lost-note").first().evaluate((el) => ({ h: el.getBoundingClientRect().height, lh: parseFloat(getComputedStyle(el).lineHeight) || 24, ws: getComputedStyle(el).whiteSpace }));
      expect(高.ws).toBe("nowrap");
      // 总线索三项式（E-589）：三项都露出来、不截断（KPI 小字可换行），悬停写全文
      const 式 = await page.locator(".chan-dash-eq").first().evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth, t: (el as HTMLElement).innerText, ov: getComputedStyle(el).textOverflow }));
      expect(式.sw).toBeLessThanOrEqual(式.cw + 1);
      expect(式.t).toContain("已转商机/订单");
      expect(式.ov).not.toBe("ellipsis");
      expect(高.h).toBeLessThanOrEqual(高.lh + 2);
      await page.locator("[aria-label='统计口径']").getByText("按主渠道").click();
      if (width < 768) await expect.poll(async () => (await 卡字(page, "子渠道数")).some((t) => t !== "—")).toBe(true);
      else await expect.poll(() => page.locator(".chan-list .ant-table-thead th").allInnerTexts()).toContain("子渠道数");
      expect(await 不横滚(page)).toBe(true);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
}
