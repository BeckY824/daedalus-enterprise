/**
 * 渠道页：主渠道停用 / 同名主子渠道删除的界面（11-17 客户报的两条，服务端见 ent-channel-main-stopped.test.ts）
 *
 *   按子渠道：子渠道自己开着、主渠道停了 → 渠道属性那格写「已停用」、整行压淡（和「主渠道」弹窗里那一行对得上），
 *     「⋯」里的启用灰掉、写去「主渠道」里启用；状态筛「已启用」不出它、筛「已停用」出它；详情写「停用（主渠道已停用）」
 *   删同名的单一入口子渠道：确认那句写明只删子渠道、同名主渠道留着
 *   「主渠道」弹窗：下面一个渠道都没挂的主渠道才有「删除」，就地确认后调 deleteMainChannel；挂着渠道的没有
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "main-stopped-boundaries", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/^@\/app\/\(app\)\/demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
  // 详情抽屉照真的画（要看渠道状态那一格），投入记录那几个调用给空
  stub(/^\.\/actions$|^@\/packs\/channels\/ui\/actions$/, `const 记=(名)=>async(...x)=>{(window.__存=window.__存||[]).push([名,...x]);return{ok:true,id:'x'}};
    export const setChannelBalanceLine=记('setChannelBalanceLine'),saveChannel=记('saveChannel'),toggleChannel=记('toggleChannel'),deleteChannel=记('deleteChannel'),saveMainChannel=记('saveMainChannel'),toggleMainChannel=记('toggleMainChannel'),deleteMainChannel=记('deleteMainChannel');
    export const listChannelInvests=async()=>({ok:true,rows:[],能录:false}),addChannelInvest=记('addChannelInvest'),deleteChannelInvest=记('deleteChannelInvest');`);
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';import {我Provider} from '@/lib/me-client';
    import ChannelsView from '@/packs/channels/ui/ChannelsView';
    const root=createRoot(document.getElementById('root'));
    const users=[{id:'me',name:'小王',email:'s1',role:'ADMIN',active:true}];
    const 统={关联线索:0,有效线索:0,关联商机:0,关联订单:0,关联项目:0,累计成交:[],当前投入:[],产出比:null,产出比说明:'还没录投入',累计运营天数:3,线索转商机:{分子:0,分母:0,比例:null},商机转订单:{分子:0,分母:0,比例:null}};
    const 行=(id,name,platform,mainId,active)=>({id,name,phone:null,remark:null,active,attr:'公域引流',platform,mainId,strategies:[],endDate:null,createdAt:'2026-10-01T00:00:00.000Z',updatedAt:'2026-10-01T00:00:00.000Z',createdByName:'QA',channelOwnerId:'me',channelOwnerName:'小王',统计:统,客户数:0,投入数:0,项目数:0});
    const 主=(id,name,active)=>({id,name,allowSub:false,selfDev:false,category:null,active,sort:0,ownerId:null,ownerName:null,attr:null});
    // 停了的主渠道「门店甲」下挂着一个自己开着的同名单一入口；「抖音」正常；「空主渠道」下一个渠道都没有
    const 主们=[主('m1','门店甲',false),主('m2','抖音',true),主('m3','空主渠道',false)];
    const rows=[行('a','门店甲','门店甲','m1',true),行('b','抖音|官方号','抖音','m2',true)];
    window.__channels=()=>root.render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={DEFAULT_BUSINESS}><我Provider value={{id:'me',name:'小王'}}>
      <ChannelsView rows={rows} users={users} 属性选项={['公域引流']} 能管 主渠道们={主们} 两层/>
    </我Provider></BusinessProvider></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function open(宽 = 1366) {
  const page = await browser.newPage({ viewport: { width: 宽, height: 900 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://stopped.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://stopped.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
  await page.evaluate(() => (window as unknown as { __channels: () => void }).__channels());
  await page.locator(宽 < 768 ? ".chan-list .dl-card" : ".chan-list .ant-table-tbody tr.ant-table-row").first().waitFor();
  return { page, errors };
}
const 列表行 = (page: Page, 名: string) => page.locator(".chan-list .ant-table-tbody tr.ant-table-row", { hasText: 名 }).first();
const 列表名们 = (page: Page) => page.locator(".chan-list .ant-table-tbody tr.ant-table-row .chan-name").allInnerTexts();
/** 状态筛选（两层时收在「更多筛选」里）选一项 */
async function 筛状态(page: Page, 值: string) {
  const 下拉 = page.locator(".ant-select:visible", { has: page.locator("[aria-label='状态']") });
  if (!(await 下拉.count())) await page.getByRole("button", { name: /^更多筛选/ }).click();
  await 下拉.first().click();
  await page.locator(".ant-select-dropdown:visible .ant-select-item-option", { hasText: 值 }).click();
}
const 存了 = (page: Page) => page.evaluate(() => (window as unknown as { __存?: unknown[] }).__存 ?? []);

