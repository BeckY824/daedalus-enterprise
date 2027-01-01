/**
 * 渠道页「长数字」排版（12-08 3704 实操）：真实量级的数字——线索 4–5 位、金额 7–9 位、投入产出比两位小数、已流失 4 位。
 *   1) 1366 和 1349（Windows 经典滚动条的等效视口）表格不出横滚，1440 不回退，1024 可横滚但不压字、不裁字
 *   2) 「渠道」「渠道属性」表头字不被挤；「关联线索」格下的小字「不含已流失 N 条」不被左边裁
 *   3) KPI「累计成交」格在 390 / 1024 不压到右边的「投入」格（main 原有的）
 * 渠道名、数字全是编造的。
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import { readFileSync } from "node:fs";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "ca2-layout", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/(^|\/)demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
  stub(/customer-detail-actions$|^\.\/actions$|^@\/packs\/channels\/ui\/actions$/, `const f=async()=>({ok:true,id:'x'});
    export const setChannelBalanceLine=f,saveChannel=f,toggleChannel=f,deleteChannel=f,saveMainChannel=f,toggleMainChannel=f,deleteMainChannel=f,addChannelInvest=f,deleteChannelInvest=f;
    export const listChannelInvests=async()=>({ok:true,能录:window.__能录!==false,rows:[]});`);
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';import {themeConfig} from '@/lib/theme';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';import {我Provider} from '@/lib/me-client';
    import ChannelsView from '@/packs/channels/ui/ChannelsView';
    const 长='某某跨境直播间华东区旗舰店合作渠道';
    const users=[{id:'me',name:'小王',email:'s1',role:'SALES',active:true}];
    const 统=(n,i=0)=>({关联线索:12345+i*137,已流失:1234+i,有效线索:9876,已判定:12000,关联商机:2345+i,关联订单:1234+i,关联项目:15678+i,累计成交:[{币种:'CNY',合计:123456789+i*1111}],累计成交待核:i%2?12:0,当前投入:[{币种:'CNY',合计:23456789+i}],产出比:Number((5.26+i/100).toFixed(2)),产出比说明:null,累计运营天数:365,线索转商机:{分子:1,分母:n,比例:0.1234},商机转订单:{分子:0,分母:0,比例:null}});
    const 行=(i)=>({id:'c'+i,name:'渠道'+i+长,phone:null,remark:null,active:i%4!==3,attr:i%3?'公域引流':'私域转化'+长,platform:'渠道'+i+长,mainId:'m1',strategies:[],endDate:null,createdAt:'2000-10-01T00:00:00.000Z',updatedAt:'2000-10-01T00:00:00.000Z',createdByName:'QA',channelOwnerId:'me',channelOwnerName:'小王',统计:统(40+i,i),客户数:0,投入数:i<3?1:0,项目数:0});
    const rows=Array.from({length:12},(_,i)=>行(i));
    const 格=(i)=>({线索:12345+i,已判定:11000,有效:9876,商机:2345,订单:1234,成交:[{币种:'CNY',合计:123456789+i},{币种:'USD',合计:9876543+i}],投入:[{币种:'CNY',合计:23456789+i},{币种:'USD',合计:1234567+i}],起线索:12345,起有效:9876,起转商机:2345,起有效转商机:2345});
    const 份=()=>Object.fromEntries(rows.map((r,i)=>[r.id,格(i)]));
    const 底数={本月:份(),本季:份(),全部:份()};
    const 公格=(n)=>({线索:100,进:n,方式:{超时回收:1,被退回:n-1,回收站:0,判无效:0,验证判无效:0,离职交接:0},退回因:{['客户说预算要再批一下'+长]:n-1},无效因:{},验证无效因:{}});
    const 公底=Object.fromEntries(rows.slice(0,6).map((r,i)=>[r.id,{me:公格(12-i)}]));
    const 公海={视角:'市场管理',创建人们:[{id:'me',name:'小王'}],底:{本月:公底,本季:公底,全部:公底}};
    const 壳=(x)=>createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN} theme={themeConfig}><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}><我Provider value={{id:'me',name:'小王'}}>{x}</我Provider></BusinessProvider></App></ConfigProvider>);
    window.__画=(o)=>壳(<ChannelsView rows={rows} users={users} 属性选项={['公域引流']} 能管={o.能管!==false} 能录={o.能录!==false} 看板底数={底数} 公海={o.公海===false?null:公海} 两层 主渠道们={[{id:'m1',name:'主渠道'+长,active:true,allowSub:true,attr:null,ownerId:null,owner:null}]}/>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, loader: { ".css": "empty" }, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });
async function 打开(width: number, 触屏 = false): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width, height: 900 }, hasTouch: 触屏, isMobile: 触屏 }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  const 窄 = width < 768;
  const 壳 = 窄 ? "padding:0 16px" : "margin-left:232px;padding:0 24px";
  await page.route("http://ln.test/**", (r) => r.fulfill({ contentType: "text/html", body: `<meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><div id='root' style='${壳}'></div>` }));
  await page.goto("http://ln.test/channels");
  await page.addStyleTag({ content: 读全局样式() + readFileSync("src/packs/channels/ui/chan-kpi-cards.css", "utf8") });
  await page.evaluate(() => { (window as unknown as { __能录: boolean }).__能录 = true; });
  await page.addScriptTag({ content: bundle });
  await page.evaluate(() => (window as unknown as { __画: (o: unknown) => void }).__画({}));
  await page.locator(".chan-dash").waitFor();
  await page.locator(窄 ? ".chan-list .dl-card" : ".chan-list .ant-table-tbody tr.ant-table-row").first().waitFor();
  await page.waitForTimeout(400); // 补宽在 effect 里量完再画一次
  return { page, errors };
}

/** 1349 = 1366 减 17px 经典滚动条（Windows）；1024 允许横滚 */
const 宽们 = [1024, 1349, 1366, 1440];

