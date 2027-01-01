// 依据：用户 12-25 一轮审看（跟进计划换公用清单件）：组头是 Section 的 h2；没逾期时和别的组头同色（不红）。
/**
 * T-1108 复盘和渠道看着不统一的几处：
 *  1. 渠道看板转化漏斗三条都从左边起；2. 线索瀑布 / 各进程的项目 / 公海里还有 带千分位，瀑布条尾的数不压条；
 *  3. 按负责人表头「逾期任务 / 超时未跟」一行；4. 换页签点下去就选中、内容区出局部占位；5. 跟进计划 0 条逾期不标红。
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 读全局样式 } from "./css-read";
import { 补全动作桩 } from "./helpers/action-stubs";

let browser: Browser, bundle: string;
const 时钟 = 1_700_000_000_000;
const plugin: Plugin = { name: "review-look", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/link$/, "import React from 'react';export default function L({href,prefetch,scroll,...p}){return <a href={href} {...p}/>}");
  // push 走 window.__push：页面用它让 transition 挂起，同真 Next 等服务端那一屏
  stub(/^next\/navigation$/, "const r={push(u){window.__push&&window.__push(u)},replace(u){window.__push&&window.__push(u)},refresh(){},prefetch(){}};export const useRouter=()=>r;export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);");
  stub(/(^|\/)demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
  stub(/follow-method-actions$/, 补全动作桩("src/actions/follow-method-actions.ts", "export const 沟通方式选项=async()=>null;export const 发起主体选项=async()=>null;export const 我常用的沟通方式=async()=>null;", "async()=>null"));
  stub(/customer-detail-actions$|follow-pick-actions$|(customers\/\[id\]\/|^\.\/)actions$|actions\/task-actions$/, "export const toggleTask=async()=>({ok:true}),completePlan=toggleTask,deletePlan=toggleTask,deleteTask=toggleTask,saveFollowUp=toggleTask,撤销记一笔=toggleTask,沟通可选项目=async()=>({ok:true,项目们:null,能建项目:true});");
  stub(/components\/customer\/(PlanForm|TaskForm)$/, "export default function C(){return null}");
  b.onLoad({ filter: /.*/, namespace: "stub" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React, {useState, use} from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import * as echarts from 'echarts/core';
    import {themeConfig} from '@/lib/theme';import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import ChannelDash from '@/packs/channels/ui/ChannelDash';
    import DataShell from '@/packs/board/ui/overview/DataShell';
    import {ProjectNowView} from '@/packs/board/ui/overview/ProjectStatsView';
    import {项目漏斗of} from '@/packs/board/ui/overview/funnel';
    import PlansView from '@/app/(app)/follow-ups/plans/PlansView';
    window.__echarts=echarts;
    const 渠道=()=>{
      const 份={线索:2000,已判定:500,有效:100,商机:300,订单:3,成交:[],投入:[],起线索:2000,起有效:100,起转商机:300,起有效转商机:300};
      const 渠道们=[{id:'c0',name:'渠道甲',attr:null,channelOwnerName:'—',投入数:1,mainId:'m1',platform:null}];
      const 底={c0:份};
      return <ChannelDash 渠道们={渠道们} 底数={{本月:底,本季:底,全部:底}} 主渠道们={[{id:'m1',name:'主一',allowSub:true,selfDev:false,category:null,active:true,sort:0}]} 按主看={false} 筛了负责人={false} 能录={false} 看详情={()=>{}}/>;
    };
    const 节点=['潜客培育','后售培育','线索验证','线索推进'];
    const 现在={
      阶段:[{phase:'线索',count:21587,amount:0},{phase:'商机',count:1234,amount:100},{phase:'订单',count:3,amount:100}],
      节点:节点.map((node,i)=>({phase:'线索',node,count:[8678,1,3,12000][i],amount:0})),
      流失拆出:{项目合并:1,重复线索:0},结局:[{result:'线索流失',count:4321},{result:'异常状态',count:1}],
      公海:9545,外币:0,待核:{商机:0,订单:0},
      漏斗:项目漏斗of([{phase:'线索',result:null}]),
      按人:[{id:'u1',name:'员工甲',线索:8678,商机:1234,订单:2,待认领:1500,商机金额:100,订单金额:100}],
      线索节点:节点.map((node,i)=>({node,count:[8678,1,3,12000][i],流失:[2,1,1,900][i],判无效:1,项目合并:i===1?1:0,重复线索:0,退回公海:1})),
      线索转商机:2,
    };
    const 复盘=()=><ProjectNowView 异常数={{逾期:{u1:4321},超时:{u1:5}}} 数={现在} 本位币="CNY" 单人={false}/>;
    const 壳=()=><DataShell view="现在" 项目 页签="todo" 选人={{选项:[{value:'u1',label:'员工甲'}],当前:'',我:'u1'}}><div id="old">任务清单</div></DataShell>;
    const 日=(d)=>new Date(${时钟}+d*86400000).toISOString();
    const 计划=(天)=><PlansView meId="me" 公海事项锁={true} 我是系统管理员={false} 全员={false} 预选客户={null} 直接新建={false} plans={[]} tasks={[]} done={[]}
      项目下一步={[{key:'project:1',id:'1',项目名:'项目一',下一步:'跟进',时间:日(天).slice(0,10),有效时刻:日(天),ownerId:'me',ownerName:'我'}]} 进不了的客户={[]} 改不了的客户={[]} />;
    function 挂起({children}){const [p,setP]=useState(null);window.__push=()=>setP(new Promise(()=>{}));if(p)use(p);return children;}
    const 页={channel:渠道,review:复盘,shell:壳,late:()=>计划(-3),calm:()=>计划(3)};
    window.__画=(k)=>{const P=页[k];createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN} theme={themeConfig}><App><BusinessProvider value={DEFAULT_BUSINESS} timeZone={null}>
      <React.Suspense fallback="整页占位"><挂起><P/></挂起></React.Suspense></BusinessProvider></App></ConfigProvider>);};
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(k: string, width = 1440): Promise<Page> {
  const page = await browser.newPage({ viewport: { width, height: 1000 } }); page.setDefaultTimeout(5000);
  await page.clock.setFixedTime(new Date(时钟));
  await page.route("http://rl.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><div id='root' style='padding:0 24px'></div>" }));
  await page.goto("http://rl.test/overview");
  await page.addStyleTag({ content: 读全局样式() });
  await page.addScriptTag({ content: bundle });
  await page.evaluate((x) => (window as unknown as { __画: (v: string) => void }).__画(x), k);
  await page.locator("#root > *").first().waitFor();
  return page;
}

