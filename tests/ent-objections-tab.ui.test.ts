/**
 * 异议页的页签只听地址（T-0930）：真浏览器 + 真 ObjectionsView + 真的左栏记忆（ListMemory / useRailHref），路由是照 Next 行为写的假路由：
 *   - replaceState 只改地址、不重新取数，并作废还没答完的跳转
 *   - 后退用那一页旧的服务端数据，不重新取
 *   - 服务端可以挂起不答（window.__挂起），之后 window.__答() 再答
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";

let browser: Browser, 包 = "";
const 路由 = `import {useSyncExternalStore as u} from 'react';
  const 听=new Set();const 发=()=>听.forEach(f=>f());const 订=(f)=>{听.add(f);return()=>听.delete(f)};
  const 原={pushState:history.pushState.bind(history),replaceState:history.replaceState.bind(history)};
  let 次=0,号=0,数据=null;const 存={};window.__走=[];window.__等=[];
  const 落=()=>{存[history.state.id]=数据};
  window.__进=()=>{原.replaceState({id:'i'+(++号)},'');数据=window.__服务(location.search);落()};
  const 去=(法)=>(h)=>{window.__走.push(h);const 我=++次;const 答=()=>{if(我!==次)return;原[法]({id:法==='pushState'?'i'+(++号):history.state.id},'',h);数据=window.__服务(location.search);落();发()};
    if(window.__挂起)window.__等.push(答);else setTimeout(答,0)};
  window.__答=()=>{window.__挂起=false;window.__等.splice(0).forEach(f=>f())};
  history.replaceState=(s,t,h)=>{次++;原.replaceState(history.state,t,h);发()};
  window.addEventListener('popstate',()=>{次++;数据=存[history.state.id];setTimeout(发,0)});
  const r={push:去('pushState'),replace:去('replaceState'),refresh(){数据=window.__服务(location.search);落();发()},prefetch(){}};window.__去=r.push;
  export const useRouter=()=>r;export const usePathname=()=>u(订,()=>location.pathname);
  export const useSearchParams=()=>new URLSearchParams(u(订,()=>location.search));export const use数据=()=>u(订,()=>数据);`;
const 插件: Plugin = { name: "obj-tab", setup(b) {
  const 桩 = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  桩(/^\.\/actions$/, 补全动作桩("src/app/(app)/objections/actions.ts", "export const 裁定异议=async(id)=>{window.__裁完=true;return {ok:true}};"));
  桩(/^next\/navigation$/, 路由);
  桩(/^@\/components\/LandingNote$/, "export default function L(){return null}");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  包 = (await build({ bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, loader: { ".css": "empty" }, define: { "process.env.NODE_ENV": '"production"' }, banner: { js: "var process=globalThis.process??{env:{}};" }, logLevel: "silent", plugins: [插件], stdin: { loader: "tsx", resolveDir: process.cwd(), contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import {usePathname,use数据} from 'next/navigation';
    import V from '@/app/(app)/objections/ObjectionsView';import {ListMemory,useRailHref} from '@/components/ListReturn';
    const 条=(id)=>({id,类别:'客户',对象:'编造客户'+id,客户名:'',异议人:'测试甲',理由:'x',转让原因:'x',发起人:'测试乙',接手人:'测试丙',转让于:'2000-01-03T06:00:00.000Z',提于:'2000-01-03T06:00:00.000Z',状态:'待裁定',能自动退:true,退回说明:'',能裁:true,现裁定人:'测试主管'});
    // 照 page.tsx：台账只在 tab=special 时查
    window.__服务=(查)=>{const q=new URLSearchParams(查);const tab=q.get('tab'),j=q.get('j'),month=q.get('month');const 管=!window.__非管理员;
      const 已查=管&&tab==='special';const 月=month||'2000-01';const 待裁=window.__有待裁&&!window.__裁完?[条('w')]:[];const 手=管&&!window.__没手工?[条('h')]:[];
      const 台账=已查?[{id:'t',裁定于:'2000-01-03 10:00',客户名:'台账'+月,客户编号:'C-1',项目:'p',类别:'客户',类型:'本人发起',裁定人:'甲',异议人:'丙',异议理由:'x',结果:'维持',裁定说明:'y'}]:[];
      return {能提:[],已提:[],打开:q.get('o'),天数:30,上限:200,待裁,全部:管?[条('a')]:[],待手工:手,台账,台账已查:已查,月,月是默认:!month,管理员:管,裁定上限:200,打开裁定:j}};
    window.__进();
    function 根(){const p=usePathname();const 数=use数据();const 址=useRailHref(p);
      return <App><ListMemory 自然={p}/><nav>{['/objections','/other'].map(k=><a key={k} href={址(k)} onClick={e=>{e.preventDefault();window.__去(e.currentTarget.getAttribute('href'))}}>{k==='/other'?'别的页':'异议页'}</a>)}</nav>
        {p==='/objections'?<V {...数}/>:<h1>别的页面</h1>}</App>}
    createRoot(document.getElementById('root')).render(<根/>);` } })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

type 旗 = { __非管理员?: boolean; __有待裁?: boolean; __没手工?: boolean };
async function 开(址: string, 旗: 旗 = {}) {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: "reduce" })).newPage();
  page.setDefaultTimeout(5000);
  await page.addInitScript((f) => Object.assign(window, f), 旗);
  await page.route("http://obj.test/**", (r) => r.fulfill({ contentType: "text/html; charset=utf-8", body: "<!doctype html><div id='root'></div>" }));
  await page.goto(`http://obj.test${址}`);
  await page.addScriptTag({ content: 包 });
  return page;
}
const 刷新 = async (page: Page) => { await page.reload(); await page.addScriptTag({ content: 包 }); };
const 在 = (page: Page) => page.evaluate(() => location.pathname + location.search);
const 点 = (page: Page, 名: string) => page.getByRole("tab", { name: new RegExp(名) }).click();
/** 亮着的页签是它，而且它的内容真的在（不是空白） */
async function 停在(page: Page, 名: string) {
  await expect.poll(() => page.locator(".ant-tabs-tab-active").innerText().catch(() => "")).toContain(名);
  await expect.poll(() => page.locator("[role=tabpanel][aria-hidden=false] .ant-card").count()).toBeGreaterThan(0);
}
const 台账出来 = (page: Page, 月 = "2000-01") => page.getByText(`台账${月}（C-1）`).waitFor();
const 去别页 = async (page: Page) => { await page.getByRole("link", { name: "别的页" }).click(); await page.getByRole("heading", { name: "别的页面" }).waitFor(); };

