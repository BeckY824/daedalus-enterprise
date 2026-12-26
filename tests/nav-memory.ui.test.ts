/**
 * 左栏每一项记住上次停在哪（T-0903）：真浏览器 + 真 AppShell，路由换成只改 history 的假路由，页面是几张假页。
 * 看的是人点来点去之后停在哪、亮哪一项、滚到哪；真页面自己的筛选、展开见各页的用例和 e2e-ent/list-return.spec.ts
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser;
let 包 = "";
const 路由 = `import {useSyncExternalStore as u} from 'react';
  const 听=new Set();const 发=()=>听.forEach(f=>f());window.addEventListener('popstate',()=>setTimeout(发,0));
  const 订=(f)=>{听.add(f);return()=>听.delete(f)};window.__走=[];
  const 去=(法)=>(h)=>{window.__走.push(h);if(window.__挂起)return;history[法](null,'',h);window.scrollTo(0,0);发();};
  const r={push:去('pushState'),replace:去('replaceState'),refresh(){},prefetch(h){(window.__热??=[]).push(h)}};window.__去=r.push;
  export const useRouter=()=>r;export const usePathname=()=>u(订,()=>location.pathname);
  const 查=()=>u(订,()=>location.search);export const useSearchParams=()=>new URLSearchParams(查());`;
const 插件: Plugin = { name: "nav-memory", setup(b) {
  b.onResolve({ filter: /^next\/(navigation|link)$/ }, (a) => ({ path: a.path, namespace: "fixture" }));
  b.onResolve({ filter: /(^|\/)(WhatsNew|UpdateRow|FeedbackButton|AiCost|RailResizer|AwaitAssignTodo|RecordView|ProjectDetail|NoticeBell|AiDock|MobileNoteSheet)$/ }, (a) => ({ path: a.path, namespace: "empty-child" }));
  b.onLoad({ filter: /.*/, namespace: "empty-child" }, () => ({ contents: "export default function Empty(){return null} export function AiMeterBar(){return null}" }));
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ resolveDir: process.cwd(), loader: "jsx", contents: a.path === "next/link"
    ? `import React from 'react';import {useRouter} from 'next/navigation';export const useLinkStatus=()=>({pending:false});export default function Link({href,onClick,prefetch,replace,scroll,children,...p}){const r=useRouter();return <a {...p} href={href} onClick={e=>{onClick?.(e);if(!e.defaultPrevented){e.preventDefault();r.push(href)}}}>{children}</a>}`
    : 路由 }));
} };