it("渠道转化漏斗：三条都从灰轨左边起，数小的也看得见", async () => {
  for (const 宽 of [1366, 390]) {
    const page = await 开("channel", 宽);
    try {
      await page.locator(".chan-dash-fun").waitFor();
      const 条 = await page.locator(".chan-dash-fun-bar").evaluateAll((es) => es.map((e) => {
        const b = e.getBoundingClientRect(), t = e.parentElement!.getBoundingClientRect();
        return { 左差: Math.round(b.left - t.left), 宽: Math.round(b.width) };
      }));
      expect(条.map((x) => x.左差), `${宽}`).toEqual([0, 0, 0]);
      expect(Math.min(...条.map((x) => x.宽)), `${宽}`).toBeGreaterThanOrEqual(4);
    } finally { await page.close(); }
  }
});

/** 画布里的字和实心柱（echarts 画的，DOM 量不到） */
const 画布 = (page: Page) => page.evaluate(() => {
  const e = (window as unknown as { __echarts: typeof import("echarts/core") }).__echarts;
  return [...document.querySelectorAll<HTMLElement>("[_echarts_instance_]")].map((dom) => {
    type 框 = { x: number; y: number; width: number; height: number; applyTransform(m: unknown): void; clone(): 框 };
    type 元 = { type: string; style: { text?: unknown; fill?: string }; transform?: unknown; getBoundingRect(): 框; ignore?: boolean; invisible?: boolean };
    const 们 = (e.getInstanceByDom(dom)!.getZr().storage.getDisplayList(true) as unknown as 元[]).filter((x) => !x.ignore && !x.invisible);
    const 位 = (x: 元) => { const r = x.getBoundingRect().clone(); if (x.transform) r.applyTransform(x.transform); return { x: r.x, y: r.y, w: r.width, h: r.height }; };
    return {
      宽: dom.clientWidth,
      字: 们.filter((x) => x.type === "tspan").map((x) => ({ t: String(x.style.text), ...位(x) })),
      柱: 们.filter((x) => x.type === "rect" && x.style.fill && x.style.fill !== "transparent").map(位).filter((r) => r.h > 11 && r.w > 0),
    };
  });
});