it("换页签 → 去别页 → 后退：还在刚才的页签；点页签不新增后退记录", async () => {
  const page = await 开("/objections?tab=special&month=1999-12");
  await 台账出来(page, "1999-12");
  const 长 = await page.evaluate(() => history.length);
  await 点(page, "全部待裁定"); await 停在(page, "全部待裁定");
  expect(await 在(page)).toBe("/objections?tab=all");
  expect(await page.evaluate(() => history.length)).toBe(长);
  await 去别页(page);
  await page.goBack(); await 停在(page, "全部待裁定");
  // 反过来：没答完就走，后退拿到的是没有台账的旧数据，要自己补取，不一直转圈
  await page.evaluate(() => { (window as unknown as { __挂起: boolean }).__挂起 = true; });
  await 刷新(page); await 停在(page, "全部待裁定");
  await page.evaluate(() => { (window as unknown as { __挂起: boolean }).__挂起 = true; });
  await 点(page, "特殊裁定"); await 停在(page, "特殊裁定");
  await page.evaluate(() => { (window as unknown as { __挂起: boolean }).__挂起 = false; });
  await 去别页(page);
  await page.goBack(); await 停在(page, "特殊裁定"); await 台账出来(page);
  await page.context().close();
}, 60_000);

it("点特殊裁定没答就切走再刷新：以最后一次点的为准，迟到的回答不改地址", async () => {
  const page = await 开("/objections"); await 停在(page, "我的异议");
  await page.evaluate(() => { (window as unknown as { __挂起: boolean }).__挂起 = true; });
  await 点(page, "特殊裁定"); await 停在(page, "特殊裁定");
  await 点(page, "全部待裁定"); await 停在(page, "全部待裁定");
  await page.evaluate(() => (window as unknown as { __答: () => void }).__答());
  await 停在(page, "全部待裁定");
  expect(await 在(page)).toBe("/objections?tab=all");
  await 刷新(page); await 停在(page, "全部待裁定");
  // 连着点几下、最后落在特殊裁定：前一次取数被作废了也要再取，不一直转圈
  await page.evaluate(() => { const 签 = (名: string) => [...document.querySelectorAll<HTMLElement>("[role=tab]")].find((x) => x.innerText.includes(名))!; for (const 名 of ["特殊裁定", "我的异议", "特殊裁定"]) 签(名).click(); });
  await 停在(page, "特殊裁定"); await 台账出来(page);
  expect(await 在(page)).toBe("/objections?tab=special&month=2000-01");
  await page.context().close();
}, 60_000);

