/**
 * 1215A-26：渠道看板时间段写进地址栏（本月 / 本季 写 view，全部去掉 view），返回、刷新、复制链接都停在这一档；
 * 渠道属性筛选照旧（不进这条）。1280 / 1440 / 390 三档宽。时钟：只看地址栏里的 view，不依赖今天是几号。
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, bundle: string;
const 长名 = "某某超长跨境电商直播间合作渠道（华东区）".repeat(4);
const plugin: Plugin = { name: "chan-period-26", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  const 空跑 = "async()=>({ok:true})";
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/(^|\/)demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
  // 抽屉换成一块牌子：只看它拿到的是哪一档的数、标题写哪一段
  stub(/^\.\/ChannelDrawer$|^@\/packs\/channels\/ui\/ChannelDrawer$/, "export default function D(p){return <div data-testid='drawer-stub'>{(p.时段名??'全部')+'|'+String(p.row.统计?.关联线索??'空')}</div>}");
  stub(/customer-detail-actions$|^(\.\/|\.\.\/)actions$|^@\/packs\/channels\/ui\/actions$/, `const f=${空跑};export const setChannelBalanceLine=async()=>({ok:true});export const saveChannel=f,toggleChannel=f,deleteChannel=f,saveMainChannel=f,toggleMainChannel=f,deleteMainChannel=f,listChannelFunnel=f;`);
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';import {我Provider} from '@/lib/me-client';
    import ChannelsView from '@/packs/channels/ui/ChannelsView';
    const 长名=${JSON.stringify(长名)};
    const users=[{id:'me',name:'小王',email:'s1',role:'ADMIN',active:true},{id:'u2',name:'小李',email:'s2',role:'SALES',active:true}];
    const 统=(n,成)=>({关联线索:n,有效线索:n,关联商机:n?1:0,关联订单:0,关联项目:n,累计成交:成?[{币种:'CNY',合计:成}]:[],当前投入:[],产出比:null,产出比说明:'还没录投入',累计运营天数:30,线索转商机:{分子:n?1:0,分母:n,比例:n?1/n:null},商机转订单:{分子:0,分母:0,比例:null},
      名单:{关联线索:{列表:n,公海:0},有效线索:{列表:n,公海:0},关联商机:{列表:n?1:0,公海:0},关联订单:{列表:0,公海:0},关联项目:{列表:n,公海:0}}});
    const 行=(id,name,全,月)=>({id,name,phone:null,remark:null,active:true,attr:'公域引流',platform:name,mainId:'m1',strategies:[],endDate:null,createdAt:'2000-10-01T00:00:00.000Z',updatedAt:'2000-10-01T00:00:00.000Z',createdByName:'QA',channelOwnerId:'me',channelOwnerName:'小王',
      统计:统(全,全*100),期统计:{本月:统(月,0),本季:统(全,全*100)}});
    const rows=[行('a',长名+'|账号一',41,7),行('b',长名+'|账号二',23,0),行('c','短名',5,2)];
    const 空期={线索:0,已判定:0,有效:0,商机:0,订单:0,成交:[],投入:[],起线索:0,起有效:0,起转商机:0,起有效转商机:0};
    const 份=(k)=>Object.fromEntries(rows.map((r)=>[r.id,{...空期,线索:r[k]}]));
    const 底数={本月:Object.fromEntries(rows.map((r)=>[r.id,{...空期,线索:r.期统计.本月.关联项目}])),本季:Object.fromEntries(rows.map((r)=>[r.id,{...空期,线索:r.统计.关联项目}])),全部:Object.fromEntries(rows.map((r)=>[r.id,{...空期,线索:r.统计.关联项目}]))};
    // 地址栏带着自定义、那一段的数还没到（期统计里没有 自定义）：表格出骨架
    const 段=location.hash==='#custom'?{from:'2000-10-01',to:'2000-10-31'}:null;
    createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={DEFAULT_BUSINESS}><我Provider value={{id:'me',name:'小王'}}>
      <ChannelsView rows={rows} users={users} 属性选项={['公域引流']} 能管 能录 看板底数={段?{...底数,自定义:底数.本月}:底数} 看板段={段} 主渠道们={[{id:'m1',name:长名,allowSub:true,selfDev:false,category:'三方平台',active:true,sort:1}]} 两层/>
    </我Provider></BusinessProvider></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });


async function open(width: number, 地址 = "/") {
  const page = await browser.newPage({ viewport: { width, height: 900 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://period26.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root' style='padding:0 24px'></div>" }));
  await page.goto("http://period26.test" + 地址); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
  await page.locator(width < 768 ? "[data-testid=dl-cards] .dl-card-name" : ".ant-table-tbody tr.ant-table-row").first().waitFor();
  return { page, errors };
}
const 档 = (page: Page, 名: string) => page.locator(".page-head [aria-label='统计周期']").getByText(名, { exact: true });
const 说明字 = (page: Page) => page.getByTestId("chan-period-note").locator(".chan-period-label").innerText();

for (const width of [1280, 1440, 390]) {
  it(`时间段进地址栏：切本月 / 本季写 view，切全部去掉，别的参数留着；带 view 打开就停在那一档（${width} 宽）`, async () => {
    const { page, errors } = await open(width, "/?attr=%E5%85%AC%E5%9F%9F%E5%BC%95%E6%B5%81");
    try {
      expect(await 说明字(page)).toBe("· 统计：全部");
      await 档(page, "本月").click();
      await expect.poll(() => page.evaluate(() => location.search)).toBe("?attr=%E5%85%AC%E5%9F%9F%E5%BC%95%E6%B5%81&view=%E6%9C%AC%E6%9C%88");
      await 档(page, "本季").click();
      await expect.poll(() => page.evaluate(() => new URLSearchParams(location.search).get("view"))).toBe("本季");
      await 档(page, "全部").click();
      await expect.poll(() => page.evaluate(() => location.search)).toBe("?attr=%E5%85%AC%E5%9F%9F%E5%BC%95%E6%B5%81");
      // 刷新、复制链接 = 带着 view 重新打开：直接就是那一档
      const 新 = await open(width, "/?view=%E6%9C%AC%E5%AD%A3");
      try {
        expect(await 说明字(新.page)).toMatch(/^· 统计：本季/);
        expect(new Set(await 新.page.locator(".page-head [aria-label='统计周期'] [aria-checked='true'], .page-head [aria-label='统计周期'] .ant-segmented-item-selected").allInnerTexts())).toContain("本季");
        expect(新.errors).toEqual([]);
      } finally { await 新.page.close(); }
      // 地址栏里写了认不出的 view：当全部
      const 乱 = await open(width, "/?view=%E4%B9%B1%E5%86%99");
      try { expect(await 说明字(乱.page)).toBe("· 统计：全部"); } finally { await 乱.page.close(); }
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);
}