it("复盘：瀑布、各进程的项目、公海、按负责人表都带千分位；行尾的数不压条、不出卡片", async () => {
  for (const 宽 of [1366, 390]) {
    const page = await 开("review", 宽);
    try {
      await page.locator(".wf-row").first().waitFor();
      await page.waitForTimeout(600);
      const 行们 = await page.locator(".wf-row").evaluateAll((rs) => rs.map((r) => {
        const n = r.querySelector(".wf-n")!.getBoundingClientRect();
        return { 字: r.querySelector(".wf-n")!.textContent!, 压: [...r.querySelectorAll("rect")].some((x) => x.getBoundingClientRect().right > n.left + 0.5), 出: n.right > r.getBoundingClientRect().right + 1 };
      }));
      const 全字 = 行们.map((x) => x.字);
      for (const t of ["8,678", "12,000"]) expect(全字, `${宽}`).toContain(t);
      expect(全字.filter((t) => /^\d{4,}$/.test(t)), `${宽}`).toEqual([]);
      expect(行们.filter((x) => x.压 || x.出), `${宽}`).toEqual([]);
      const 页面字 = await page.locator("#root").innerText();
      expect(页面字).toContain("公海里还有 9,545 个");
      expect(页面字).toContain("线索流失 4,320");
      for (const t of ["8,678", "1,234", "1,500", "4,321"]) expect(await page.locator(".ant-table-tbody").innerText()).toContain(t);
    } finally { await page.close(); }
  }
});

it("按负责人表头「逾期任务 / 超时未跟」一行（1440 带左栏、以及卡片窄到表格横滚时）", async () => {
  for (const 宽 of [1440, 700]) {
    const page = await 开("review", 宽);
    try {
      if (宽 === 1440) await page.locator("#root").evaluate((e) => { e.style.width = "1220px"; e.style.boxSizing = "border-box"; });
      const 行数 = await page.locator(".ant-table-thead th").filter({ hasText: /逾期任务|超时未跟/ }).evaluateAll((ths) => ths.map((th) => {
        const walker = document.createTreeWalker(th, NodeFilter.SHOW_TEXT);
        const tops = new Set<number>();
        for (let n = walker.nextNode(); n; n = walker.nextNode()) { const r = document.createRange(); r.selectNodeContents(n); for (const x of r.getClientRects()) tops.add(Math.round(x.top)); }
        return tops.size;
      }));
      expect(行数, `${宽}`).toEqual([1, 1]);
    } finally { await page.close(); }
  }
});

it("换页签：点下去页签立刻选中、内容区出局部占位；换人只变淡、旧内容留着", async () => {
  const page = await 开("shell");
  try {
    await page.getByRole("tab", { name: "数据" }).click();
    expect(await page.getByRole("tab", { name: "数据" }).getAttribute("aria-selected")).toBe("true");
    await page.locator(".data-shell-body .skel").waitFor();
    expect(await page.locator("#old").count()).toBe(0);
    expect(await page.getByRole("tab", { name: "沟通" }).isVisible()).toBe(true);
  } finally { await page.close(); }
  const 换人 = await 开("shell");
  try {
    await 换人.locator(".data-shell-scope").getByText("我的").click();
    await 换人.locator(".data-shell-pending").waitFor();
    expect(await 换人.locator("#old").isVisible()).toBe(true);
    expect(await 换人.locator(".data-shell-body .skel").count()).toBe(0);
  } finally { await 换人.close(); }
});

it("跟进计划：0 条逾期时「逾期」是次要灰，有逾期才红", async () => {
  const 色 = async (k: string) => {
    const page = await 开(k);
    try {
      await page.locator(".kit-row").first().waitFor();
      return await page.evaluate(() => {
        const 量 = (v: string) => { const s = document.createElement("span"); s.style.color = `var(${v})`; document.body.append(s); const c = getComputedStyle(s).color; s.remove(); return c; };
        const 题 = (名: string) => getComputedStyle(document.querySelector(`[data-testid="plans-g-${名}"] h2`)!).color;
        return { 题: 题("逾期"), 今天题: 题("今天"), 红: 量("--danger-text") };
      });
    } finally { await page.close(); }
  };
  const 有 = await 色("late"); expect(有.题).toBe(有.红);
  const 无 = await 色("calm"); expect(无.题).toBe(无.今天题); expect(无.题).not.toBe(无.红);
});
