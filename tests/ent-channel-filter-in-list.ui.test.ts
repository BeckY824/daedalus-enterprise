/**
 * T-1179 渠道页筛选条放进下面的渠道列表：页头 → 总览 → 列表白块（列表头 + 筛选条 + 表格）。
 * 总览按全部渠道算，筛选只管列表。夹具同 ent-channel-h2-layout。
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "filter-in-list", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/^@\/app\/\(app\)\/demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
  stub(/^\.\/actions$|^@\/packs\/channels\/ui\/actions$/, `const f=async()=>({ok:true,id:'x'});
    export const setChannelBalanceLine=f,saveChannel=f,toggleChannel=f,deleteChannel=f,saveMainChannel=f,toggleMainChannel=f,deleteMainChannel=f,addChannelInvest=f,deleteChannelInvest=f;
    export const listChannelInvests=async()=>({ok:true,能录:window.__能录!==false,rows:[]});`);
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';import {我Provider} from '@/lib/me-client';
    import ChannelsView from '@/packs/channels/ui/ChannelsView';
    const 长='';
    const users=[{id:'me',name:'小王',email:'s1',role:'SALES',active:true},{id:'u2',name:'李小花',email:'s2',role:'SALES',active:true}];
    const 统=(n)=>({关联线索:n,有效线索:n,已判定:n,关联商机:1,关联订单:0,关联项目:n,累计成交:[],当前投入:[],产出比:null,产出比说明:'还没录投入',累计运营天数:3,线索转商机:{分子:1,分母:n,比例:1/n},商机转订单:{分子:0,分母:0,比例:null}});
    const 行=(i)=>({id:'c'+i,name:'渠道'+i+长,phone:null,remark:null,active:true,attr:i%3?'公域引流':'私域转化'+长,platform:'渠道'+i+长,mainId:'m1',strategies:[],endDate:null,createdAt:'2001-01-01T00:00:00.000Z',updatedAt:'2001-01-01T00:00:00.000Z',createdByName:'QA',channelOwnerId:i%2?'u2':'me',channelOwnerName:i%2?'李小花':'小王',统计:统(40+i),客户数:0,投入数:i<3?1:0,项目数:0});
    const rows=Array.from({length:50},(_,i)=>行(i));
    const 格=(i)=>({线索:i<4?900-i*10:40+i,已判定:i<4?800:30,有效:i<4?20:20,商机:i<4?0:3,订单:i<4?0:1,成交:[{币种:'CNY',合计:i===5?12800000000:3000000+i}],投入:i<3?[{币种:'CNY',合计:5326000}]:[],起线索:i<4?900:40+i,起有效:20,起转商机:i<4?0:3,起有效转商机:i<4?0:3});
    const 份=()=>Object.fromEntries(rows.map((r,i)=>[r.id,格(i)]));
    const 底数={本月:份(),本季:份(),全部:份()};
    const 公格=(n)=>({线索:100,进:n,方式:{超时回收:1,被退回:n-1,回收站:0,判无效:0,验证判无效:0,离职交接:0},退回因:{['客户说预算要再批一下'+长]:n-1},无效因:{},验证无效因:{}});
    const 公底=Object.fromEntries(rows.slice(0,6).map((r,i)=>[r.id,{me:公格(12-i)}]));
    const 公海={视角:'市场管理',创建人们:[{id:'me',name:'小王'}],底:{本月:公底,本季:公底,全部:公底}};
    const 壳=(x)=>createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}><我Provider value={{id:'me',name:'小王'}}>{x}</我Provider></BusinessProvider></App></ConfigProvider>);
    window.__画=(o)=>壳(<ChannelsView rows={rows} users={users} 属性选项={['公域引流']} 能管={o.能管!==false} 能录={o.能录!==false} 看板底数={o.看板===false?null:底数} 公海={o.公海===false?null:公海} 两层 主渠道们={[{id:'m1',name:'主渠道'+长,active:true,allowSub:true,attr:null,ownerId:null,owner:null}]}/>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

/** 内容区按真实页面算：≥768 左边留 232 侧栏 + 24 页边距；390 没侧栏、16 边距 */
async function 打开(width: number, o: Record<string, unknown> = {}, 触屏 = false): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width, height: 900 }, hasTouch: 触屏, isMobile: 触屏 }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  const 窄 = width < 768;
  const 壳 = 窄 ? "padding:0 16px" : "margin-left:232px;padding:0 24px";
  await page.route("http://h2.test/**", (r) => r.fulfill({ contentType: "text/html", body: `<meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><div id='root' style='${壳}'></div>` }));
  await page.goto("http://h2.test/channels");
  await page.addStyleTag({ content: 读全局样式() });
  await page.evaluate((x) => { (window as unknown as { __能录: boolean }).__能录 = x; }, o.能录 !== false);
  await page.addScriptTag({ content: bundle });
  await page.evaluate((x) => (window as unknown as { __画: (o: unknown) => void }).__画(x), o);
  // 手机宽是一行一张卡（表格藏着），电脑宽是表格
  await page.locator(窄 ? ".chan-list .dl-card" : ".chan-list .ant-table").first().waitFor();
  return { page, errors };
}