it("主渠道停了、子渠道自己开着：列表写已停用、压淡；⋯ 里启用灰掉；状态筛选按眼下的；详情写主渠道已停用", async () => {
  const { page, errors } = await open();
  try {
    const 门店 = 列表行(page, "门店甲");
    expect(await 门店.getAttribute("class")).toContain("row-off");
    // 写在名字下面那行：1024～1599 渠道属性列收起时也看得见（T-1654）
    expect(await 门店.locator(".chan-sub").innerText()).toContain("停用（主渠道已停用）");
    expect(await 列表行(page, "抖音|官方号").getAttribute("class")).not.toContain("row-off");
    expect(await 列表行(page, "抖音|官方号").innerText()).not.toContain("已停用");

    await 门店.getByRole("button", { name: "更多操作 门店甲" }).click();
    const 启用项 = page.locator(".ant-dropdown:visible .ant-dropdown-menu-item", { hasText: "启用" });
    await 启用项.waitFor();
    expect(await 启用项.getAttribute("class")).toContain("ant-dropdown-menu-item-disabled");
    expect(await 启用项.innerText()).toContain("主渠道「门店甲」已停用，先到「主渠道」里启用");
    await 启用项.click({ force: true });
    expect(await 存了(page)).toEqual([]);
    await page.keyboard.press("Escape");

    // 状态筛选：已启用不出它，已停用出它
    await 筛状态(page, "已启用");
    await expect.poll(() => 列表名们(page)).toEqual(["抖音|官方号"]);
    await 筛状态(page, "已停用");
    await expect.poll(() => 列表名们(page)).toEqual(["门店甲"]);
    await page.keyboard.press("Escape");

    await 列表行(page, "门店甲").locator(".chan-name").click();
    const 抽屉 = page.locator(".ant-drawer");
    await 抽屉.waitFor();
    expect(await 抽屉.locator(".ant-drawer-title").innerText()).toContain("已停用");
    // 抽屉字段一行一个、名左值右（T-1238）：值和标签在同一项里
    const 状态值 = await 抽屉.locator(".ant-descriptions-item", { hasText: "渠道状态" }).first().locator(".ant-descriptions-item-content").innerText();
    expect(状态值).toContain("停用（主渠道已停用）");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("删同名的单一入口子渠道：确认那句写明只删子渠道、同名主渠道留着；别的渠道照旧问「删除这个渠道？」", async () => {
  const { page, errors } = await open();
  try {
    await 列表行(page, "门店甲").getByRole("button", { name: "更多操作 门店甲" }).click();
    await page.locator(".ant-dropdown:visible .ant-dropdown-menu-item", { hasText: "删除" }).click();
    await expect.poll(() => 列表行(page, "门店甲").locator(".ch-act-ask").innerText()).toContain("只删这个子渠道，同名主渠道留着");
    // 点「取消」收起上一行的确认（Esc 收不掉它），下拉放完收起动画再开下一行：
    // 原来确认开着就去点下一行的「⋯」，CI 慢机上点到正在收的下拉、点不着
    await 列表行(page, "门店甲").locator(".ch-act-ask").getByRole("button", { name: "取消" }).click();
    await expect.poll(() => page.locator(".ch-act-ask").count()).toBe(0);
    await expect.poll(() => page.locator(".ant-dropdown:not(.ant-dropdown-hidden)").count()).toBe(0);
    await 列表行(page, "抖音|官方号").getByRole("button", { name: "更多操作 抖音|官方号" }).click();
    await page.getByRole("menuitem", { name: "删除", exact: true }).click();
    await expect.poll(() => 列表行(page, "抖音|官方号").locator(".ch-act-ask").innerText()).toContain("删除这个渠道？");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("「主渠道」弹窗：只有一个渠道都没挂的主渠道有「删除」，确认后调 deleteMainChannel", async () => {
  const { page, errors } = await open();
  try {
    await page.getByRole("button", { name: "主渠道", exact: true }).click();
    const 弹窗 = page.locator(".ant-modal").filter({ hasText: "主渠道停用后" });
    await 弹窗.waitFor();
    const 主行 = (名: string) => 弹窗.locator(".ant-table-tbody tr.ant-table-row", { hasText: 名 }).first();
    expect(await 主行("门店甲").getByRole("button", { name: "删除" }).count()).toBe(0);
    expect(await 主行("抖音").getByRole("button", { name: "删除" }).count()).toBe(0);
    await 主行("空主渠道").getByRole("button", { name: "删除" }).click();
    await 主行("空主渠道").getByText("删除这个主渠道？").waitFor();
    await 主行("空主渠道").locator(".inlc-yes").click();
    await expect.poll(() => 存了(page)).toEqual([["deleteMainChannel", "m3"]]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("「主渠道」弹窗里点删除：问句和两个键都在操作格里，不被切（T-0780）", async () => {
  const { page } = await open();
  try {
    await page.getByRole("button", { name: /主渠道/ }).first().click();
    const 行 = page.locator(".ant-modal .ant-table-tbody tr.ant-table-row", { hasText: "空主渠道" });
    await 行.getByRole("button", { name: /^删\s*除$/ }).click();
    await expect.poll(() => 行.locator(".inlc-ask").evaluate((e) => getComputedStyle(e).opacity)).toBe("1");
    const 出 = await 行.evaluate((tr) => { const 格 = tr.querySelector("td:last-child")!.getBoundingClientRect(); return [...tr.querySelectorAll(".inlc-q, .inlc-yes, .inlc-no")].map((e) => { const r = e.getBoundingClientRect(); return Math.round(Math.max(r.right - 格.right, 格.left - r.left)); }); });
    expect(出).toHaveLength(3);
    expect(Math.max(...出)).toBeLessThanOrEqual(0);
  } finally { await page.close(); }
});

it("停用 / 删除的就地确认往下弹、最后一行往上弹：本行累计成交不被盖，确认钮点得到", async () => {
  const { page, errors } = await open();
  try {
    const 列序 = await page.locator(".chan-list .ant-table-thead th").evaluateAll((ths) => ths.findIndex((t) => t.textContent?.includes("累计成交")));
    const 总 = await page.locator(".chan-list .ant-table-tbody tr.ant-table-row").count();
    for (const i of [0, 总 - 1]) {
      const 行 = page.locator(".chan-list .ant-table-tbody tr.ant-table-row").nth(i);
      await 行.getByRole("button", { name: /^更多操作/ }).click();
      await page.getByRole("menuitem", { name: /删除/ }).last().click();
      const 泡 = 行.locator(".ch-act-ask");
      await 泡.waitFor();
      const 泡框 = (await 泡.boundingBox())!, 行框 = (await 行.boundingBox())!, 钱 = (await 行.locator("td").nth(列序).boundingBox())!;
      const 中 = 泡框.y + 泡框.height / 2;
      if (i === 总 - 1) expect(中).toBeLessThan(行框.y); else expect(中).toBeGreaterThan(行框.y + 行框.height);
      // 钱那一格的字（竖直居中一行）不被盖
      expect(i === 总 - 1 ? 泡框.y + 泡框.height <= 钱.y + 钱.height / 2 - 8 : 泡框.y >= 钱.y + 钱.height / 2 + 8).toBe(true);
      await 泡.getByRole("button", { name: "取消" }).click();
      await 泡.waitFor({ state: "detached" });
    }
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("手机卡：停用 / 删除的就地确认贴着那两颗钮，整条在屏内、点得到", async () => {
  const { page, errors } = await open(390);
  try {
    for (const i of [0, 1]) {
      const 卡 = page.locator(".chan-list .dl-card").nth(i);
      await 卡.getByRole("button", { name: /^更多操作/ }).click();
      await page.getByRole("menuitem", { name: /删除/ }).last().click();
      const 泡 = 卡.locator(".ch-act-ask");
      await 泡.waitFor();
      const 泡框 = (await 泡.boundingBox())!, 钮框 = (await 卡.locator(".ch-act").boundingBox())!;
      expect(Math.abs(泡框.y - (钮框.y + 钮框.height))).toBeLessThanOrEqual(2);
      expect(泡框.x).toBeGreaterThanOrEqual(0);
      expect(泡框.x + 泡框.width).toBeLessThanOrEqual(390);
      await 泡.getByRole("button", { name: "取消" }).click();
      await 泡.waitFor({ state: "detached" });
    }
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("手机卡贴着屏底：确认条滚到底部导航和 AI 浮标上面，点得到", async () => {
  const { page, errors } = await open(390);
  try {
    // 照手机壳垫上底部导航（真样式），前面垫高，让最后一张卡的「⋯」正好贴在导航上沿
    await page.evaluate(() => {
      document.getElementById("root")!.classList.add("has-bottom-nav");
      document.body.insertAdjacentHTML("beforeend", '<nav class="m-bottom-nav" style="--bnav-h:56px"><a class="m-bottom-tab">首页</a></nav><div style="height:600px"></div>');
    });
    const 卡 = page.locator(".chan-list .dl-card").last();
    // 「⋯」底边停在导航上沿之上 4px
    const 底 = await 卡.locator(".ch-act").evaluate((el) => {
      document.body.style.paddingTop = `${innerHeight}px`;
      (document.scrollingElement as HTMLElement).scrollTop += el.getBoundingClientRect().bottom - (innerHeight - 60);
      return innerHeight - el.getBoundingClientRect().bottom;
    });
    expect(Math.round(底)).toBe(60);
    // 直接触发点击：locator.click() 会自己滚页面，把毛病遮住
    await 卡.getByRole("button", { name: /^更多操作/ }).evaluate((el: HTMLElement) => el.click());
    const 删 = page.getByRole("menuitem", { name: /删除/ }).last();
    await 删.waitFor();
    await 删.evaluate((el: HTMLElement) => el.click());
    const 泡 = 卡.locator(".ch-act-ask");
    await 泡.waitFor();
    const 量 = await 泡.evaluate((el) => {
      const 钮 = [...el.querySelectorAll("button")];
      return { 底: innerHeight - el.getBoundingClientRect().bottom, 点得到: 钮.map((b) => { const r = b.getBoundingClientRect(); return b.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); }) };
    });
    expect(量.点得到).toEqual([true, true]);
    expect(量.底).toBeGreaterThanOrEqual(56 + 52);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("电脑：确认条贴着屏底时让开右下 AI 浮标（留 64）", async () => {
  const { page, errors } = await open(1366);
  try {
    // 照电脑壳加上「有浮标」的类；第一行（往下弹的那种）的「⋯」停在离屏底 60 的地方，确认条不滚就压在浮标那一带
    const 行 = 列表行(page, "门店甲");
    const 底 = await 行.locator(".ch-act").evaluate((el) => {
      document.getElementById("root")!.classList.add("has-ai-fab");
      document.body.style.padding = `${innerHeight}px 0`;
      (document.scrollingElement as HTMLElement).scrollTop += el.getBoundingClientRect().bottom - (innerHeight - 60);
      return innerHeight - el.getBoundingClientRect().bottom;
    });
    expect(Math.round(底)).toBe(60);
    await 行.getByRole("button", { name: /^更多操作/ }).evaluate((el: HTMLElement) => el.click());
    const 删 = page.getByRole("menuitem", { name: /删除/ }).last();
    await 删.waitFor();
    await 删.evaluate((el: HTMLElement) => el.click());
    const 条 = 行.locator(".ch-act-ask");
    await 条.waitFor();
    await expect.poll(() => 条.evaluate((el) => Math.round(innerHeight - el.getBoundingClientRect().bottom))).toBeGreaterThanOrEqual(64);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("字段权限表横拖：钉住的字段名压在下拉的字上面", async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 600 }, hasTouch: true, isMobile: true });
  try {
    const 格 = '<td><div class="ant-select ant-select-outlined org-field-perm-sel" style="display:inline-flex;position:relative"><div class="ant-select-content" style="flex:auto;position:relative">看得到</div></div></td>';
    await page.setContent(`<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><div class="org-field-perm-wrap is-over" style="width:300px"><table class="org-field-perm"><tbody><tr><th>客户电话号码</th>${格.repeat(8)}</tr></tbody></table></div>`);
    await page.addStyleTag({ content: 读全局样式() });
    const 压着 = await page.evaluate(() => {
      const 框 = document.querySelector<HTMLElement>(".org-field-perm-wrap")!, 头 = 框.querySelector("th")!;
      return [30, 60, 90, 120].map((x) => {
        框.scrollLeft = x;
        const r = 头.getBoundingClientRect();
        return [0.3, 0.6, 0.9].every((f) => document.elementFromPoint(r.left + r.width * f, r.top + r.height / 2) === 头);
      });
    });
    expect(压着).toEqual([true, true, true, true]);
  } finally { await page.close(); }
});
