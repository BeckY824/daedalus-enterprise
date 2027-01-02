/**
 * 从消息点出去再回来：回到刚才那处（components/messages-place.ts、lib/record-from.ts）。
 * 挂真的 消息页、铃铛、外壳上的 ListMemory、详情页的返回链接、公用页头；路由用浏览器 history 打桩（换页 = 整棵页面换掉），服务端动作打桩。
 */
import { 读全局样式, 读样式文件 } from "./css-read";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";

let browser: Browser; let bundle: string;
const 路由桩 = `
  import React from 'react';
  const 听=new Set(); const 叫=()=>听.forEach(f=>f());
  // 照真 Next：后退走过渡更新，页面等 popstate 的监听（含外壳记后退那个）全跑完才换
  // 照真 Next：带 __NA 的 replaceState（本页写网址时原样传回 history.state）不通知 useSearchParams；后退还原进那一页时的查询串
  const 原换=history.replaceState.bind(history);
  let 查=location.search, 进页址=location.href;
  history.replaceState=(d,u,url)=>{原换(d,u,url);if(!d?.__NA){查=location.search;queueMicrotask(叫)}};
  addEventListener('popstate',()=>{查=history.state?.查??location.search;进页址=location.href;setTimeout(叫)});
  export const 走=(u)=>{const 到=new URL(u,location.href);history.pushState({__NA:true,查:到.search},'',u);查=到.search;进页址=到.href;scrollTo(0,0);叫()};
  const 订=(f)=>(听.add(f),()=>听.delete(f));
  const 器={push:走,replace:走,refresh(){原换(history.state,'',进页址)},prefetch(){},back(){history.back()}};
  export const useRouter=()=>器;
  export const notFound=()=>{throw new Error('notFound')};
  export const usePathname=()=>React.useSyncExternalStore(订,()=>location.pathname);
  export const useSearchParams=()=>new URLSearchParams(React.useSyncExternalStore(订,()=>查));
`;
const plugin: Plugin = { name: "messages-return", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/navigation$/, 路由桩);
  // 发货待办挂真的页面组件，只桩掉它读服务端的几处
  const 发货桩: [RegExp, string][] = [
    [/lib\/auth$/, "export const 岗位登录人=async()=>null;export const requireUser=async()=>({id:'me'});"],
    [/biz-core\/org$/, "export const 权限组织=async()=>({});"],
    [/enterprise\/finance-people$/, "export const 能办=()=>true;export const 能看发货待办=()=>true;"],
    [/finance-board\/switch$/, "export const 财务板块开着=()=>true;"],
    [/^@\/packs\/finance\/lib\/board\/shipment-read$/, "export const 岗位发货单们=async()=>[];"],
    [/^@\/packs\/finance\/lib\/board\/stop-notice$/, "export const 我的停下通知=async()=>[];"],
    [/^\.\/StopNotices$|^@\/packs\/finance\/ui\/shipping\/StopNotices$/, "export default function StopNotices(){return null}"],
    [/^\.\/ShipList$|^@\/packs\/finance\/ui\/shipping\/ShipList$/, "export default function ShipList(){return <div style={{height:2400}}>内容</div>}"],
    [/biz-core\/status-dict-read$/, "export const 页面状态选项=async()=>[];"],
  ];
  for (const [filter, code] of 发货桩) b.onResolve({ filter }, (a) => (/shipping[\\/]page\.tsx$/.test(a.importer) ? { path: a.path, namespace: "stub", pluginData: code } : undefined));
  stub(/^next\/link$/, "import React from 'react';import {走} from 'next/navigation';export default React.forwardRef(function L({prefetch,href,onClick,...p},r){return <a ref={r} {...p} href={href} onClick={(e)=>{onClick?.(e);e.preventDefault();走(href)}}/>});export const useLinkStatus=()=>({pending:false});");
  stub(/notice-actions$/, 补全动作桩("src/actions/notice-actions.ts", `
    import { 消息类别们, 通知类别 } from '@/lib/enterprise/notice-category';
    const 现况of=(r)=>window.__办[r.id]??{态:r.放弃项目?'要办':'只看'};
    export const 读消息页=async(问={})=>{
      await new Promise(f=>setTimeout(f,60));
      if(window.__卡&&问.页数>1) await window.__卡;
      if(window.__读坏===true||window.__读坏===问.看) throw new Error('读不出');
      window.__行=window.__行.map(r=>!r.read&&window.__办[r.id]?.态==='已办'&&!window.__没判成?{...r,read:true}:r);
      const 全=window.__行.map(r=>({...r}));
      const 现况=window.__没判成?{}:Object.fromEntries(全.map(r=>[r.id,现况of(r)]));
      const 要办=全.filter(r=>现况[r.id]?.态==='要办');
      const 看=['要处理','未读','全部',...消息类别们].find(x=>x===问.看)||(要办.length?'要处理':'全部');
      const 条=30*Math.max(1,问.页数||1);
      const 类=消息类别们.find(c=>c===看);
      let 们=看==='要处理'?[]:全.filter(r=>(!类||通知类别(r.kind)===类)&&(看!=='未读'||!r.read));
      if(问.之后) 们=们.slice(们.findIndex(r=>r.id===问.之后)+1);
      const 数=[];for(const r of 全){let n=数.find(x=>x.kind===r.kind);if(!n)数.push(n={kind:r.kind,总:0,未读:0});n.总++;if(!r.read)n.未读++;}
      return {看,...(问.记着?{没了:问.记着.filter(x=>!全.some(r=>r.id===x))}:{}),行们:们.slice(0,条),要办,现况,还有:们.length>条,数,...(window.__没判成?{没判成:true}:{})};
    };
    export const 不再提醒点评进展=async(p)=>{window.__行=window.__行.map(r=>r.静音项目===p?{...r,read:true}:r);return {ok:true}};
    export const 读通知动静=async()=>({未读:window.__行.filter(r=>!r.read).length,最新:0});
    export const 全部标已读=async()=>{window.__行=window.__行.map(r=>({...r,read:true}));return 0};
    export const 读未读通知数=async()=>0;
    export const 标已读=async(id)=>{window.__行=window.__行.map(r=>r.id===id?{...r,read:true}:r);return 0};
  `));
  stub(/giveup-actions$/, 补全动作桩("src/actions/giveup-actions.ts", "export const 放弃线索Action=async()=>({ok:true,接手人:'乙'});"));
  b.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React,{useEffect,useState} from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import {usePathname,useSearchParams,useRouter,走} from 'next/navigation';
    import Link from 'next/link';
    import AntdConfig from '@/components/AntdConfig';
    import NoticeBell from '@/components/NoticeBell';
    import BackToList from '@/components/BackToList';
    import PageBack from '@/components/PageBack';
    import { PageHead } from '@/components/ui';
    import { ListMemory } from '@/components/ListReturn';
    import { 记左栏去 } from '@/lib/list-return';
    import MessagesView from '@/app/(app)/messages/MessagesView';
    import ShippingPage from '@/app/(app)/shipping/page';
    function 发货(){const [树,set树]=useState(null);useEffect(()=>{ShippingPage().then(set树)},[]);return 树}
    import { 读消息页 } from '@/actions/notice-actions';
    function 消息(){
      const c=useSearchParams().get('c')||undefined; const [首,set首]=useState(null);
      useEffect(()=>{读消息页({看:c}).then(set首)},[]);
      return 首?<MessagesView 首={首}/>:<div className="skel" style={{height:200}}/>;
    }
    const 长=<div style={{height:2400}}>内容</div>;
    function 页(){
      const p=usePathname();
      if(p==='/messages') return <消息/>;
      if(p==='/shipping') return <发货/>;
      if(p==='/dashboard') return <div><Link href="/pool" id="home-pool">首页提醒：公海</Link></div>;
      if(p.startsWith('/customers/merge-requests')) return <div><PageHead 返回={<PageBack href="/customers" 文字="返回客户列表" testid="merge-req-back"/>} title="合并申请"/>{长}</div>;
      if(/^\\/customers\\/[^/]+$/.test(p)) return <div><BackToList/><h1>详情 {p.split('/')[2]}</h1>{长}</div>;
      return <div><PageHead title={p}/>{长}</div>;
    }
    const 项=[['/customers','客户'],['/pool','公海'],['/dashboard','首页']];
    function 壳({width}){
      return <div className="shell">
        <nav className={width>=768?'rail':'m-top'} aria-label="主导航">
          <NoticeBell 初始未读={1} 手机={width<768}/>
          {项.map(([h,名])=><button key={h} type="button" id={'nav-'+h.slice(1)} onClick={()=>{记左栏去(h,h);走(h)}}>{名}</button>)}
        </nav>
        <main className="main app-content" style={{padding:width>=768?'var(--main-pad, 22px 26px)':'12px',flex:1,minWidth:0}}><页/></main>
        <ListMemory/>
      </div>;
    }
    window.__画=(o)=>{
      window.__行=o.行们; window.__办={}; window.__没判成=false; window.__读坏=false;
      window.__走=走; window.__后台刷新=useRouter().refresh;
      if(!o.留记忆) sessionStorage.clear();
      history.replaceState({__NA:true,查:new URL(o.起,location.href).search},'',o.起);
      createRoot(document.getElementById('root')).render(<AntdConfig><App><壳 width={o.width}/></App></AntdConfig>);
    };
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, loader: { ".css": "empty" }, plugins: [plugin], logLevel: "silent" });
  bundle = "window.process = { env: {} };\n" + r.outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

