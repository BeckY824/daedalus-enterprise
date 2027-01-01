/**
 * UI-13 公海 /pool（2-三-1）+ 开票 /invoicing（2-三-2）
 *   公海：1024–1536 全宽表不横滚（留 17px 纵向滚动条余量）、列头不截；进回收站清 attr 参数；回收站胶囊与筛选行留 12px 间距
 *   开票：搜索框 240（聚焦 260）、占位「搜索客户名 / 项目 / 订单」、筛选行不折行不横滚
 */
import { 读全局样式 } from "./css-read";
import fs from "node:fs";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";

let browser: Browser, bundle: string;
type O = { 能恢复?: boolean; 只读?: boolean; 能分配?: boolean; 回收站?: boolean; 分项?: { 客户: number; 项目: number }; 多人?: number; attr?: string; 总数?: number };
type W = { __调: Record<string, unknown[][]>; __挡?: boolean; __url?: string; __render: (o?: O) => void };

beforeAll(async () => {
  const plugin: Plugin = { name: "ui13-pool", setup(b) {
    const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
    const 记 = (名: string, 成: string, 挡: string) => `async(...a)=>{const w=window;(w.__调[${JSON.stringify(名)}]=w.__调[${JSON.stringify(名)}]||[]).push(a);await new Promise(r=>setTimeout(r,30));return w.__挡?${挡}:${成}}`;
    stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(u){window.__去(u)},replace(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
    stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
    stub(/pool-claim-actions$|customers\/pool-actions$/, `export const 领取=${记("领取", "{ok:true,updated:1,unchanged:0}", "{ok:false,error:'x'}")},分配公海=领取,撤销公海=async()=>({ok:true,updated:1});`);
    stub(/board-fill-action$|\/project-actions$|project-member-actions$|project-rule-actions$|project-verify-actions$|project-create-actions$|project-profile-actions$|project-edit-actions$|project-followup-actions$|\/projects\/actions$/, 补全动作桩("src/actions/project-actions.ts", "export const 领取项目=async()=>({ok:true,updated:0});"));
    stub(/(^|\/)demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
    stub(/^\.\/actions$|\/pool-mark-actions$/, `export const 标无效客户=${记("标无效", "{ok:true,updated:1,unchanged:0}", "{ok:false,error:'没权限'}")},恢复有效客户=${记("恢复", "{ok:true,updated:a[0].length,unchanged:0}", "{ok:false,error:'只有系统管理员或回收站副手能恢复无效客户'}")},分配公海项目=${记("分配公海项目", "{ok:true,分到:a[0],没分到:[],给谁:{id:'u1',name:'同事'}}", "{ok:false,error:'x'}")},撤销公海项目=async()=>({ok:true,updated:1});`);
    b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
  } };
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import Pool from '@/app/(app)/pool/PoolView';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import {快捷们} from '@/lib/enterprise/unified-pool';
    const 快捷数=Object.fromEntries(快捷们.map(k=>[k,2]));
    const 时=new Date().toISOString();
    const 客=(id,名,o={})=>({id,种:'客户',customerId:id,projectId:null,客户名:名,项目名:null,进程:'线索-潜客培育',属性:'客户池',最后跟进:null,入池时间:时,创建时间:时,类:'主动退回',累计:1,进程明细:null,入池原因:'客户说预算要再批一下',快捷:'首次退回',原负责人是我:false,有电话:true,...o});
    const 长='某某超长的入池原因说明文字用来验证整段省略而不是把前面的标签截成半个字';
    const 正常行=[客('c1','蓝湾科技',{入池原因:长,导入未沟通:true}),客('c2','北辰文旅'),客('p1','云上项目',{种:'项目',customerId:'c9',projectId:'p1',项目名:null,属性:'线索池',快捷:'超时回收'})];
    const 无效行=[客('i1','无效甲',{类:'无效',快捷:'无效客户',入池原因:长}),客('i2','无效乙',{类:'无效',快捷:'无效客户'})];
    const users=[{id:'u1',name:'李想',email:'a'},{id:'u2',name:'周宁',email:'b'}];
    const 多=(n)=>Array.from({length:n},(_,i)=>({id:'m'+i,name:'同事'+String(i).padStart(2,'0'),email:'m'+i}));
    window.__调={};
    let root, 当前={};
    window.__render=(o)=>{ if(o) 当前=o; const c=当前; const 回=!!c.回收站;
      root=root||createRoot(document.getElementById('root')); root.render(<App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}>
      <div style={{display:'flex'}}><nav style={{width:220,flex:'none'}}/><main style={{flex:1,minWidth:0,padding:24}}>
        <Pool 行={回?无效行:正常行} 总数={c.总数??(回?2:3)} 分项={c.分项} 当前页={1} pageSize={20} 快捷数={快捷数} 属性数={{全部:3,线索池:1,商机池:0,订单池:0,客户池:2}} 截断={false} 库里有 filters={{keyword:'',attr:c.attr??'',quick:回?'无效客户':'',sort:''}} 渠道筛选项={[]} 能标无效={c.能分配!==false} 能恢复={c.能恢复??true} 能分配={c.能分配!==false} 能看小标 users={c.多人?[...users,...多(c.多人)]:users} 只读={!!c.只读} 持有={null} 三态开/>
      </main></div></BusinessProvider></App>); };
    // 地址栏变了就按新地址重画：quick 有 = 回收站的行，没有 = 正常公海的行
    window.__去=(u)=>{ window.__url=u; const q=new URL(u,location.href).searchParams; window.__render({...当前,回收站:q.get('quick')==='无效客户'}); };
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, loader: { ".css": "empty" }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function open(o: O = {}, width = 1440, 等 = "tbody tr[data-row-key]") {
  const page = await browser.newPage({ viewport: { width, height: 900 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://route.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://route.test/pool"); await page.addStyleTag({ content: 读全局样式() + fs.readFileSync(path.resolve("src/app/(app)/pool/pool-page.css"), "utf8") }); await page.addScriptTag({ content: bundle });
  await page.evaluate((x) => (window as unknown as W).__render(x), o);
  await page.locator(等).first().waitFor();
  return { page, errors };
}

const 宽们 = [1024, 1280, 1366, 1440, 1536];
for (const w of 宽们) {
  it(`公海 ${w}：留 17px 滚动条余量仍不横滚、列头不截`, async () => {
    const { page } = await open({ 分项: { 客户: 2, 项目: 1 }, 总数: 3 }, w);
    try {
      await page.addStyleTag({ content: "main{padding-right:41px !important}" });
      const 量 = await page.evaluate(() => {
        const 滚 = document.querySelector(".ant-table-content, .ant-table-body") as HTMLElement;
        const 头 = [...document.querySelectorAll("thead th")].filter((th) => (th as HTMLElement).innerText.trim()).map((th) => { const g = document.createRange(); g.selectNodeContents(th); return g.getBoundingClientRect().right > th.getBoundingClientRect().right + 0.5; });
        return { 横滚: 滚.scrollWidth - 滚.clientWidth, 页横滚: document.documentElement.scrollWidth > innerWidth, 头截: 头.filter(Boolean).length };
      });
      expect(量.页横滚).toBe(false);
      expect(量.头截).toBe(0);
      // 3703 实操：「公海属性」「有无电话」列头被省略号截（th 的 scrollWidth > clientWidth）
      const 两头 = await page.evaluate(() => ["公海属性", "有无电话"].map((t) => { const th = [...document.querySelectorAll("thead th")].find((e) => (e as HTMLElement).innerText.trim() === t) as HTMLElement | undefined; return th ? th.scrollWidth - th.clientWidth : 99; }));
      expect(两头.every((d) => d <= 0)).toBe(true);
      // 列头不截断：字右沿须落在 th 内容区（扣掉右内边距）之内，且 th 与其内部元素 scrollWidth <= clientWidth（真实页 3703 上 97px 仍被截）
      const 内容截 = await page.evaluate(() => ["公海属性", "有无电话"].map((t) => {
        const th = [...document.querySelectorAll("thead th")].find((e) => (e as HTMLElement).innerText.trim() === t) as HTMLElement | undefined;
        if (!th) return 99;
        const g = document.createRange(); g.selectNodeContents(th);
        const 内容右 = th.getBoundingClientRect().right - parseFloat(getComputedStyle(th).paddingRight);
        const 溢 = [th, ...th.querySelectorAll("*")].filter((e) => (e as HTMLElement).scrollWidth > (e as HTMLElement).clientWidth + 0.5).length;
        // 再留 6px 余量：真实字体（苹方 / 微软雅黑）比测试里的回退字体宽约 3px
        return Math.max(0, g.getBoundingClientRect().right + 6 - 内容右 - 0.5) + 溢;
      }));
      expect(内容截.every((d) => d <= 0)).toBe(true);
      // 1024 也不横滚（3703 实操后两列加宽、入池原因 / 客户名让宽）
      expect(量.横滚).toBeLessThanOrEqual(1);
    } finally { await page.close(); }
  });
}

it("公海：在「线索池」点「公海回收站」→ 地址进回收站且不带 attr", async () => {
  const { page } = await open({ attr: "线索池" });
  try {
    await page.locator(".pool-bin").click();
    await expect.poll(() => page.evaluate(() => (window as unknown as W).__url ?? "")).toContain("quick=");
    const url = await page.evaluate(() => (window as unknown as W).__url!);
    expect(decodeURIComponent(url)).toContain("quick=无效客户");
    expect(url).not.toContain("attr");
    await page.getByRole("button", { name: /返回正常公海/ }).waitFor();
  } finally { await page.close(); }
});

it("公海回收站：「← 返回正常公海」那一行与筛选行之间 ≥ 12px", async () => {
  const { page } = await open({ 回收站: true });
  try {
    const 间 = await page.evaluate(() => {
      const 行 = document.querySelector(".pool-pools") as HTMLElement, 筛 = document.querySelector(".pool-fl") as HTMLElement;
      return 筛.getBoundingClientRect().top - 行.getBoundingClientRect().bottom;
    });
    expect(间).toBeGreaterThanOrEqual(12);
  } finally { await page.close(); }
});

it("公海回收站：五个池页签收起（含手机下拉），只留「返回正常公海」和「公海回收站 N」，两颗不相交", async () => {
  for (const w of [390, 836, 1280]) {
    const { page } = await open({ 回收站: true }, w, ".pool-back");
    try {
      expect(await page.locator(".pool-pools .ant-segmented, .pool-pools .pool-pick-attr").count(), String(w)).toBe(0);
      // 手机（UI-1226 丑四）：页面上只留返回键，回收站键在「筛选」底部面板里，面板里也不出池下拉
      if (w < 768) {
        expect(await page.locator(".pool-bin").count(), "390 面板没开前页面上没有回收站键").toBe(0);
        await page.locator(".filter-sheet-btn").click();
        await page.locator(".filter-sheet .pool-bin").waitFor();
        expect(await page.locator(".filter-sheet .pool-pick-attr, .filter-sheet .ant-segmented.pool-seg-attr").count(), String(w)).toBe(0);
        expect((await page.locator(".filter-sheet .pool-bin").innerText()).trim()).toMatch(/^公海回收站 ?\S+/);
        continue;
      }
      const 交 = await page.evaluate(() => {
        const a = document.querySelector(".pool-back")!.getBoundingClientRect(), b = document.querySelector(".pool-bin")!.getBoundingClientRect();
        return a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
      });
      expect(交, String(w)).toBe(false);
    } finally { await page.close(); }
  }
});
