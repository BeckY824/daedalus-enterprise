/**
 * UI 1208-h2 渠道页补修：漏斗三行标签不截断（不含「...」且带数值）；1440 宽（左栏展开）下表格各列表头都在表格可视宽内。
 */
import { readFileSync } from "node:fs";
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "h2-layout", setup(b) {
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
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';import {我Provider} from '@/lib/me-client';
    import ChannelsView from '@/packs/channels/ui/ChannelsView';
    const 长='某某超长跨境电商直播间合作渠道华东区旗舰店'.repeat(2);
    const users=[{id:'me',name:'小王',email:'s1',role:'SALES',active:true},{id:'u2',name:'李小花',email:'s2',role:'SALES',active:true}];
    const 统=(n)=>({关联线索:n,有效线索:n,已判定:n,关联商机:1,关联订单:1,关联项目:n,累计成交:[{币种:'CNY',合计:1200}],当前投入:[{币种:'CNY',合计:600}],产出比:2,产出比说明:'还没录投入',累计运营天数:3,线索转商机:{分子:1,分母:n,比例:1/n},商机转订单:{分子:0,分母:0,比例:null}});
    const 行=(i)=>({id:'c'+i,name:'渠道'+i+长,phone:null,remark:null,active:true,attr:i%3?'公域引流':'私域转化'+长,platform:'渠道'+i+长,mainId:'m1',strategies:[],endDate:null,createdAt:'2001-01-01T00:00:00.000Z',updatedAt:'2001-01-01T00:00:00.000Z',createdByName:'QA',channelOwnerId:i%2?'u2':'me',channelOwnerName:i%2?'李小花':'小王',统计:统(40+i),客户数:0,投入数:i<3?1:0,项目数:0});
    const rows=Array.from({length:50},(_,i)=>行(i));
    const 格=(i)=>({线索:i<4?900-i*10:40+i,已判定:i<4?800:30,有效:i<4?20:20,商机:i<4?0:3,订单:i<4?0:1,成交:[{币种:'CNY',合计:i===5?12800000000:3000000+i}],投入:i<3?[{币种:'CNY',合计:5326000}]:[],起线索:i<4?900:40+i,起有效:20,起转商机:i<4?0:3,起有效转商机:i<4?0:3});
    const 份=()=>Object.fromEntries(rows.map((r,i)=>[r.id,格(i)]));
    const 底数={本月:份(),本季:份(),全部:份()};
    const 公格=(n)=>({线索:100,进:n,方式:{超时回收:1,被退回:n-1,回收站:0,判无效:0,验证判无效:0,离职交接:0},退回因:{['客户说预算要再批一下'+长]:n-1},无效因:{},验证无效因:{}});
    const 公底=Object.fromEntries(rows.slice(0,6).map((r,i)=>[r.id,{me:公格(12-i)}]));
    const 公海={视角:'市场管理',创建人们:[{id:'me',name:'小王'}],底:{本月:公底,本季:公底,全部:公底}};
    const 壳=(x)=>createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}><我Provider value={{id:'me',name:'小王'}}>{x}</我Provider></BusinessProvider></App></ConfigProvider>);
    window.__画=(o)=>壳(<ChannelsView rows={rows} users={users} 属性选项={['公域引流']} 能管={o.能管!==false} 能录={o.能录!==false} 看板底数={底数} 公海={o.公海===false?null:公海} 两层 主渠道们={[{id:'m1',name:'主渠道'+长,active:true,allowSub:true,attr:null,ownerId:null,owner:null}]}/>);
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
  await page.addStyleTag({ content: 读全局样式() + ["chan-kpi-cards", "chan-cell-cards", "chan-default-cols"].map((n) => readFileSync(`src/packs/channels/ui/${n}.css`, "utf8")).join("\n") });
  await page.evaluate((x) => { (window as unknown as { __能录: boolean }).__能录 = x; }, o.能录 !== false);
  await page.addScriptTag({ content: bundle });
  await page.evaluate((x) => (window as unknown as { __画: (o: unknown) => void }).__画(x), o);
  await page.locator(".chan-dash").waitFor();
  return { page, errors };
}

