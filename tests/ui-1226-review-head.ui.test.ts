/**
 * 复盘页看图修（用户 12-25 一轮审看＋总控看图）。真浏览器量位置：
 *  1. 页签胶囊和标题「复盘」中线对齐（1440 / 390）
 *  2. 390：四个页签完整一行，时间胶囊排在页签下面，不挤短页签
 *  3.「含 N 单外币未换汇」不铺底，淡字和下面小标题左对齐
 *  4. 任务看板列头圆点和块标题左边缘对齐
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";
import { 读全局样式 } from "./css-read";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "ui-1226-review-head", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){},prefetch(){}});export const useSearchParams=()=>new URLSearchParams(window.__sp||'');export const usePathname=()=>location.pathname;");
  stub(/^next\/link$/, "export default function L({children,prefetch,scroll,...p}){return <a {...p}>{children}</a>}");
  stub(/overview\/CustomerWorldMap$/, "export default function M(){return null}");
  stub(/(^|\/)demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
  stub(/customer-detail-actions$|follow-pick-actions$|customers\/\[id\]\/actions$|actions\/task-actions$/, 补全动作桩("src/actions/customer-detail-actions.ts", "export const toggleTask=async()=>({ok:true}),completePlan=async()=>({ok:true});export const 沟通可选项目=async()=>({ok:true,项目们:null,能建项目:true});"));
  stub(/board-fill-action$|\/project-actions$|project-member-actions$|project-rule-actions$|project-verify-actions$|project-create-actions$|project-profile-actions$|project-edit-actions$|project-followup-actions$|projects\/actions$/, 补全动作桩("src/actions/project-actions.ts", "export const 记项目沟通Action=async()=>({ok:true});"));
  stub(/follow-method-actions$/, 补全动作桩("src/actions/follow-method-actions.ts", "export const 沟通方式选项=async()=>null;export const 发起主体选项=async()=>null;export const 我常用的沟通方式=async()=>null;", "async()=>null"));
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {flushSync} from 'react-dom';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {themeConfig} from '@/lib/theme';import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import DataShell from '@/packs/board/ui/overview/DataShell';
    import BoardTodos from '@/packs/board/ui/overview/BoardTodos';
    import {ProjectNowView} from '@/packs/board/ui/overview/ProjectStatsView';
    import {项目漏斗of} from '@/packs/board/ui/overview/funnel';
    const root=createRoot(document.getElementById('root'));
    const 数={阶段:[{phase:'线索',count:5,amount:0}],节点:[],流失拆出:{项目合并:0,重复线索:0},结局:[],公海:0,外币:7,待核:{商机:0,订单:0},漏斗:项目漏斗of([{phase:'线索',result:null}]),按人:[],线索节点:[],线索转商机:0};
    const 行=['逾期','今天','之后'].map((组,i)=>({key:'task:'+i,kind:'task',id:String(i),时间:null,明确钟点:true,内容:'跟进',customerId:'c'+i,customerName:'客户',projectName:null,ownerId:'u1',ownerName:'负责人',组,去:'/projects/p'+i}));
    window.__画=(页签,带选人)=>{window.__sp='tab='+页签;flushSync(()=>root.render(<ConfigProvider locale={zhCN} theme={themeConfig}><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}} timeZone={null}>
      <DataShell view="现在" 项目 页签={页签} 选人={带选人?{选项:[{value:'u1',label:'负责人'}],当前:'',我:'u1'}:undefined}>
        {页签==='data'?<ProjectNowView 数={数} 本位币="CNY" 单人={false}/>:<BoardTodos 数={{计数:{overdue:1,today:1,week:1,all:3},总数:3,页:1,行}} 看板={{计数:{overdue:1,today:1,week:1,all:3},列:{overdue:{行:[行[0]],总数:1},today:{行:[行[1]],总数:1},later:{行:[行[2]],总数:1}}}} 卡="all" 只看自己={false} 看全员={true}/>}
      </DataShell></BusinessProvider></App></ConfigProvider>))};
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(width: number, 页签: "todo" | "data", 带选人: boolean): Promise<Page> {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  page.setDefaultTimeout(5000);
  await page.route("http://ui1226.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<!doctype html><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><div id='root' style='padding:0 12px'></div>" }));
  await page.goto("http://ui1226.test/overview");
  await page.addStyleTag({ content: 读全局样式() });
  await page.addStyleTag({ path: path.resolve("src/packs/board/ui/overview/review-cards.css") });
  await page.addScriptTag({ content: bundle });
  await page.evaluate(([a, b]) => (window as unknown as { __画: (x: string, y: boolean) => void }).__画(a as string, b as boolean), [页签, 带选人] as const);
  await page.locator(".data-shell-tabs .ant-tabs-tab").first().waitFor();
  return page;
}
const 框 = async (page: Page, 选: string) => (await page.locator(选).first().boundingBox())!;
const 中线 = (b: { y: number; height: number }) => b.y + b.height / 2;

it("页签胶囊和标题中线对齐；390 四个页签完整一行，时间胶囊在下面", async () => {
  for (const 宽 of [1440, 390]) for (const 页签 of ["todo", "data"] as const) for (const 带选人 of [true, false]) {
    const page = await 开(宽, 页签, 带选人);
    try {
      const 场 = `${宽} ${页签} ${带选人}`;
      const 题 = await 框(page, ".page-head h1"), 条 = await 框(page, ".data-shell-tabs .ant-tabs-nav-list");
      expect(Math.abs(中线(题) - 中线(条)), 场).toBeLessThanOrEqual(1);
      const 露 = await page.locator(".data-shell-tabs .ant-tabs-nav-wrap").evaluate((e) => e.clientWidth - e.querySelector<HTMLElement>(".ant-tabs-nav-list")!.offsetWidth);
      expect(露, 场).toBeGreaterThanOrEqual(0);
      if (宽 === 390 && 页签 === "data") expect((await 框(page, ".data-shell-head-r .data-shell-bar")).y, 场).toBeGreaterThanOrEqual(条.y + 条.height);
    } finally { await page.close(); }
  }
}, 60_000);

it("外币说明不铺底，字和小标题左对齐", async () => {
  for (const 宽 of [1440, 390]) {
    const page = await 开(宽, "data", true);
    try {
      const 样 = await page.locator(".rb-note-pill").evaluate((e) => { const c = getComputedStyle(e); return { 底: c.backgroundColor, 字左: e.getBoundingClientRect().left + parseFloat(c.paddingLeft), 父左: e.parentElement!.getBoundingClientRect().left + parseFloat(getComputedStyle(e.parentElement!).paddingLeft) }; });
      expect(样.底).toBe("rgba(0, 0, 0, 0)");
      expect(Math.abs(样.字左 - 样.父左)).toBeLessThanOrEqual(1);
    } finally { await page.close(); }
  }
});

it("任务看板列头圆点和块标题左边缘对齐", async () => {
  for (const 宽 of [1440, 390]) {
    const page = await 开(宽, "todo", true);
    try {
      const 题 = await 框(page, ".btodo-head .section-title"), 点 = await 框(page, ".btodo-col-dot");
      expect(Math.abs(题.x - 点.x), `${宽}`).toBeLessThanOrEqual(1);
    } finally { await page.close(); }
  }
});