/** 注入的时钟：固定在很远的一天中午，素材按它往前推 */
vi.useFakeTimers({ toFake: ["Date"] });
vi.setSystemTime(Date.UTC(2000, 4, 15, 4, 0));
const 此刻 = Date.now();
type 行 = { id: string; kind: string; title: string; body: string; link: string | null; read: boolean; createdAt: string; 放弃项目?: string };
const 一行 = (id: string, 分: number, 更多: Partial<行> = {}): 行 => ({ id, kind: "分配", title: `给你分了一位新客户 ${id}`, body: "示例正文。", link: `/customers/${id}`, read: false, createdAt: new Date(此刻 - 分 * 60_000).toISOString(), ...更多 });
function 素材(): 行[] {
  const 们 = Array.from({ length: 90 }, (_, i) => 一行(`n${i}`, 10 + i));
  们[2] = 一行("g1", 12, { 放弃项目: "p1" });
  们[3] = 一行("g2", 13, { 放弃项目: "p2" });
  们[5] = 一行("toPool", 15, { link: "/pool" });
  们[7] = 一行("toShip", 17, { link: "/shipping" });
  们[6] = 一行("toMerge", 16, { link: "/customers/merge-requests#xmerge" });
  return 们;
}

async function 开(width: number, 起 = "/messages?c=%E5%85%A8%E9%83%A8") {
  const context = await browser.newContext({ viewport: { width, height: width < 768 ? 844 : 900 }, reducedMotion: "reduce" });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  await page.route("http://crm.test/**", (route) => route.fulfill({ contentType: "text/html", body: "<meta charset=utf-8><div id=root></div>" }));
  await page.goto(`http://crm.test${起}`);
  await page.clock.setFixedTime(此刻);
  await 挂(page, width, 起);
  return { page, context };
}
async function 挂(page: Page, width: number, 起: string, 留记忆 = false) {
  await page.addStyleTag({ content: 读全局样式() + 读样式文件("styles/27-messages.css") });
  // 真外壳里左栏、手机顶栏钉在屏上；这里同样钉住，不然点它之前浏览器先把页面滚回顶上
  await page.addStyleTag({ content: ".m-top{position:fixed;left:0;right:0;bottom:0;z-index:99;display:flex}" });
  // 固定时钟把浏览器的载入记录也换掉了（取不到任何条目）：刷新那一次补上真浏览器会给的类型
  if (留记忆) await page.evaluate(() => { performance.getEntriesByType = () => [{ type: "reload" } as unknown as PerformanceEntry]; });
  await page.addScriptTag({ content: bundle });
  await page.evaluate((o) => (window as unknown as { __画(o: unknown): void }).__画(o), { width, 起, 留记忆, 行们: 素材() });
}
const 行 = (page: Page, id: string) => page.locator(`.msg-row[data-nid="${id}"]`).first();
const 顶 = async (page: Page, id: string) => (await 行(page, id).boundingBox())!.y;
const 网址 = (page: Page) => page.evaluate(() => decodeURIComponent(location.pathname + location.search));
const 等 = (page: Page) => page.waitForTimeout(500);
/** 等这一条回到原来的高度（偏差 ≤4px） */
async function 回到(page: Page, id: string, y: number) {
  await expect.poll(async () => (await 行(page, id).count()) ? Math.abs((await 顶(page, id)) - y) : 999, { timeout: 4000 }).toBeLessThanOrEqual(4);
}
/** 翻到第二页、把这一条摆到屏中间，返回它的高度 */
async function 翻到(page: Page, id: string) {
  await page.getByText("再看 30 条").click();
  await 行(page, id).waitFor();
  await 行(page, id).evaluate((e) => e.scrollIntoView({ block: "center" }));
  await 等(page);
  return 顶(page, id);
}
const 点进 = (page: Page, id: string) => 行(page, id).locator(".msg-hit").click();
/** 点进去，并回点下去那一下这一行的高度（页面记的就是这一刻的）。翻到() 量的是点之前的，慢机器上两者之间页面还可能挪；每点一次都要重新量，不能拿上一次的比 */
async function 点进记顶(page: Page, id: string) {
  await page.evaluate((id) => window.addEventListener("click", () => {
    (window as unknown as { __点时顶: number }).__点时顶 = document.querySelector(`.msg-row[data-nid="${id}"]`)!.getBoundingClientRect().top;
  }, { capture: true, once: true }), id);
  await 点进(page, id);
  return page.evaluate(() => (window as unknown as { __点时顶: number }).__点时顶);
}
const 铃 = (page: Page) => page.getByRole("button", { name: /^消息/ }).click();