const 量位 = (page: Page) => page.evaluate(() => {
  const 框 = (e: Element) => e.getBoundingClientRect();
  const 搜 = document.querySelector('.chan-list input[placeholder^="搜名称、属性"]')!.closest(".ant-input-affix-wrapper")!;
  const 块 = 搜.closest(".list-wmod")!;
  const 总览 = document.querySelector(".chan-dash");
  const 头 = document.querySelector('[data-testid="chan-period-note"]');
  const 表 = 块.querySelector(".ant-table-wrapper, .empty-block, .ant-empty");
  const 一行 = Math.round(框(块.querySelector(".list-bar")!).top - (头 ? 框(头).top : 0));
  return {
    一行, 总览底: 总览 ? 框(总览).bottom : null, 搜顶: 框(搜).top, 搜底: 框(搜).bottom, 搜高: 框(搜).height, 搜宽: 框(搜).width, 搜左: 框(搜).left,
    头顶: 头 ? 框(头).top : null, 头在同块: 头 ? 块.contains(头) : null,
    表顶: 块.querySelector(".dl-cards, .ant-table-wrapper") ? 框(块.querySelector(".dl-cards, .ant-table-wrapper")!).top : null, 有表: !!表,
    页横滚: document.documentElement.scrollWidth - innerWidth,
  };
});
const 总览字 = (page: Page) => page.locator(".chan-dash").innerText();
const 头数 = async (page: Page) => (await page.locator('[data-testid="chan-period-note"] .card-count').innerText()).replace(/[^0-9]/g, "");
const 选属性 = async (page: Page) => {
  await page.locator(".chan-list .list-bar .ant-select", { has: page.locator('[aria-label="属性"]') }).click();
  await page.locator(".ant-select-item-option", { hasText: "公域引流" }).click();
};

for (const 宽 of [1366, 1024, 390]) {
  it(`${宽}：筛选条在总览之后、表格之前的列表白块里；筛选只改列表；筛到 0 个能清回来；按主渠道同样`, async () => {
    const { page, errors } = await 打开(宽, {}, 宽 < 768);
    try {
      for (const 口径 of ["子", "主"]) {
        if (口径 === "主") await page.locator(".page-head [aria-label='统计口径']").locator(".ant-segmented-item", { hasText: "按主渠道" }).click(); // 手机上 44 热区浮在字上面，点整格
        const 位 = await 量位(page);
        expect(位.搜顶).toBeGreaterThanOrEqual(位.总览底!);
        expect(位.头在同块).toBe(true);
        expect(位.搜顶).toBeGreaterThanOrEqual(位.头顶! - 1);
        expect(位.搜底).toBeLessThanOrEqual(位.表顶! + 1);
        if (宽 < 768) { expect(await page.locator(".chan-list .dl-card").first().isVisible()).toBe(true); expect(await page.locator(".chan-list .ant-table").isVisible()).toBe(false); }
        expect(位.页横滚).toBeLessThanOrEqual(0);
        if (宽 === 1366) expect(Math.abs(位.一行)).toBeLessThanOrEqual(8); // 1366 列表头和筛选条一行
        if (宽 < 768) { expect(位.搜高).toBeGreaterThanOrEqual(44); expect(位.搜宽).toBeGreaterThan(300);
          // 搜索下面的控件两个一排，没有空格子
          const 框们 = await page.locator(".chan-list .dl-head-row .ant-space-item").evaluateAll((们) => 们.map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0).map((r) => [Math.round(r.left), Math.round(r.top)]));
          expect(框们[1][0]).toBe(框们[0][0]);
          expect(框们[2][1]).toBe(框们[1][1]);
        }
        if (process.env.CHAN_SHOT && 宽 < 768) { await page.locator(".chan-list").scrollIntoViewIfNeeded(); await page.locator(".chan-list").first().screenshot({ path: `${process.env.CHAN_SHOT}/390-列表-${口径}.png` }); }
        expect(await page.locator(".chan-dash-hint").innerText()).toContain(`按全部 ${口径 === "子" ? "50 个渠道" : "1 个主渠道"}算`);
      }
      await page.locator(".page-head [aria-label='统计口径']").locator(".ant-segmented-item", { hasText: "按子渠道" }).click();
      const 前 = await 总览字(page);
      expect(await 头数(page)).toBe("50");
      await 选属性(page);
      await expect.poll(() => 头数(page)).toBe("33");
      expect(await 总览字(page)).toBe(前);
      const 搜 = page.locator('.chan-list input[placeholder^="搜名称、属性"]');
      await 搜.fill("没有这个渠道");
      await expect.poll(() => 头数(page)).toBe("0");
      expect(await 总览字(page)).toBe(前);
      const 空 = await 量位(page);
      expect(空.头在同块).toBe(true);
      expect(await page.locator(".chan-list .ant-table").count()).toBe(0);
      await page.locator(".chan-list .list-reset").click();
      await expect.poll(() => 头数(page)).toBe("50");
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
}

it("没有总览的人：筛选条仍在列表上方的白块里，不出列表头", async () => {
  const { page, errors } = await 打开(1366, { 看板: false });
  try {
    const 位 = await 量位(page);
    expect(位.总览底).toBeNull();
    expect(位.头顶).toBeNull();
    expect(位.搜底).toBeLessThanOrEqual(位.表顶! + 1);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
