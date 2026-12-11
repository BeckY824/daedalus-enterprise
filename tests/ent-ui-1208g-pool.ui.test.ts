/**
 * UI-1208g 公海页 + 公海回收站（?quick=无效客户）：
 *   回收站态：标题与计数换成「公海回收站 · N 位无效客户」，池子 Tab 不亮、有「← 返回正常公海」；
 *     能恢复的人：批量条只有「批量恢复到公海（N 位）」，没有领取 / 分配给同事 / 待办一起转，行上没有「领取」；
 *     没有恢复权限的人：没有勾选列、没有操作列，顶上一条只读提示
 *   交互专项 5（P0）：回收站里点任一正常池 Tab、点「← 返回正常公海」→ 地址无 quick、第 1 页、批量条回到正常公海的
 *   分页文案「共 N 位客户」「共 N 行（客户 X 位、项目 Y 个）」千分位、没有中点；入池原因胶囊不截半字；1440 不横滚
 *   渠道运营（没有领取权限）：副标题「公海客户与项目总览（只读）」、隐藏项目名「暂不可见（只读）」
 *   交互专项 6：分配给同事弹窗列表区底部有安全内边距，滚到底最后一位完整可见
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";

let browser: Browser, bundle: string;
type O = { 能恢复?: boolean; 只读?: boolean; 能分配?: boolean; 回收站?: boolean; 分项?: { 客户: number; 项目: number }; 多人?: number; 总数?: number };
type W = { __调: Record<string, unknown[][]>; __挡?: boolean; __url?: string; __render: (o?: O) => void };

beforeAll(async () => {
  const plugin: Plugin = { name: "ui-1208g-pool", setup(b) {
    const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
    const 记 = (名: string, 成: string, 挡: string) => `async(...a)=>{const w=window;(w.__调[${JSON.stringify(名)}]=w.__调[${JSON.stringify(名)}]||[]).push(a);await new Promise(r=>setTimeout(r,30));return w.__挡?${挡}:${成}}`;
    stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(u){window.__去(u)},replace(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
    stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
    stub(/customers\/pool-actions$/, `export const 领取=${记("领取", "{ok:true,updated:1,unchanged:0}", "{ok:false,error:'x'}")},分配公海=领取,撤销公海=async()=>({ok:true,updated:1});`);
    stub(/\/projects\/actions$/, 补全动作桩("src/app/(app)/projects/actions.ts", "export const 领取项目=async()=>({ok:true,updated:0});"));
    stub(/^@\/app\/\(app\)\/demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
    stub(/^\.\/actions$/, `export const 标无效客户=${记("标无效", "{ok:true,updated:1,unchanged:0}", "{ok:false,error:'没权限'}")},恢复有效客户=${记("恢复", "{ok:true,updated:a[0].length,unchanged:0}", "{ok:false,error:'只有系统管理员或回收站副手能恢复无效客户'}")},分配公海项目=${记("分配公海项目", "{ok:true,分到:a[0],没分到:[],给谁:{id:'u1',name:'同事'}}", "{ok:false,error:'x'}")},撤销公海项目=async()=>({ok:true,updated:1});`);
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
        <Pool 行={回?无效行:正常行} 总数={c.总数??(回?2:3)} 分项={c.分项} 当前页={1} pageSize={20} 快捷数={快捷数} 属性数={{全部:3,线索池:1,商机池:0,订单池:0,客户池:2}} 截断={false} 库里有 filters={{keyword:'',attr:'',quick:回?'无效客户':'',sort:''}} 渠道筛选项={[]} 能标无效={c.能分配!==false} 能恢复={c.能恢复??true} 能分配={c.能分配!==false} 能看小标 users={c.多人?[...users,...多(c.多人)]:users} 只读={!!c.只读} 持有={null} 三态开/>
      </main></div></BusinessProvider></App>); };
    // 地址栏变了就按新地址重画：quick 有 = 回收站的行，没有 = 正常公海的行
    window.__去=(u)=>{ window.__url=u; const q=new URL(u,location.href).searchParams; window.__render({...当前,回收站:q.get('quick')==='无效客户'}); };
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, loader: { ".css": "empty" }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function open(o: O = {}, width = 1440) {
  const page = await browser.newPage({ viewport: { width, height: 900 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://route.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://route.test/pool"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
  await page.evaluate((x) => (window as unknown as W).__render(x), o);
  await page.locator("tbody tr[data-row-key]").first().waitFor();
  return { page, errors };
}
const 调 = (page: Page, 名: string) => page.evaluate((n) => ((window as unknown as W).__调[n] ?? []).length, 名);
const 勾 = (page: Page, id: string) => page.locator(`tr[data-row-key='${id}'] .ant-checkbox-input`).check();
const 批量条 = (page: Page) => page.locator(".list-sel-float");

it("回收站态、能恢复：标题 + 计数、池子不亮、批量条只有「批量恢复到公海」，行上没有领取", async () => {
  const { page, errors } = await open({ 回收站: true });
  try {
    expect(await page.locator("h1").innerText()).toContain("公海回收站");
    expect(await page.locator(".pool-head-n").innerText()).toContain("2 位无效客户");
    expect(await page.locator(".ant-segmented-item-selected").count()).toBe(0);
    await page.getByRole("button", { name: /返回正常公海/ }).waitFor();
    expect(await page.getByRole("button", { name: /^领\s*取/ }).count()).toBe(0);
    expect(await page.getByRole("button", { name: /^恢\s*复$/ }).count()).toBe(2);
    await 勾(page, "i1"); await 勾(page, "i2");
    const 条 = 批量条(page);
    await 条.getByRole("button", { name: /批量恢复到公海（2 位）/ }).waitFor();
    const 字 = await 条.innerText();
    for (const 不该有 of [/领\s*取/, /分配给同事/, /待办/]) expect(字, String(不该有)).not.toMatch(不该有);
    await 条.getByRole("button", { name: /批量恢复到公海/ }).click();
    await expect.poll(() => 调(page, "恢复")).toBe(1);
    expect(await page.evaluate(() => (window as unknown as W).__调["恢复"][0][0])).toEqual(["i1", "i2"]);
    expect(await page.locator(".pool-note").innerText()).toContain("已恢复 2 位客户到公海");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("回收站态、批量恢复被服务端拦：错误原样写在批量条里", async () => {
  const { page } = await open({ 回收站: true });
  try {
    await page.evaluate(() => { (window as unknown as W).__挡 = true; });
    await 勾(page, "i1");
    await 批量条(page).getByRole("button", { name: /批量恢复到公海/ }).click();
    await 批量条(page).getByText("只有系统管理员或回收站副手能恢复无效客户").waitFor();
  } finally { await page.close(); }
});

it("回收站态、没有恢复权限（销售管理、销售、渠道运营等）：没有勾选列、没有操作列、没有领取，顶上一条只读提示", async () => {
  for (const o of [{ 能分配: true }, { 能分配: false, 只读: false }, { 能分配: false, 只读: true }]) {
    const { page } = await open({ 回收站: true, 能恢复: false, ...o });
    try {
      expect(await page.locator(".ant-checkbox-input").count(), JSON.stringify(o)).toBe(0);
      expect(await page.locator("th").allInnerTexts(), JSON.stringify(o)).not.toContain("操作");
      expect(await page.locator("thead .sr-only, thead th.dl-act").count(), JSON.stringify(o)).toBe(0);
      expect(await page.getByRole("button", { name: /^(领\s*取|恢\s*复|更多操作)/ }).count(), JSON.stringify(o)).toBe(0);
      expect(await page.locator(".pool-bin-tip").innerText()).toBe("以下客户已标为无效，不能直接领取；需要重新跟进请联系系统管理员或回收站副手恢复");
    } finally { await page.close(); }
  }
});

it("P0 回收站状态泄漏：回收站里点「全部」或任一正常池 → 地址无 quick、回第 1 页、批量条是正常公海的；「← 返回正常公海」同一条路", async () => {
  for (const 怎么回 of ["全部", "线索池", "客户池", "返回"]) {
    const { page } = await open({ 回收站: true });
    try {
      if (怎么回 === "返回") await page.getByRole("button", { name: /返回正常公海/ }).click();
      else await page.locator(".ant-segmented-item").filter({ hasText: new RegExp(`^${怎么回}`) }).click();
      await page.locator("tr[data-row-key='c1']").waitFor();
      const url = await page.evaluate(() => (window as unknown as W).__url!);
      expect(url, 怎么回).not.toContain("quick");
      expect(url, 怎么回).not.toContain("page=");
      if (怎么回 !== "全部" && 怎么回 !== "返回") expect(url, 怎么回).toContain(`attr=${encodeURIComponent(怎么回)}`);
      expect(await page.locator("h1").innerText(), 怎么回).toBe("公海");
      expect(await page.getByRole("button", { name: /返回正常公海/ }).count()).toBe(0);
      await 勾(page, "c2");
      const 字 = await 批量条(page).innerText();
      expect(字, 怎么回).toMatch(/领\s*取/);
      expect(字, 怎么回).toContain("分配给同事");
      expect(字, 怎么回).not.toContain("批量恢复");
    } finally { await page.close(); }
  }
});

it("分页文案：共 N 位客户 / 共 N 行（客户 X 位、项目 Y 个），千分位，没有中点", async () => {
  const a = await open({ 分项: { 客户: 11093, 项目: 7 }, 总数: 11100 });
  try {
    const 字 = (await a.page.locator(".ant-pagination-total-text").innerText()).replace(/\s+/g, " ");
    expect(字).toBe("共 11,100 行（客户 11,093 位、项目 7 个）");
  } finally { await a.page.close(); }
  const b = await open({ 分项: { 客户: 3, 项目: 0 }, 总数: 3 });
  try {
    const 字 = (await b.page.locator(".ant-pagination-total-text").innerText()).replace(/\s+/g, " ");
    expect(字).toBe("共 3 位客户");
    expect(字).not.toMatch(/[·•：:]/);
  } finally { await b.page.close(); }
});

it("1440：表不横滚，列头、入池原因胶囊整颗放得下；原因长文整段省略并带悬停全文", async () => {
  const { page } = await open({ 分项: { 客户: 2, 项目: 1 }, 总数: 3 });
  try {
    const 量 = await page.evaluate(() => {
      const 滚 = document.querySelector(".ant-table-content, .ant-table-body") as HTMLElement;
      const 头 = [...document.querySelectorAll("thead th")].map((th) => ({ 字: (th as HTMLElement).innerText.trim(), 截: (() => { const g = document.createRange(); g.selectNodeContents(th); return g.getBoundingClientRect().right > th.getBoundingClientRect().right + 0.5; })() })).filter((x) => x.字);
      const 格 = document.querySelector(".pool-why-cell") as HTMLElement;
      const 标 = [...格.querySelectorAll(".ant-tag")].map((t) => { const r = t.getBoundingClientRect(), c = 格.getBoundingClientRect(); return r.left >= c.left - 0.5 && r.right <= c.right + 0.5 && r.width > 20; });
      const 字 = 格.querySelector(".pool-why-t") as HTMLElement;
      return { 横滚: 滚.scrollWidth > 滚.clientWidth + 1, 页横滚: document.documentElement.scrollWidth > innerWidth, 头, 标, 省略: 字.scrollWidth > 字.clientWidth, 悬停: 格.title, 溢出: 格.scrollWidth > 格.clientWidth + 1 };
    });
    expect(量.横滚).toBe(false);
    expect(量.页横滚).toBe(false);
    expect(量.头.filter((x) => x.截)).toEqual([]);
    expect(量.标.length).toBeGreaterThan(0);
    expect(量.标.every(Boolean)).toBe(true);
    expect(量.省略).toBe(true);
    expect(量.悬停).toContain("某某超长的入池原因");
  } finally { await page.close(); }
});

it("日期筛选占位字用深一级的说明色（不是最浅的 faint）", async () => {
  const { page } = await open();
  try {
    await page.getByRole("button", { name: /更多筛选/ }).click();
    const 色 = await page.locator(".ant-picker.pool-date input").first().evaluate((el) => getComputedStyle(el, "::placeholder").color);
    const 期望 = await page.evaluate(() => { const d = document.createElement("i"); d.style.color = "var(--text-muted)"; document.body.append(d); const c = getComputedStyle(d).color; d.remove(); return c; });
    expect(色).toBe(期望);
  } finally { await page.close(); }
});

it("入池方式下拉：不出搜索框，6 项一次放下不滚动", async () => {
  const { page } = await open();
  try {
    await page.getByLabel("入池方式").click();
    await page.locator(".ant-select-dropdown:not(.ant-select-dropdown-hidden)").waitFor();
    expect(await page.locator(".ant-select-dropdown:not(.ant-select-dropdown-hidden) input").count()).toBe(0);
    const 量 = await page.evaluate(() => { const l = document.querySelector(".ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-dropdown-list-holder") as HTMLElement; return { 滚: l.scrollHeight > l.clientHeight + 1, 项: document.querySelectorAll(".ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option").length }; });
    expect(量.项).toBeGreaterThanOrEqual(6);
    expect(量.滚).toBe(false);
  } finally { await page.close(); }
});

it("渠道运营（没有领取权限）：副标题「公海客户与项目总览（只读）」、隐藏项目名「暂不可见（只读）」；能领取的角色照旧", async () => {
  const 读 = await open({ 只读: true, 能恢复: false, 能分配: false });
  try {
    expect(await 读.page.locator(".page-head p, header p").first().innerText()).toBe("公海客户与项目总览（只读）");
    const 项 = await 读.page.locator("tr[data-row-key='p1']").innerText();
    expect(项).toContain("暂不可见（只读）");
    expect(项).not.toContain("领取后可见");
  } finally { await 读.page.close(); }
  const 销 = await open({ 只读: false, 能恢复: false, 能分配: false });
  try {
    expect(await 销.page.locator("tr[data-row-key='p1']").innerText()).toContain("领取后可见");
    expect(await 销.page.locator(".page-head p, header p").first().innerText()).toBe("没人负责的客户和项目都在这里：领了就归你");
  } finally { await 销.page.close(); }
});

it("分配给同事弹窗：名单区底部有安全内边距，滚到底最后一位完整可见", async () => {
  const { page } = await open({ 多人: 30 });
  try {
    await 勾(page, "c2");
    await 批量条(page).getByRole("button", { name: "分配给同事" }).click();
    const 列 = page.locator(".pool-pick-list");
    await 列.waitFor();
    const 量 = await 列.evaluate((l) => {
      l.scrollTop = l.scrollHeight;
      const 内 = parseFloat(getComputedStyle(l).paddingBottom);
      const 末 = [...l.querySelectorAll(".pool-pick-p")].at(-1)!.getBoundingClientRect(), 框 = l.getBoundingClientRect();
      return { 内, 余: 框.bottom - 末.bottom, 可滚: l.scrollHeight > l.clientHeight };
    });
    expect(量.可滚).toBe(true);
    expect(量.内).toBeGreaterThan(0);
    expect(量.余).toBeGreaterThanOrEqual(量.内 - 1);
  } finally { await page.close(); }
});