it("1440：漏斗三行文字完整、不含省略号，带数值；子渠道表 9 个表头都在表格可视宽内、不出横滚", async () => {
  const { page, errors } = await 打开(1440);
  try {
    const 行 = await page.locator(".chan-dash-fun > li:not(.chan-dash-tier)").evaluateAll((ls) => ls.map((l) => (l as HTMLElement).innerText));
    expect(行).toHaveLength(3);
    for (const [i, 名] of ["总线索", "商机", "订单"].entries()) {
      expect(行[i]).toContain(名);
      expect(行[i]).not.toMatch(/\.\.\.|…/);
      expect(行[i]).toMatch(/\d/);
    }
    // 名字、数值都没被截：量实际内容的宽（「?」的点按热区是伪元素，会撑大 scrollWidth，不算截字）
    expect(await page.locator(".chan-dash-fun-name, .chan-dash-fun-val").evaluateAll((es) => es.every((e) => {
      const r = document.createRange();
      r.selectNodeContents(e);
      return r.getBoundingClientRect().width <= e.getBoundingClientRect().width + 1;
    }))).toBe(true);
    const 表 = page.locator(".ant-table-container").first();
    const 容器 = (await 表.boundingBox())!;
    const 头们 = await page.locator(".ant-table-thead > tr > th").evaluateAll((ths) => ths.map((t) => ({ 字: (t as HTMLElement).innerText.trim(), 右: t.getBoundingClientRect().right })));
    for (const 名 of ["渠道", "渠道属性", "关联线索", "关联商机", "关联订单", "累计成交", "当前投入", "投入产出比"]) {
      const h = 头们.find((x) => x.字.startsWith(名));
      expect(h, 名).toBeTruthy();
      expect(h!.右, 名).toBeLessThanOrEqual(容器.x + 容器.width + 1);
    }
    // 依据（用户 12-25 一轮审看）：负责人写在名下淡字里，独立列默认收起
    expect(头们.some((x) => x.字.startsWith("负责人"))).toBe(false);
    expect(await page.locator(".chan-list .ant-table-tbody .chan-sub").first().innerText()).toMatch(/小王|李小花/);
    expect(await page.locator(".ant-table-content").first().evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);


it("390（UI-1226 看图修）：列表行在白模块里，模块 1px 边、圆角 16，行内距 12；榜和「渠道（n）」、筛选和排序行之间不超过组间距 24", async () => {
  const { page, errors } = await 打开(390, { 公海: false }, true);
  try {
    await page.evaluate(() => { const r = document.getElementById("root")!; const s = document.createElement("div"); s.className = "shell"; r.before(s); s.append(r); r.classList.add("main"); });
    await page.locator(".dl-card").first().waitFor();
    const r = await page.evaluate(() => {
      const 框 = (e: Element) => e.getBoundingClientRect();
      const 解 = (v: string) => { const i = document.createElement("i"); i.style.color = `var(${v})`; document.body.append(i); const c = getComputedStyle(i).color; i.remove(); return c; };
      const s = getComputedStyle(document.querySelector(".dl-card")!), 模 = getComputedStyle(document.querySelector(".dl-card")!.closest(".wmod")!);
      const 看得见 = (e: Element) => getComputedStyle(e).visibility !== "hidden" && 框(e).height > 0;
      const 叶 = [...document.querySelectorAll(".chan-dash *")].filter((e) => (e.tagName === "svg" || (!e.children.length && !(e instanceof SVGElement))) && getComputedStyle(e).visibility !== "hidden" && 框(e).height > 0);
      const 最低 = 叶.reduce((a, b) => (框(b).bottom > 框(a).bottom ? b : a));
      const 底 = (sel: string) => Math.max(...[...document.querySelectorAll(sel)].filter(看得见).map((e) => 框(e).bottom));
      const 尺 = document.createElement("i"); 尺.style.background = "var(--glass)"; document.body.append(尺); const 玻 = { ...{ backgroundColor: getComputedStyle(尺).backgroundColor, backgroundImage: getComputedStyle(尺).backgroundImage } }; 尺.remove();
      return {
        卡: [s.backgroundColor, s.borderTopWidth, s.borderTopLeftRadius, s.paddingTop],
        模: [模.backgroundColor === 玻.backgroundColor && 模.backgroundImage === 玻.backgroundImage, 模.borderTopWidth, 模.borderTopLeftRadius],
        榜到标题: 框(document.querySelector(".chan-list-head .section-title")!).top - 框(document.querySelector(".chan-dash")!).bottom, /* 漏斗、分布各进一个模块后，组间距从模块底起量 */
        最低: [最低.tagName, 框(最低).bottom, 框(document.querySelector(".chan-dash")!).bottom],
        筛选到排序: 框(document.querySelector(".dl-sort-bar")!).top - 底(".chan-list .list-bar .ant-space-item > *"),
      };
    });
    // 12-26：白模块里的列表卡是行，不再自己画底和框；白底、1px 边、16 圆角归外面的模块
    expect(r.卡).toEqual(["rgba(0, 0, 0, 0)", "0px", "0px", "12px"]);
    expect(r.模).toEqual([true, "1px", "16px"]);
    expect(r.榜到标题, JSON.stringify(r)).toBeLessThanOrEqual(25);
    expect(r.筛选到排序, JSON.stringify(r)).toBeLessThanOrEqual(24);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