it("带 ?tab=all&j= 进来换页签再刷新：tab、o、j 一起去掉，停在换到的页签", async () => {
  const page = await 开("/objections?tab=all&j=a&o=x"); await 停在(page, "全部待裁定");
  // 点的就是眼前这个页签：不动地址
  await 点(page, "全部待裁定");
  expect(await 在(page)).toBe("/objections?tab=all&j=a&o=x");
  await 点(page, "我的异议"); await 停在(page, "我的异议");
  expect(await 在(page)).toBe("/objections");
  await 刷新(page); await 停在(page, "我的异议");
  await page.context().close();
}, 60_000);

it("从左栏离开再回来：回到原页签（特殊裁定连月份）", async () => {
  const page = await 开("/objections"); await 停在(page, "我的异议");
  await 点(page, "待手工退回"); await 停在(page, "待手工退回");
  await 去别页(page); await page.getByRole("link", { name: "异议页" }).click(); await 停在(page, "待手工退回");
  await page.evaluate(() => (window as unknown as { __去: (h: string) => void }).__去("/objections?tab=special&month=1999-12"));
  await 停在(page, "特殊裁定"); await 台账出来(page, "1999-12");
  await 去别页(page); await page.getByRole("link", { name: "异议页" }).click();
  await 停在(page, "特殊裁定"); await 台账出来(page, "1999-12");
  await page.context().close();
}, 60_000);

it("人已在异议页，再点带 tab / j 的通知：换过去", async () => {
  const page = await 开("/objections"); await 停在(page, "我的异议");
  const 去 = (h: string) => page.evaluate((x) => (window as unknown as { __去: (h: string) => void }).__去(x), h);
  await 去("/objections?tab=hand"); await 停在(page, "待手工退回");
  await 去("/objections?tab=all&j=a"); await 停在(page, "全部待裁定");
  await 去("/objections?j=w"); await 停在(page, "待我裁定");
  await page.context().close();
}, 60_000);

it("没有这个页签（没权限、已裁完）：回默认，不留空白、不转圈；不带 tab 的 ?j= 照旧开待我裁定", async () => {
  for (const tab of ["special", "all", "hand", "judge", "乱写"]) {
    const page = await 开(`/objections?tab=${tab}`, { __非管理员: true });
    await 停在(page, "我的异议");
    expect(await page.locator(".ant-spin").count()).toBe(0);
    await page.context().close();
  }
  const page = await 开("/objections", { __非管理员: true, __有待裁: true }); await 停在(page, "我的异议");
  await 点(page, "待我裁定"); await 停在(page, "待我裁定");
  await page.getByRole("button", { name: /维\s*持/ }).click();
  await page.getByLabel("裁定说明").fill("按规则");
  await page.locator(".ant-modal").getByRole("button", { name: /维\s*持/ }).click();
  await 停在(page, "我的异议");
  await page.context().close();
  const 旧 = await 开("/objections?j=没了", { __非管理员: true }); await 停在(旧, "待我裁定");
  await 旧.getByText("没有等你裁定的异议").waitFor();
  await 旧.context().close();
}, 90_000);