describe.each([1440, 390])("%i 宽", (width) => {
  it("翻到第二页点一条：返回消息 / 点消息 / 后退 / 绕一圈，都回同一条；在消息页再点回默认最上面", async () => {
    const { page, context } = await 开(width);
    try {
      await 行(page, "n0").waitFor();
      await 翻到(page, "n40");
      let y = await 点进记顶(page, "n40");
      const 返回 = page.getByTestId("back-to-list");
      await expect.poll(() => 返回.textContent()).toBe("返回消息");
      await 返回.click();
      await 回到(page, "n40", y);
      expect(await 网址(page)).toBe("/messages?c=全部");
      await expect.poll(() => 行(page, "n40").getAttribute("data-flash")).toBe("");

      y = await 点进记顶(page, "n40");
      await page.getByRole("heading", { name: "详情 n40" }).waitFor();
      await 铃(page);
      await 回到(page, "n40", y);

      y = await 点进记顶(page, "n40");
      await page.getByRole("heading", { name: "详情 n40" }).waitFor();
      await page.goBack();
      await 回到(page, "n40", y);

      // 中间绕去客户列表；回来前又来了两条新消息，看的那条不被顶走
      await page.click("#nav-customers");
      await 等(page);
      await page.evaluate(() => {
        const w = window as unknown as { __行: { id: string; createdAt: string }[] };
        const 新 = (id: string, i: number) => ({ ...w.__行[0], id, createdAt: new Date(Date.parse(w.__行[0].createdAt) + i * 60_000).toISOString() });
        w.__行 = [新("x2", 2), 新("x1", 1), ...w.__行];
      });
      await 铃(page);
      await 行(page, "x1").waitFor({ state: "attached" });
      await 回到(page, "n40", y);

      await 铃(page);
      await expect.poll(网址.bind(null, page)).toBe("/messages?c=要处理");
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
    } finally { await context.close(); }
  }, 60_000);

  it("返回后后台那次还没读回来就又点走、这时来了两条新的：再回来还在同一条", async () => {
    const { page, context } = await 开(width);
    try {
      await 行(page, "n0").waitFor();
      await 翻到(page, "n40");
      let y = await 点进记顶(page, "n40");
      const 返回 = page.getByTestId("back-to-list");
      await 返回.waitFor();
      await page.evaluate(() => { const w = window as unknown as { __卡?: Promise<void>; __放开: () => void }; w.__卡 = new Promise((f) => { w.__放开 = f; }); });
      await 返回.click();
      await 回到(page, "n40", y);
      y = await 点进记顶(page, "n40");
      await 返回.waitFor();
      await page.evaluate(() => {
        const w = window as unknown as { __行: { id: string; createdAt: string }[]; __卡?: Promise<void>; __放开: () => void };
        const 新 = (id: string, i: number) => ({ ...w.__行[0], id, createdAt: new Date(Date.parse(w.__行[0].createdAt) + i * 60_000).toISOString() });
        w.__行 = [新("x2", 2), 新("x1", 1), ...w.__行];
        w.__卡 = undefined; w.__放开();
      });
      await 返回.click();
      await 行(page, "x1").waitFor({ state: "attached" });
      await 回到(page, "n40", y);
    } finally { await context.close(); }
  }, 60_000);

  it("办掉的那条回来留在原位、位置不跳，下次进来收走", async () => {
    const { page, context } = await 开(width, "/messages?c=%E8%A6%81%E5%A4%84%E7%90%86");
    try {
      await 行(page, "g2").waitFor();
      await 等(page);
      const y1 = await 顶(page, "g1");
      await 点进(page, "g1");
      await page.getByTestId("back-to-list").waitFor();
      await page.evaluate(() => { (window as unknown as { __办: Record<string, unknown> }).__办.g1 = { 态: "已办", 话: "你已领下" }; });
      await page.goBack();
      await page.getByText("你已领下").waitFor();
      await 等(page);
      // 办掉的这条还在原来的高度、还排在下一条前面（它自己少了按钮、多了结果话，下面那条随它的高矮走）
      await 回到(page, "g1", y1);
      expect(await 顶(page, "g2")).toBeGreaterThan(y1);
      await 点进(page, "g2");
      await page.getByTestId("back-to-list").waitFor();
      await 铃(page);
      await 行(page, "g2").waitFor();
      await expect.poll(() => 行(page, "g1").count()).toBe(0);
    } finally { await context.close(); }
  }, 60_000);

  it("财务板块关掉后回到消息页：办不了的那条不再按记着的样子留在「要处理」（T-1259）", async () => {
    const { page, context } = await 开(width, "/messages?c=%E8%A6%81%E5%A4%84%E7%90%86");
    try {
      await 行(page, "g2").waitFor();
      await 等(page);
      await 点进(page, "g2");
      await page.getByTestId("back-to-list").waitFor();
      await page.evaluate(() => { (window as unknown as { __办: Record<string, unknown> }).__办.g1 = { 态: "只看", 话: "财务板块已关" }; });
      await page.goBack();
      await 行(page, "g2").waitFor();
      await 等(page);
      expect(await 行(page, "g1").count()).toBe(0);
    } finally { await context.close(); }
  }, 60_000);

  it("通知被收回（撤销转让）后回到消息页：那条不再留着，别的照旧（T-1621）", async () => {
    const { page, context } = await 开(width, "/messages?c=%E8%A6%81%E5%A4%84%E7%90%86");
    try {
      await 行(page, "g2").waitFor();
      await 等(page);
      await 点进(page, "g2");
      await page.getByTestId("back-to-list").waitFor();
      await page.evaluate(() => { const w = window as unknown as { __行: { id: string }[] }; w.__行 = w.__行.filter((r) => r.id !== "g1"); });
      await page.goBack();
      await 行(page, "g2").waitFor();
      await 等(page);
      await expect.poll(() => 行(page, "g1").count()).toBe(0);
      expect(await 行(page, "g2").count()).toBe(1);
    } finally { await context.close(); }
  }, 60_000);

  it("换过类再回来、还没读回最新的：记着的要办行里办不了的也不摆回「要你处理」（T-1259）", async () => {
    const { page, context } = await 开(width, "/messages?c=%E8%A6%81%E5%A4%84%E7%90%86");
    try {
      await 行(page, "g1").waitFor();
      await 类钮(page, "全部");
      await 行(page, "n0").waitFor();
      await 等(page);
      await 点进(page, "g2");
      await page.getByTestId("back-to-list").waitFor();
      await page.evaluate(() => { const w = window as unknown as { __办: Record<string, unknown>; __读坏: unknown }; w.__办.g1 = { 态: "只看", 话: "财务板块已关" }; w.__读坏 = "全部"; });
      await page.goBack();
      const 要办段 = page.getByTestId("msg-todo");
      await 要办段.locator('[data-nid="g2"]').waitFor();
      await 等(page);
      expect(await 要办段.locator('[data-nid="g1"]').count()).toBe(0);
    } finally { await context.close(); }
  }, 60_000);

  it("返回后才新到的行、看「未读」：连办两条，重拉后都还在；换类再回来才收走", async () => {
    const { page, context } = await 开(width, "/messages?c=%E6%9C%AA%E8%AF%BB");
    try {
      await 行(page, "n0").waitFor();
      await 点进(page, "n0");
      await page.getByTestId("back-to-list").click();
      await 行(page, "n1").waitFor();
      await 等(page);
      const 重拉 = async () => { await page.evaluate(() => window.dispatchEvent(new Event("crm:data-stale"))); await 等(page); };
      await page.evaluate(() => {
        const w = window as unknown as { __行: { id: string; createdAt: string }[] };
        const 新 = (id: string, i: number) => ({ ...w.__行[1], id, read: false, kind: "点评进展", 静音项目: id, createdAt: new Date(Date.parse(w.__行[0].createdAt) + i * 60_000).toISOString() });
        w.__行 = [新("m2", 2), 新("m1", 1), ...w.__行];
      });
      await 重拉();
      for (const id of ["m1", "m2"]) {
        await 行(page, id).getByTestId("notice-mute-project").click();
        await 行(page, id).getByTestId("notice-mute-done").waitFor();
      }
      await 重拉();
      await 重拉();
      expect(await page.getByTestId("notice-mute-done").count()).toBe(2);
      await page.locator(".msg-cats .set-nav-i", { hasText: "全部" }).click();
      await 等(page);
      await page.locator(".msg-cats .set-nav-i", { hasText: "未读" }).click();
      await 等(page);
      await expect.poll(async () => (await 行(page, "m1").count()) + (await 行(page, "m2").count())).toBe(0);
    } finally { await context.close(); }
  }, 60_000);

  it("看的那条没了，停在相邻的一条", async () => {
    const { page, context } = await 开(width);
    try {
      await 行(page, "n0").waitFor();
      const y = await 翻到(page, "n40");
      const 邻 = await 顶(page, "n41");
      await 点进(page, "n40");
      await page.getByTestId("back-to-list").waitFor();
      await page.evaluate(() => { const w = window as unknown as { __行: { id: string }[] }; w.__行 = w.__行.filter((r) => r.id !== "n40"); });
      await page.goBack();
      await 行(page, "n41").waitFor();
      await 等(page);
      await expect.poll(() => 行(page, "n40").count()).toBe(0);
      await 回到(page, "n41", 邻);
      expect(y).toBeLessThan(邻);
    } finally { await context.close(); }
  }, 60_000);

  it("从消息进发货待办：出返回消息，点了回到原来那条", async () => {
    const { page, context } = await 开(width);
    try {
      await 行(page, "toShip").waitFor();
      await 行(page, "toShip").evaluate((e) => e.scrollIntoView({ block: "center" }));
      await 等(page);
      const y = await 点进记顶(page, "toShip");
      await page.getByRole("heading", { name: "发货待办" }).waitFor();
      const 返回 = page.getByTestId("back-to-list");
      await expect.poll(() => 返回.textContent()).toBe("返回消息");
      await 返回.click();
      await 回到(page, "toShip", y);
      expect(await 网址(page)).toBe("/messages?c=全部");
    } finally { await context.close(); }
  }, 60_000);

  it("从消息进公海、合并申请出返回消息；从左栏进公海不出；首页进公海写返回首页", async () => {
    const { page, context } = await 开(width);
    try {
      await 行(page, "toPool").waitFor();
      await 点进(page, "toPool");
      const 返回 = page.getByTestId("back-to-list");
      await expect.poll(() => 返回.textContent()).toBe("返回消息");
      await 返回.click();
      await 行(page, "toMerge").waitFor();
      await 点进(page, "toMerge");
      await expect.poll(() => page.getByTestId("merge-req-back").textContent()).toBe("返回消息");

      await page.click("#nav-pool");
      await page.getByRole("heading", { name: "/pool" }).waitFor();
      await 等(page);
      expect(await 返回.count()).toBe(0);

      await page.click("#nav-dashboard");
      await page.click("#home-pool");
      await expect.poll(() => 返回.textContent()).toBe("返回首页");
    } finally { await context.close(); }
  }, 60_000);
});

