/**
 * T-1096 渠道页 1024：默认摆的列不多过 1366、次要列收进「列」里、表内不横滚；筛不出东西时不铺表头，只留一句话。
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { readFileSync } from "node:fs";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "chan-1024", setup(b) {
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
    const 统=(n)=>({关联线索:n,有效线索:n,已判定:n,关联商机:1,关联订单:1,关联项目:n,累计成交:[{币种:'CNY',合计:1200}],当前投入:[],产出比:null,产出比说明:'还没录投入',累计运营天数:3,线索转商机:{分子:1,分母:n,比例:1/n},商机转订单:{分子:0,分母:0,比例:null}});
    const 行=(i)=>({id:'c'+i,name:'渠道'+i+长,phone:null,remark:null,active:true,attr:i%3?'公域引流':'私域转化'+长,platform:'渠道'+i+长,mainId:'m1',strategies:[],endDate:null,createdAt:'2001-01-01T00:00:00.000Z',updatedAt:'2001-01-01T00:00:00.000Z',createdByName:'QA',channelOwnerId:i%2?'u2':'me',channelOwnerName:i%2?'李小花':'小王',统计:统(40+i),客户数:0,投入数:i<3?1:0,项目数:0});
    const rows=Array.from({length:50},(_,i)=>行(i));
    const 格=(i)=>({线索:i<4?900-i*10:40+i,已判定:i<4?800:30,有效:i<4?20:20,商机:i<4?0:3,订单:i<4?0:1,成交:[{币种:'CNY',合计:i===5?12800000000:3000000+i}],投入:i<3?[{币种:'CNY',合计:5326000}]:[],起线索:i<4?900:40+i,起有效:20,起转商机:i<4?0:3,起有效转商机:i<4?0:3});
    const 份=()=>Object.fromEntries(rows.map((r,i)=>[r.id,格(i)]));
    const 底数={本月:份(),本季:份(),全部:份(),...(window.__判开?{市场判定开:true}:{})};
    const 公格=(n)=>({线索:100,进:n,方式:{超时回收:1,被退回:n-1,回收站:0,判无效:0,验证判无效:0,离职交接:0},退回因:{['客户说预算要再批一下'+长]:n-1},无效因:{},验证无效因:{}});
    const 公底=Object.fromEntries(rows.slice(0,6).map((r,i)=>[r.id,{me:公格(12-i)}]));
    const 公海={视角:'市场管理',创建人们:[{id:'me',name:'小王'}],底:{本月:公底,本季:公底,全部:公底}};
    const 壳=(x)=>createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}><我Provider value={{id:'me',name:'小王'}}>{x}</我Provider></BusinessProvider></App></ConfigProvider>);
    window.__画=(o)=>(window.__判开=o.判开,o.判开&&(底数.市场判定开=true),壳(<ChannelsView rows={rows} users={users} 属性选项={['公域引流']} 能管={o.能管!==false} 能录={o.能录!==false} 看板底数={底数} 公海={o.公海===false?null:公海} 两层 主渠道们={[{id:'m1',name:'主渠道'+长,active:true,allowSub:true,attr:null,ownerId:null,owner:null}]}/>));
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

/** 内容区按真实页面算：≥768 左边留 232 侧栏 + 24 页边距；390 没侧栏、16 边距 */
async function 打开(width: number, o: Record<string, unknown> = {}, 触屏 = false): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width, height: 900 }, hasTouch: 触屏, isMobile: 触屏 }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  const 窄 = width < 768;
  const 壳 = 窄 ? "padding:0 16px" : width <= 1120 ? "margin-left:64px;padding:0 24px" : "margin-left:232px;padding:0 24px";
  await page.route("http://c1024.test/**", (r) => r.fulfill({ contentType: "text/html", body: `<meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><div id='root' style='${壳}'></div>` }));
  await page.goto("http://c1024.test/channels");
  await page.addStyleTag({ content: 读全局样式() + ["chan-kpi-cards", "chan-cell-cards", "chan-default-cols"].map((n) => readFileSync(`src/packs/channels/ui/${n}.css`, "utf8")).join("\n") });
  await page.evaluate((x) => { (window as unknown as { __能录: boolean }).__能录 = x; }, o.能录 !== false);
  await page.addScriptTag({ content: bundle });
  await page.evaluate((x) => (window as unknown as { __画: (o: unknown) => void }).__画(x), o);
  await page.locator(".chan-dash").waitFor();
  return { page, errors };
}

const 表头 = async (page: Page) => (await page.locator(".ant-table-thead th").allInnerTexts()).map((x) => x.replace(/[?\s]/g, "")).filter(Boolean);
const 横滚 = (page: Page) => page.locator(".ant-table-content, .ant-table-body").first().evaluate((e) => e.scrollWidth - e.clientWidth);

for (const 判开 of [false, true]) {
  it(`市场判定${判开 ? "开" : "关"}：1024 默认摆的列不多过 1366，不摆当前投入 / 投入产出比 / 渠道属性，表内不横滚；「列」里能勾回来`, async () => {
    const 宽 = await 打开(1366, { 判开 });
    const 窄 = await 打开(1024, { 判开 });
    try {
      const 大 = await 表头(宽.page), 小 = await 表头(窄.page);
      console.log(`T-1096 判开=${判开} 1366 ${大.length} 列、横滚 ${await 横滚(宽.page)}；1024 ${小.length} 列、横滚 ${await 横滚(窄.page)}`, 大.join(" "), "|", 小.join(" "));
      expect(大.filter((x) => 小.includes(x))).toEqual(小);
      for (const 名 of ["当前投入", "投入产出比", "渠道属性", "MQL合格率"]) expect(小).not.toContain(名);
      for (const 名 of ["渠道", "关联线索", "关联商机", "关联订单", "累计成交"]) expect(小.some((x) => x.startsWith(名)), 名).toBe(true);
      // 依据（用户 12-25 一轮审看）：负责人写在名下淡字里，独立列默认收起
      expect(小).not.toContain("负责人");
      expect(await 窄.page.locator(".chan-list .ant-table-tbody .chan-sub").first().innerText()).toMatch(/小王|李小花/);
      expect(await 横滚(窄.page)).toBeLessThanOrEqual(1);
      await 窄.page.getByRole("button", { name: "选择要显示的列" }).click();
      const 项 = 窄.page.locator(".ant-dropdown, .ant-popover").getByText("当前投入", { exact: true });
      await 项.click();
      await expect.poll(async () => (await 表头(窄.page)).includes("当前投入")).toBe(true);
      expect(窄.errors).toEqual([]);
    } finally { await 宽.page.close(); await 窄.page.close(); }
  });
}

for (const 宽度 of [1024, 1366]) {
  it(`${宽度}：搜不到时不铺表头，只留一句话`, async () => {
    const { page, errors } = await 打开(宽度);
    try {
      await page.getByPlaceholder("搜名称、属性").fill("没有这样的渠道");
      await page.getByText("没有符合条件的").waitFor();
      expect(await page.locator(".ant-table-thead").count()).toBe(0);
      await page.getByPlaceholder("搜名称、属性").fill("");
      await page.locator(".ant-table-thead th").first().waitFor();
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
}