for (const w of 宽们) it(`${w}：长数字下表格${w >= 1349 ? "不横滚（内容宽 ≤ 容器宽）" : "可横滚但不压字、不裁字"}；「渠道」「渠道属性」表头字、「不含已流失 N 条」小字完整`, async () => {
  const { page, errors } = await 打开(w);
  try {
    const 框 = await page.locator(".chan-list .ant-table-content").evaluate((e) => ({ 内容: e.scrollWidth, 容器: e.clientWidth }));
    // 所有表头一行（11-01「所有列都要一行显示」）：每个表头里的字只占一条行盒
    const 头量 = await page.locator(".chan-list .ant-table-thead th").evaluateAll((ths) => ths.map((th) => {
      // 只量文字节点（逐个文字节点建 Range），不把 th 里元素盒（箭头、padding）算进行盒
      const 盒们: DOMRect[] = [];
      const 走 = document.createTreeWalker(th, NodeFilter.SHOW_TEXT);
      for (let n = 走.nextNode(); n; n = 走.nextNode()) {
        if (!n.textContent?.trim()) continue;
        const r = document.createRange(); r.selectNodeContents(n);
        盒们.push(...r.getClientRects());
      }
      const 行 = new Set(盒们.filter((x) => x.width > 0).map((x) => Math.round(x.top / 4)));
      return { 字: th.textContent!.trim(), 行: 行.size, 高: th.getBoundingClientRect().height };
    }));
    console.log(`[长数字] ${w}px 表头最大高 ${Math.max(...头量.map((x) => x.高)).toFixed(1)} / 最矮 ${Math.min(...头量.map((x) => x.高)).toFixed(1)}`);
    for (const x of 头量) expect(x.行, x.字).toBeLessThanOrEqual(1);
    console.log(`[长数字] ${w}px 表内容宽 ${框.内容} / 容器宽 ${框.容器}`);
    if (w >= 1349) expect(框.内容).toBeLessThanOrEqual(框.容器);
    // 表头：每个表头的字（含「?」、排序箭头之前）都在自己的格子里，且没被截（scrollWidth ≤ clientWidth）；字号不低于 12
    const 头 = await page.locator(".chan-list .ant-table-thead th").evaluateAll((ths) => ths.flatMap((th) => {
      const t = th.querySelector(".ant-table-column-title") as HTMLElement | null;
      if (!t || !th.textContent?.trim()) return [];
      const r = document.createRange(); r.selectNodeContents(t);
      const b = r.getBoundingClientRect(), c = th.getBoundingClientRect(), tt = t.getBoundingClientRect();
      const 字号 = parseFloat(getComputedStyle(th).fontSize);
      const 问 = [] as string[];
      if (b.left < c.left - 0.5) 问.push("左裁");
      if (b.right > tt.right + 0.5) 问.push("字伸出标题盒");
      if (t.scrollWidth > t.clientWidth + 0.5) 问.push("标题被截");
      const s = th.querySelector(".ant-table-column-sorter") as HTMLElement | null;
      if (s && b.right > s.getBoundingClientRect().left + 0.5) 问.push("压排序箭头");
      if (字号 < 12) 问.push("字号<12");
      return 问.length ? [`${th.textContent!.trim()}：${问.join("、")}`] : [];
    }));
    expect(头).toEqual([]);
    // 数字格：每个单元格的内容都在格子里（没被截、没挤出）
    const 格 = await page.locator(".chan-list .ant-table-tbody > tr.ant-table-row > td").evaluateAll((tds) => tds.flatMap((td, i) => {
      const 名 = (td.closest("table")!.querySelectorAll("thead th")[i % td.parentElement!.children.length] as HTMLElement | undefined)?.textContent?.trim() ?? "";
      return td.scrollWidth > td.clientWidth + 0.5 && !td.querySelector(".chan-name,.chan-tags") ? [`${名}：格内容 ${td.scrollWidth} > 格宽 ${td.clientWidth}`] : [];
    }));
    expect(格.slice(0, 5)).toEqual([]);
    // 小字「不含已流失 N 条」：左沿（首字）不被裁出格子；放不下只在右边省略、悬停有全文
    const 小 = await page.locator(".chan-list .chan-lost-note").evaluateAll((els) => els.flatMap((e) => {
      const td = e.closest("td")!, tb = td.getBoundingClientRect(), r = document.createRange(); r.selectNodeContents(e);
      const b = r.getBoundingClientRect();
      const 问 = [] as string[];
      if (b.left < tb.left - 0.5) 问.push("左沿出格子");
      // 一行不折（E-578）：放不下只许右边省略号，全文要在悬停里
      if (e.scrollWidth > e.clientWidth + 0.5 && !(e.getAttribute("title") ?? "").includes((e as HTMLElement).innerText)) 问.push("被省略且悬停没全文");
      if (parseFloat(getComputedStyle(e).fontSize) < 12) 问.push("字号<12");
      return 问.length ? [`${(e as HTMLElement).innerText}：${问.join("、")}`] : [];
    }));
    const 字们 = await page.locator(".chan-list .chan-lost-note").evaluateAll((els) => els.map((e) => (e as HTMLElement).innerText));
    expect(字们.length).toBeGreaterThan(0);
    for (const t of 字们) expect(t).toMatch(/^不含已流失 [\d,]+ 条$/);
    expect(小).toEqual([]);
    expect(await page.locator(".chan-list .chan-lost-note").count()).toBeGreaterThan(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("1440：不横滚、每个带排序的表头排序箭头在字右边不重叠、自己的格子里", async () => {
  const { page } = await 打开(1440);
  try {
    const 框 = await page.locator(".chan-list .ant-table-content").evaluate((e) => ({ 内容: e.scrollWidth, 容器: e.clientWidth }));
    expect(框.内容).toBeLessThanOrEqual(框.容器);
    const 箭头 = await page.locator(".chan-list .ant-table-thead th.ant-table-column-has-sorters").evaluateAll((ths) => ths.map((th) => {
      const s = th.querySelector(".ant-table-column-sorter")!.getBoundingClientRect(), c = th.getBoundingClientRect();
      const t = th.querySelector(".ant-table-column-title")!, r = document.createRange(); r.selectNodeContents(t);
      const b = r.getBoundingClientRect();
      return { 字: th.textContent!.trim(), 不重叠: b.right <= s.left + 0.5, 在格里: s.left >= c.left && s.right <= c.right + 0.5 };
    }));
    expect(箭头.length).toBeGreaterThan(3);
    for (const x of 箭头) { expect(x.不重叠, x.字).toBe(true); expect(x.在格里, x.字).toBe(true); }
  } finally { await page.close(); }
});

for (const w of [390, 1024, 1366]) it(`${w}：长数字下 KPI 每格的数字都在自己格子里，不压到右边的格`, async () => {
  const { page } = await 打开(w);
  try {
    const 压 = await page.locator(".kit-metric").evaluateAll((cells) => {
      const 框 = cells.map((c) => c.getBoundingClientRect());
      return cells.flatMap((c, i) => {
        const v = c.querySelector(".kit-metric-v") as HTMLElement | null;
        if (!v) return [];
        const r = document.createRange(); r.selectNodeContents(v);
        const b = [...r.getClientRects()].reduce((m, x) => ({ l: Math.min(m.l, x.left), r: Math.max(m.r, x.right) }), { l: 1e9, r: -1e9 });
        const 问 = [] as string[];
        if (b.r > 框[i].right + 0.5) 问.push(`右出格 ${Math.round(b.r - 框[i].right)}px`);
        if (b.l < 框[i].left - 0.5) 问.push("左出格");
        if (parseFloat(getComputedStyle(v).fontSize) < 12) 问.push("字号<12");
        return 问.length ? [`${(c.querySelector(".kit-metric-k") as HTMLElement)?.innerText}：${问.join("、")}`] : [];
      });
    });
    expect(压).toEqual([]);
    expect(await page.locator(".kit-metric").count()).toBe(6);
  } finally { await page.close(); }
});

it("UI-1226 丑二：1440 数字列表头和数字右沿对齐、箭头跟在字后，「⋯」后面不留大空白", async () => {
  const { page } = await 打开(1440);
  try {
    const 量 = await page.locator(".chan-list .ant-table-content").evaluate((框) => {
      const 头 = [...框.querySelectorAll("thead th")], 行 = [...框.querySelector("tbody tr.ant-table-row")!.children];
      const 字右 = (e: Element) => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect(); };
      const 列 = 头.flatMap((th, i) => {
        if ((th as HTMLElement).style.textAlign !== "right" || !th.classList.contains("ant-table-column-has-sorters")) return [];
        const 字 = 字右(th.querySelector(".ant-table-column-title")!), 数 = 字右(行[i].querySelector(".chan-num") ?? 行[i]), 箭 = th.querySelector(".ant-table-column-sorter")!.getBoundingClientRect();
        return [{ 列: th.textContent!.trim(), 差: Math.abs(字.right - 数.right), 箭距: 箭.left - 字.right }];
      });
      const 末 = 行.at(-1)!, 钮 = [...末.querySelectorAll("button")].at(-1)!;
      return { 列, 尾空: 末.getBoundingClientRect().right - 钮.getBoundingClientRect().right };
    });
    console.log("[丑二] 渠道表", JSON.stringify(量));
    expect(量.列.length).toBeGreaterThan(2);
    for (const x of 量.列) { expect(x.差, x.列).toBeLessThanOrEqual(3); expect(x.箭距, x.列).toBeGreaterThanOrEqual(-0.5); expect(x.箭距, x.列).toBeLessThanOrEqual(6); }
    expect(量.尾空).toBeLessThanOrEqual(16);
  } finally { await page.close(); }
});

it("UI-1226 丑二：按某列排序，那一列的表头和单元格不铺灰底", async () => {
  const { page } = await 打开(1440);
  try {
    await page.locator(".chan-list .ant-table-thead th", { hasText: "关联商机" }).click();
    await page.locator(".chan-list td.ant-table-column-sort").first().waitFor();
    await page.mouse.move(0, 0);
    await page.waitForTimeout(400);
    const 量 = await page.locator(".chan-list .ant-table-content").evaluate((框) => {
      const 底 = (s: string) => getComputedStyle(框.querySelector(s)!).backgroundColor;
      return { 头: 底("th.ant-table-column-sort"), 别头: 底("th:not(.ant-table-column-sort)"), 格: 底("tbody tr.ant-table-row td.ant-table-column-sort"), 钉格: 底("tbody tr.ant-table-row td.ant-table-cell-fix-end") };
    });
    console.log("[丑二] 排序列底色", JSON.stringify(量));
    expect(量.头).toBe(量.别头);
    expect([量.钉格, "rgba(0, 0, 0, 0)"]).toContain(量.格);
  } finally { await page.close(); }
});