const 类钮 = (page: Page, 名: string) => page.locator(".msg-cats button", { hasText: 名 }).click();
const 标题 = (page: Page) => page.locator(".msg-bar h2").textContent();
const 设 = (page: Page, o: Record<string, unknown>) => page.evaluate((o) => { Object.assign(window, o); }, o);
const 铃名 = (page: Page) => page.getByRole("button", { name: /^消息/ }).getAttribute("aria-label");
const 窗口回来 = (page: Page) => page.evaluate(() => { window.dispatchEvent(new Event("focus")); });

describe("换类、返回和重拉", () => {
  it("先换类再点一条：返回消息和浏览器后退都回到那一类那一条", async () => {
    const { page, context } = await 开(1440, "/messages?c=%E8%A6%81%E5%A4%84%E7%90%86");
    try {
      await 行(page, "g1").waitFor();
      await 类钮(page, "全部");
      await 行(page, "n0").waitFor();
      await 翻到(page, "n40");
      let y = await 点进记顶(page, "n40");
      await page.getByTestId("back-to-list").click();
      await 回到(page, "n40", y);
      expect(await 标题(page)).toBe("全部");
      expect(await 网址(page)).toBe("/messages?c=全部");

      y = await 点进记顶(page, "n40");
      await page.getByRole("heading", { name: "详情 n40" }).waitFor();
      await page.goBack();
      await 回到(page, "n40", y);
      expect(await 标题(page)).toBe("全部");
      expect(await 网址(page)).toBe("/messages?c=全部");
    } finally { await context.close(); }
  }, 60_000);

  it("带 ?c= 的链接进来：以链接为准，不被记着的类盖掉；没写类才回记着的", async () => {
    const { page, context } = await 开(1440, "/messages?c=%E5%85%A8%E9%83%A8");
    const 走到 = (u: string) => page.evaluate((x) => (window as unknown as { __走(u: string): void }).__走(x), u);
    try {
      await 行(page, "n0").waitFor();
      await page.click("#nav-customers");
      await 走到("/messages?c=%E8%A6%81%E5%A4%84%E7%90%86");
      await 行(page, "g1").waitFor();
      await 等(page);
      expect(await 标题(page)).toBe("要处理");
      expect(await 网址(page)).toBe("/messages?c=要处理");
      await page.click("#nav-customers");
      await 走到("/messages");
      await 行(page, "g1").waitFor();
      await 等(page);
      expect(await 标题(page)).toBe("要处理");
    } finally { await context.close(); }
  }, 60_000);

  it("换类后页面后台刷新、地址栏写回进页时的类：后退和直接刷新仍停在换后的类和那一条", async () => {
    const 起 = "/messages?c=%E8%A6%81%E5%A4%84%E7%90%86";
    const { page, context } = await 开(1440, 起);
    const 后台刷新 = () => page.evaluate(() => (window as unknown as { __后台刷新(): void }).__后台刷新());
    try {
      await 行(page, "g1").waitFor();
      await 类钮(page, "全部");
      await 行(page, "n0").waitFor();
      await 翻到(page, "n40");
      await 后台刷新();
      expect(await 网址(page)).toBe("/messages?c=要处理");
      const y = await 点进记顶(page, "n40");
      await page.getByRole("heading", { name: "详情 n40" }).waitFor();
      await page.goBack();
      await 回到(page, "n40", y);
      expect(await 标题(page)).toBe("全部");
      expect(await 网址(page)).toBe("/messages?c=全部");

      await 后台刷新();
      expect(await 网址(page)).toBe("/messages?c=要处理");
      await page.reload();
      await 挂(page, 1440, await page.evaluate(() => location.pathname + location.search), true);
      await 回到(page, "n40", y);
      expect(await 标题(page)).toBe("全部");
      expect(await 网址(page)).toBe("/messages?c=全部");
    } finally { await context.close(); }
  }, 60_000);

  it("返回「未读」后全部已读，再重拉不反弹成未读", async () => {
    const { page, context } = await 开(1440, "/messages?c=%E6%9C%AA%E8%AF%BB");
    try {
      await 行(page, "n1").waitFor();
      await 点进(page, "n1");
      await page.getByTestId("back-to-list").click();
      await 行(page, "n1").waitFor();
      await 等(page);
      await page.getByRole("button", { name: "全部已读" }).click();
      await expect.poll(() => page.locator(".msg-row.unread").count()).toBe(0);
      await 窗口回来(page);
      await 等(page);
      expect(await page.locator(".msg-row.unread").count()).toBe(0);
    } finally { await context.close(); }
  }, 60_000);

  it("现判改成只看的不写「已处理」；现判整体没判成时原样留着", async () => {
    const { page, context } = await 开(1440, "/messages?c=%E8%A6%81%E5%A4%84%E7%90%86");
    try {
      await 行(page, "g1").waitFor();
      await 等(page);
      await 设(page, { __没判成: true });
      await 窗口回来(page);
      await 等(page);
      expect(await 行(page, "g1").getByTestId("notice-giveup").count()).toBe(1);
      await 点进(page, "g2");
      await page.getByTestId("back-to-list").click();
      await 行(page, "g1").waitFor();
      await 等(page);
      expect(await page.getByText("已处理").count()).toBe(0);
      expect(await 行(page, "g1").getByTestId("notice-giveup").count()).toBe(1);

      await 点进(page, "g2");
      await page.getByTestId("back-to-list").waitFor();
      await 设(page, { __没判成: false, __办: { g1: { 态: "只看" } } });
      await page.goBack();
      await 行(page, "g1").waitFor();
      await 等(page);
      expect(await page.getByText("已处理").count()).toBe(0);
      expect(await 行(page, "g1").getByTestId("notice-giveup").count()).toBe(0);
    } finally { await context.close(); }
  }, 60_000);

  it("读消息页补标后铃铛数同时变", async () => {
    const { page, context } = await 开(1440);
    try {
      await 行(page, "n0").waitFor();
      await 设(page, { __办: { n0: { 态: "已办" } } });
      await 窗口回来(page);
      await expect.poll(() => 铃名(page)).toBe("消息，89 条未读");
    } finally { await context.close(); }
  }, 60_000);

  it("豁免办成后补发失效事件（页已新）", async () => {
    const { page, context } = await 开(1440, "/messages?c=%E8%A6%81%E5%A4%84%E7%90%86");
    try {
      await 行(page, "g1").waitFor();
      await page.evaluate(() => {
        const w = window as unknown as { __事: unknown[] };
        w.__事 = [];
        window.addEventListener("crm:data-stale", (e) => w.__事.push((e as CustomEvent).detail));
      });
      await 行(page, "g1").getByTestId("notice-giveup").click();
      await page.getByRole("radio").first().check();
      await page.getByTestId("proj-giveup-ok").click();
      await expect.poll(() => page.evaluate(() => (window as unknown as { __事: unknown[] }).__事)).toEqual([{ 页已新: true }]);
    } finally { await context.close(); }
  }, 60_000);

  it("换类读失败：写「没读出来」，重试后出清单", async () => {
    const { page, context } = await 开(1440, "/messages?c=%E8%A6%81%E5%A4%84%E7%90%86");
    try {
      await 行(page, "g1").waitFor();
      await 等(page);
      await 设(page, { __读坏: true });
      await 类钮(page, "全部");
      await page.getByText("没读出来").waitFor();
      expect(await page.locator(".msg-row").count()).toBe(0);
      await 设(page, { __读坏: false });
      await page.getByRole("button", { name: /重\s*试/ }).click();
      await 行(page, "n0").waitFor();
    } finally { await context.close(); }
  }, 60_000);
});

it("返回到收起段里的那一条：这一段自动展开，不改记着的收起", async () => {
  const { page, context } = await 开(1440);
  await 行(page, "n4").waitFor();
  await 点进(page, "n4");
  await expect.poll(() => 网址(page)).toBe("/customers/n4");
  await page.evaluate(() => localStorage.setItem("crm:msg-folds", JSON.stringify({ 今天: false })));
  await page.goBack();
  await 行(page, "n4").waitFor();
  expect(await page.locator(".msg-seg-h").first().getAttribute("aria-expanded")).toBe("true");
  expect(await page.evaluate(() => localStorage.getItem("crm:msg-folds"))).toBe('{"今天":false}');
  await context.close();
});