beforeAll(async () => {
  const r = await build({ bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, logLevel: "silent", plugins: [插件], stdin: { loader: "tsx", resolveDir: process.cwd(), contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';import Link from 'next/link';
    import {usePathname,useSearchParams} from 'next/navigation';
    import MotionTheme from '@/components/MotionTheme';import LandingNote from '@/components/LandingNote';import NavGone from '@/components/NavGone';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';import Shell from '@/components/AppShell';import * as 记 from '@/lib/list-return';import {useNavGo} from '@/lib/nav-pending';import {useListKeep} from '@/lib/list-keep';
    const 长=(n)=>Array.from({length:n},(_,i)=><p key={i} style={{height:40,margin:0}}>第{i}行</p>);
    // 写法照 ProjectDetail 的沟通搜索词
    function 搜项目({pid}){const [q,sq]=useListKeep('list-keep:proj:'+pid+':q','','page');return <input aria-label="搜沟通" value={q} onChange={e=>sq(e.target.value)}/>}
    function 页(){const p=usePathname();const q=useSearchParams();const 跳=useNavGo();
      // 设置页拦离开的写法照 SettingsView（真的那份在 ent-settings-leave-dirty.ui.test.ts）
      if(p==='/settings'&&window.__脏) return <div><h1>设置</h1><button onClick={()=>{const 拦=(e)=>{const a=e.target.closest?.('a[href]');if(!a)return;const u=new URL(a.href);e.preventDefault();e.stopPropagation();window.__待去=u.pathname+u.search;记.拦左栏?.(a);document.removeEventListener('click',拦,true)};document.addEventListener('click',拦,true)}}>弄脏</button><button onClick={()=>{记.补左栏去?.(window.__待去);跳.push(window.__待去)}}>放弃并离开</button></div>;
      const 单=/^\\/customers\\/([^/]+)$/.exec(p);
      if(单&&(window.__没了||[]).includes(单[1])) return <NavGone><h1>没有找到这条记录</h1></NavGone>;
      if(单) return <div className="rec-page" key={单[1]}><h1>客户 {单[1]} {q.get('project')}</h1>{q.get('do')&&<b>弹窗</b>}<搜项目 key={q.get('project')} pid={q.get('project')}/><div className="rec" id="栏" style={{height:300,overflowY:'auto'}}>{长(window.__短?50:80)}</div></div>;
      return <div key={p}>{p==='/customers'&&<LandingNote 路径={p}/>}<h1>页 {p}{'?'+q}</h1>
        {['a','b','gone'].map(x=><Link key={x} href={'/customers/'+x+'?project=p'+x}>开{x}</Link>)}<Link href="/customers/a?project=pa&do=followup&landed=1">开a记跟进</Link>
        <button onClick={()=>跳.push('/customers/a?project=pa')}>行a</button><button onClick={()=>history.replaceState(history.state,'',p+'?view=季')}>换档</button>
        <table><tbody>{Array.from({length:60},(_,i)=><tr key={i} className="ant-table-row" style={{height:40}}><td>{i}</td></tr>)}</tbody></table></div>;}
    function 根(){const [人,set人]=React.useState('甲');window.__换人=set人;
      return <MotionTheme><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}>
        <Shell key={人} user={{id:人,name:人,email:'qa@example.test',role:'ADMIN',title:''}} workspace={{name:'工作区'}} desktop={false} 反馈去向="none" 预热={window.__预热?.split(',')??[]}
          企业版项目={!window.__非企业项目} 企业版 手机底栏 有开票入口 有教练台入口 有能力矩阵入口 有话术库入口 pane={null} ai={null} 要跟={{逾期:0,今天:0}} 项目收藏={[{id:'pf',name:'收藏项目',去:'/customers/c?project=pc'}]}
          全局搜索={async()=>({客户:[],项目:[],联系人:[]})}><页/></Shell></BusinessProvider></App></MotionTheme>;}
    createRoot(document.getElementById('root')).render(<根/>);` } });
  包 = r.outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(址: string, 宽 = 1280, 非企业项目 = false) {
  const page = await (await browser.newContext({ viewport: { width: 宽, height: 800 }, reducedMotion: "reduce" })).newPage();
  page.setDefaultTimeout(5000);
  await page.route("http://ent.test/**", (r) => r.fulfill({ contentType: "text/html; charset=utf-8", body: "<!doctype html><div id='root'></div>" }));
  await page.goto(`http://ent.test${址}`);
  if (非企业项目) await page.evaluate(() => { (window as unknown as { __非企业项目: boolean }).__非企业项目 = true; });
  await 挂(page);
  return page;
}
async function 挂(page: Page) {
  await page.addStyleTag({ content: 读全局样式() });
  await page.addScriptTag({ content: 包 });
  await page.locator("h1").waitFor();
}
const 在 = (page: Page) => page.evaluate(() => decodeURIComponent(location.pathname + location.search));
const 栏 = (page: Page, 名: string) => page.getByRole("navigation", { name: "主导航" }).getByRole("link", { name: 名, exact: true });
const 点 = (page: Page, 名: string) => 栏(page, 名).click();
const 亮 = (page: Page) => page.locator(".rail .rail-item.on b").allInnerTexts();
const 正文点 = (page: Page, 名: string) => page.getByRole("main").getByRole("link", { name: 名, exact: true }).click();
const 滚 = async (page: Page, y: number) => { await page.evaluate((y) => window.scrollTo(0, y), y); await page.waitForTimeout(250); };
const 窗 = (page: Page) => page.evaluate(() => Math.round(window.scrollY));

it("客户详情 → 首页 → 客户：同一位、同一个项目页签、栏里滚到的位置；再点一次回列表，筛选和滚动都在", async () => {
  const page = await 开("/customers?keyword=x&page=2");
  await 滚(page, 500);
  await page.getByRole("link", { name: "开a", exact: true }).evaluate((e) => (e as HTMLElement).click());
  expect(await 在(page)).toBe("/customers/a?project=pa");
  const 栏里 = await page.evaluate(() => { const e = document.getElementById("栏")!; e.scrollTop = 420; return e.scrollTop; });
  expect(栏里).toBeGreaterThan(200);
  await page.waitForTimeout(250);
  await 点(page, "首页");
  expect(await 亮(page)).toEqual(["首页"]);
  await 点(page, "客户");
  expect(await 在(page)).toBe("/customers/a?project=pa");
  await expect.poll(() => page.evaluate(() => document.getElementById("栏")!.scrollTop)).toBe(栏里);
  await 点(page, "客户");
  expect(await 在(page)).toBe("/customers?keyword=x&page=2");
  await expect.poll(() => 窗(page)).toBe(500);
  await 点(page, "客户");
  expect(await 在(page)).toBe("/customers");
  await page.context().close();
}, 30_000);

it("公海点进去的归公海、亮公海，和客户那一项互不覆盖；同一位客户也分得开", async () => {
  const page = await 开("/customers");
  await 正文点(page, "开a");
  await 点(page, "公海");
  await 正文点(page, "开b");
  expect(await 亮(page)).toEqual(["公海"]);
  await 点(page, "首页");
  await 点(page, "公海");
  expect(await 在(page)).toBe("/customers/b?project=pb");
  expect(await 亮(page)).toEqual(["公海"]);
  await 点(page, "客户");
  expect(await 在(page)).toBe("/customers/a?project=pa");
  expect(await 亮(page)).toEqual(["客户"]);
  await 点(page, "公海");
  // 刷新还认得归公海
  await page.reload();
  await 挂(page);
  await expect.poll(() => 亮(page)).toEqual(["公海"]);
  await 点(page, "公海");
  expect(await 在(page)).toBe("/pool");
  await page.context().close();
}, 30_000);

it("左栏其余每一项：筛选和滚动回得来，点进去的记录归它、再点回它的最外层", async () => {
  const page = await 开("/dashboard");
  for (const [名, 根] of [["复盘", "/overview"], ["渠道", "/channels"], ["公海", "/pool"], ["开票", "/invoicing"], ["教练台", "/coach-desk"], ["能力矩阵", "/skill-score"], ["话术库", "/script-library"]] as const) {
    await 点(page, 名);
    expect(await 在(page), 名).toBe(根);
    // 渠道看板换档就是这样改地址栏的：路由不知道
    await page.getByRole("button", { name: "换档" }).click();
    await 滚(page, 600);
    await 点(page, "首页");
    await 点(page, 名);
    expect(await 在(page), 名).toBe(`${根}?view=季`);
    await expect.poll(() => 窗(page), { message: 名 }).toBe(600);
    await page.getByRole("link", { name: "开a", exact: true }).evaluate((e) => (e as HTMLElement).click());
    expect(await 亮(page)).toEqual([名]);
    await 点(page, "首页");
    await 点(page, 名);
    expect(await 在(page), 名).toBe("/customers/a?project=pa");
    await 点(page, 名);
    expect(await 在(page), 名).toBe(`${根}?view=季`);
  }
  await page.evaluate(() => (window as unknown as { __去: (h: string) => void }).__去("/settings?tab=ai"));
  await 点(page, "首页");
  await 点(page, "设置");
  expect(await 在(page)).toBe("/settings?tab=ai");
  await page.context().close();
}, 90_000);

it("那位看不到了：回这一项的列表、说一句、忘掉，不来回跳；链接直接打开的照旧看见说明页", async () => {
  const page = await 开("/pool?tab=project");
  await 正文点(page, "开b");
  await 点(page, "首页");
  await page.evaluate(() => { Object.assign(window, { __没了: ["b", "gone"], __走: [] }); });
  await 点(page, "公海");
  await expect.poll(() => 在(page)).toBe("/pool?tab=project");
  expect(await page.getByRole("status").filter({ hasText: "刚才那位客户现在看不到了" }).count()).toBe(1);
  expect(await page.evaluate(() => (window as unknown as { __走: string[] }).__走)).toEqual(["/customers/b?project=pb", "/pool?tab=project"]);
  await 点(page, "首页");
  await 点(page, "公海");
  expect(await 在(page)).toBe("/pool?tab=project");
  expect(await page.getByText("现在看不到了").count()).toBe(0);
  await 正文点(page, "开gone");
  await page.getByText("没有找到这条记录").waitFor();
  await 点(page, "首页");
  // 说明页本身不记成「上次」：点回来直接是列表，不先撞一下再送回
  expect(await 栏(page, "公海").getAttribute("href")).toBe("/pool?tab=project");
  await page.context().close();
}, 30_000);

it("一次性参数不重放；收藏点进来算客户；换人不串", async () => {
  // E-1613：企业版项目模式左栏不再出收藏区
  const 企 = await 开("/customers");
  expect(await 企.getByRole("navigation", { name: "主导航" }).getByRole("link", { name: "收藏项目", exact: true }).count()).toBe(0);
  await 企.context().close();
  const page = await 开("/customers", 1280, true);
  await 正文点(page, "开a记跟进");
  expect(await page.getByText("弹窗").count()).toBe(1);
  await 点(page, "首页");
  await 点(page, "客户");
  expect(await 在(page)).toBe("/customers/a?project=pa");
  expect(await page.getByText("弹窗").count()).toBe(0);
  await 点(page, "首页"); // 非项目模式左栏没有「公海」，从首页点收藏
  // T-0553 起左栏只剩项目收藏（点了直达客户页；E-1613 起只有非项目模式还有）：从收藏进去照样算「客户」这一项，记住的也是它
  await 点(page, "收藏项目");
  expect(await 在(page)).toBe("/customers/c?project=pc");
  expect(await 亮(page)).toEqual(["客户"]);
  await 点(page, "首页");
  expect(await 在(page)).toBe("/dashboard");
  await expect.poll(() => 栏(page, "客户").getAttribute("href")).toBe("/customers/c?project=pc");
  await page.evaluate(() => (window as unknown as { __换人: (v: string) => void }).__换人("乙"));
  await expect.poll(() => 栏(page, "客户").getAttribute("href")).toBe("/customers");
  await page.context().close();
}, 30_000);

it("手机底栏同一套：客户、待办各回各的上次", async () => {
  const page = await 开("/customers", 390);
  const 底 = (名: string) => page.getByRole("navigation", { name: "底部导航" }).getByRole("link", { name: 名, exact: true }).click();
  await 正文点(page, "开a");
  await 底("待办");
  await 正文点(page, "开b");
  expect(await page.locator(".m-bottom-tab.on").allInnerTexts()).toEqual(["待办"]);
  await 底("首页");
  await 底("客户");
  expect(await 在(page)).toBe("/customers/a?project=pa");
  await 底("待办");
  expect(await 在(page)).toBe("/customers/b?project=pb");
  await 底("待办");
  expect(await 在(page)).toBe("/follow-ups/plans");
  await page.context().close();
}, 30_000);

type 窗 = { __脏?: boolean; __没了?: string[]; __挂起?: boolean; __短?: boolean; __预热?: string; __热?: string[] };
const 设 = (page: Page, v: 窗) => page.evaluate((v) => void Object.assign(window, v), v);

it("设置有没存的改动，点左栏被拦、再「放弃并离开」：归点的那一项，另一项的上次位置不动，滚动照样还原；目标没了照常送回列表", async () => {
  const page = await 开("/customers?keyword=x");
  await 设(page, { __脏: true });
  await 正文点(page, "开a");
  await 点(page, "公海");
  await 正文点(page, "开b");
  await page.evaluate(() => { document.getElementById("栏")!.scrollTop = 420; });
  await page.waitForTimeout(250);
  const 离开 = async () => {
    await 点(page, "设置");
    await page.getByRole("button", { name: "弄脏" }).click();
    await 点(page, "公海");
    expect(await 在(page)).toBe("/settings");
    await page.getByRole("button", { name: "放弃并离开" }).click();
  };
  await 离开();
  expect(await 在(page)).toBe("/customers/b?project=pb");
  expect(await 亮(page)).toEqual(["公海"]);
  expect(await 栏(page, "客户").getAttribute("href")).toBe("/customers/a?project=pa");
  await expect.poll(() => page.evaluate(() => document.getElementById("栏")!.scrollTop)).toBe(420);
  await 设(page, { __没了: ["b"] });
  await 离开();
  await expect.poll(() => 在(page)).toBe("/pool");
  expect(await page.getByText("刚才那位客户现在看不到了").count()).toBe(1);
  await page.context().close();
}, 30_000);

it("记录没了送回这一项：复盘、开票、教练台、能力矩阵、话术库也带着原来的筛选", async () => {
  for (const [名, 址] of [["复盘", "/overview?tab=block&ownerId=u1"], ["开票", "/invoicing?status=wait&page=3"], ["教练台", "/coach-desk?x=1"], ["能力矩阵", "/skill-score?m=1"], ["话术库", "/script-library?q=k&scene=s"]] as const) {
    const page = await 开(址);
    await 正文点(page, "开b");
    await 点(page, "首页");
    await 设(page, { __没了: ["b"] });
    await 点(page, 名);
    await expect.poll(() => 在(page), { message: 名 }).toBe(址);
    expect(await page.getByText("刚才那位客户现在看不到了").count(), 名).toBe(1);
    await page.context().close();
  }
}, 60_000);

it("点了左栏、新页还没出来又点正文里另一位（链接、整行跳转都试）：算眼前这一项的，不归到左栏那一项", async () => {
  for (const 点法 of ["链接", "整行"]) {
    const page = await 开("/pool");
    await 正文点(page, "开b");
    await 点(page, "客户");
    await 设(page, { __挂起: true });
    await 点(page, "公海");
    await 设(page, { __挂起: false });
    if (点法 === "链接") await 正文点(page, "开a");
    else await page.getByRole("button", { name: "行a" }).click();
    expect(await 亮(page), 点法).toEqual(["客户"]);
    expect(await 栏(page, "公海").getAttribute("href"), 点法).toBe("/customers/b?project=pb");
    await page.context().close();
  }
  // 等的时候点一下空白不算改主意
  const page = await 开("/pool");
  await 正文点(page, "开b");
  await 点(page, "客户");
  await 设(page, { __挂起: true });
  await 点(page, "公海");
  await page.locator("h1").click();
  await 设(page, { __挂起: false });
  await page.evaluate(() => (window as unknown as { __去: (h: string) => void }).__去("/customers/b?project=pb"));
  await expect.poll(() => 亮(page)).toEqual(["公海"]);
  await page.context().close();
}, 40_000);

it("内容比离开时短：滚到能到的最近处就停，不一直重试", async () => {
  const page = await 开("/customers");
  await 正文点(page, "开a");
  await page.evaluate(() => { document.getElementById("栏")!.scrollTop = 2000; });
  await page.waitForTimeout(250);
  await 点(page, "首页");
  await 设(page, { __短: true });
  await 点(page, "客户");
  await page.waitForTimeout(4000);
  // 落在能到的最底下
  expect(await page.evaluate(() => { const e = document.getElementById("栏")!; return e.scrollTop > 0 && e.scrollHeight - e.clientHeight - e.scrollTop < 2; })).toBe(true);
  // 停了以后程序自己改滚动位置不再被拉回去
  await page.evaluate(() => { document.getElementById("栏")!.scrollTop = 10; });
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => document.getElementById("栏")!.scrollTop)).toBe(10);
  await page.context().close();
}, 30_000);

it("空闲预热：记着的是一条记录就热这一项的列表，不热详情；悬停照旧取真要去的那页", async () => {
  const page = await 开("/pool?tab=project");
  await 正文点(page, "开b");
  await 点(page, "首页");
  await page.reload();
  await 设(page, { __预热: "/customers,/pool" });
  await 挂(page);
  const 热 = () => page.evaluate(() => (window as unknown as { __热?: string[] }).__热 ?? []);
  await expect.poll(async () => (await 热()).length, { timeout: 8000 }).toBe(2);
  expect(await 热()).toEqual(["/customers", "/pool?tab=project"]);
  await 栏(page, "公海").hover();
  await expect.poll(热).toContain("/customers/b?project=pb");
  await page.context().close();
}, 30_000);

it("项目里的沟通搜索词（T-0903 第二轮）：点左栏切走再回来还在；别的项目、别的账号是空的；存储里没有原词，刷新后没了", async () => {
  const page = await 开("/customers");
  const 搜 = page.getByLabel("搜沟通", { exact: true });
  const 存着 = () => page.evaluate(() => decodeURIComponent(JSON.stringify(Object.entries(sessionStorage))));
  await 正文点(page, "开a");
  await 搜.fill("编造搜索词");
  await 点(page, "公海");
  await 正文点(page, "开b");
  expect(await 搜.inputValue()).toBe("");
  await 点(page, "客户");
  expect(await 搜.inputValue()).toBe("编造搜索词");
  expect(await 存着()).not.toContain("编造搜索词");
  await page.evaluate(() => (window as unknown as { __换人: (id: string) => void }).__换人("乙"));
  await expect.poll(() => 搜.inputValue()).toBe("");
  await page.evaluate(() => (window as unknown as { __换人: (id: string) => void }).__换人("甲"));
  await expect.poll(() => 搜.inputValue()).toBe("编造搜索词");
  await page.reload();
  await 挂(page);
  expect(await 搜.inputValue()).toBe("");
  await page.context().close();
}, 30_000);
