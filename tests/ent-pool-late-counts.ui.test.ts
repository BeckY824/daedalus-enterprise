/**
 * 公海先出行（1214A-06）：行先出来，数字后到。数没到：各池 / 页头 / 分页的数那一格只留固定宽空位、页面上没有「0」；到了填上；取失败写「没取到」。
 * 1214A-06 返工：数的两把键（换池 / 换入池方式不闪）、勾选框随行先摆好、数到了版面不动（占位和数同宽、分页条只摆当前页和箭头）。
 * 时间：行里的时间是一个固定的老时刻，不依赖真实今天。
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import fs from "node:fs";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";

let browser: Browser, bundle: string;
beforeAll(async () => {
  const 插件: Plugin = { name: "pool-late-counts", setup(b) {
    const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
    const 好 = "async()=>({ok:true,updated:0})";
    stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
    stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
    stub(/customers\/pool-actions$/, `const f=${好};export const 领取=f,分配公海=f,撤销公海=f;`);
    stub(/\/projects\/actions$/, 补全动作桩("src/app/(app)/projects/actions.ts", `export const 领取项目=${好};`));
    stub(/^@\/app\/\(app\)\/demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
    stub(/^\.\/actions$/, `const f=${好};export const 标无效客户=f,恢复有效客户=f,分配公海项目=f,撤销公海项目=f;`);
    b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
  } };
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import Pool from '@/app/(app)/pool/PoolView';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import {快捷们} from '@/lib/enterprise/unified-pool';
    const 现在='2000-01-01T00:00:00.000Z';
    const 行=(i)=>({id:'c:'+i,种:'客户',customerId:String(i),projectId:null,客户名:'客户'+i,项目名:null,进程:null,进程明细:null,属性:'线索池',最后跟进:现在,入池时间:现在,创建时间:现在,类:'主动退回',累计:0,入池原因:'退回',快捷:null,原负责人是我:false});
    window.__render=(键,有历史隐藏,hist)=>{
      let 好;
      const 计数=new Promise((res)=>{好=res;});
      const 数据=(o)=>({总数:1234,分项:{客户:1234,项目:0},快捷数:Object.fromEntries(快捷们.map(k=>[k,7])),属性数:{全部:12652,线索池:10000,商机池:2000,订单池:600,客户池:52},隐藏历史数:5,本线数:1200,别线数:34,...(o||{})});
      window.__到=(o)=>好(数据(o));
      window.__败=()=>好(null);
      window.__根=window.__根||createRoot(document.getElementById('root'));
      window.__根.render(<App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}>
        <div style={{display:'flex'}}><main style={{flex:1,minWidth:0,padding:12}}>
          <Pool 行={[行(1),行(2),行(3)]} 当前页={1} pageSize={20} 截断={false} 库里有 计数={计数} 计数键={键} 有历史隐藏={有历史隐藏} 有分线 filters={{keyword:'',attr:'',quick:'',sort:'',hist:hist||''}} 能分配 users={[]} 持有={null}/>
        </main></div></BusinessProvider></App>);
    };
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, loader: { ".css": "empty" }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [插件], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 页面样式 = fs.readFileSync(path.resolve("src/app/(app)/pool/pool-page.css"), "utf8");
type W = { __render: (键?: { 池: string; 总: string }, 有历史隐藏?: boolean, hist?: string) => void; __到: (o?: object) => void; __败: () => void };
const 开 = async (w: number, 键 = { 池: "p1", 总: "t1" }, 有历史隐藏 = false): Promise<{ page: Page; errors: string[] }> => {
  const page = await browser.newPage({ viewport: { width: w, height: 900 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://route.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://route.test/pool"); await page.addStyleTag({ content: 读全局样式() }); await page.addStyleTag({ content: 页面样式 }); await page.addScriptTag({ content: bundle });
  await page.evaluate(([k, h]) => (window as unknown as W).__render(k as { 池: string; 总: string }, h as boolean), [键, 有历史隐藏] as const);
  return { page, errors };
};
const 重画 = (page: Page, 键: { 池: string; 总: string }, 有历史隐藏 = false) => page.evaluate(([k, h]) => (window as unknown as W).__render(k as { 池: string; 总: string }, h as boolean), [键, 有历史隐藏] as const);
const 到 = (page: Page) => page.evaluate(() => (window as unknown as W).__到());
const 池们 = (page: Page) => page.locator(".pool-seg").evaluateAll(es => es.map(e => { const r = e.getBoundingClientRect(); return [Math.round(r.left * 10) / 10, Math.round(r.width * 10) / 10]; }));
const 文字 = async (page: Page, sel: string) => (await page.locator(sel).first().innerText()).replace(/\s+/g, " ");

it("数没到：行先在、数的位置是空格不是 0；到了填上；各处的数格宽度不撑开版面（五位数）", async () => {
  const { page, errors } = await 开(1440);
  try {
    await page.locator("tbody tr", { hasText: "客户1" }).first().waitFor();
    // 没到：池子行和页头没有数字、没有「0」；占位格在
    expect(await page.locator(".pool-n-wait").count()).toBeGreaterThan(3);
    expect(await 文字(page, ".pool-pools")).not.toMatch(/\d/);
    expect(await page.locator(".pool-head-n").innerText()).not.toMatch(/\d/);
    expect(await page.locator("body").innerText()).not.toContain("没取到");
    const 前池 = await 池们(page);
    const 前总 = await page.locator(".ant-pagination-total-text").evaluate(e => { const r = e.getBoundingClientRect(); return [r.left, r.width, e.closest(".ant-pagination")!.getBoundingClientRect().height]; });
    const 前汇总 = await page.locator('[data-testid="pool-line-split"]').evaluate(e => e.getBoundingClientRect().width);
    await 到(page);
    await page.locator(".pool-head-n", { hasText: "12,652" }).waitFor();
    expect(await page.locator(".pool-n-wait").count()).toBe(0);
    expect(await 文字(page, ".pool-pools")).toContain("线索池 10,000");
    expect(await page.locator('[data-testid="pool-line-split"]').innerText()).toContain("1,200");
    // 前后宽度差不超过 1 像素（占位和到了的数同一个最小宽，数字等宽）：每个池、分页的「共 N 位」、本线别线那行
    const 后池 = await 池们(page);
    expect(后池.length).toBe(前池.length);
    后池.forEach((b, i) => { expect(Math.abs(b[0] - 前池[i][0]), `池 ${i} 左`).toBeLessThanOrEqual(1); expect(Math.abs(b[1] - 前池[i][1]), `池 ${i} 宽`).toBeLessThanOrEqual(1); });
    const 后总 = await page.locator(".ant-pagination-total-text").evaluate(e => { const r = e.getBoundingClientRect(); return [r.left, r.width, e.closest(".ant-pagination")!.getBoundingClientRect().height]; });
    expect(Math.abs(后总[0] - 前总[0])).toBeLessThanOrEqual(1);
    expect(Math.abs(后总[1] - 前总[1]), "分页「共 N 位」宽").toBeLessThanOrEqual(1);
    expect(Math.abs(后总[2] - 前总[2]), "分页条高（固定一行）").toBeLessThanOrEqual(1);
    expect(Math.abs((await page.locator('[data-testid="pool-line-split"]').evaluate(e => e.getBoundingClientRect().width)) - 前汇总)).toBeLessThanOrEqual(1);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("数没到：分页条只摆当前页和前后箭头，下一页能点；到了摆全", async () => {
  const { page, errors } = await 开(1440);
  try {
    await page.locator("tbody tr", { hasText: "客户1" }).first().waitFor();
    const 可见页码 = () => page.locator(".ant-pagination-item").evaluateAll(es => es.filter(e => getComputedStyle(e).display !== "none").map(e => e.textContent));
    expect(await 可见页码()).toEqual(["1"]);
    expect(await page.locator(".ant-pagination-next").getAttribute("aria-disabled")).not.toBe("true");
    expect(await page.locator(".ant-pagination-prev").getAttribute("aria-disabled")).toBe("true");
    expect(await 文字(page, ".ant-pagination-total-text")).toMatch(/^共\s*行，其中\s*行是别的业务线、只显示名称$/); // 本页是按业务线（别线数先留位置）：数没到时页脚两处数格都占位，数到了不挪位（1214A）
    await 到(page);
    await page.locator(".ant-pagination-total-text", { hasText: "1,234" }).waitFor();
    expect((await 可见页码()).length).toBeGreaterThan(3);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("数取失败：写「没取到」，不写 0；分页条还能往后翻", async () => {
  const { page, errors } = await 开(1440);
  try {
    await page.locator("tbody tr", { hasText: "客户1" }).first().waitFor();
    await page.evaluate(() => (window as unknown as W).__败());
    await page.locator(".pool-n-fail").first().waitFor();
    const 字 = await 文字(page, ".pool-pools");
    expect(字).toContain("没取到");
    expect(字).not.toMatch(/\d/);
    expect(await page.locator(".ant-pagination-next").getAttribute("aria-disabled")).not.toBe("true");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("换池 / 换入池方式（总键变、池键没变）：四个池的数留着不闪，只有总数那一组回到空格；池键变了才整体回到空格", async () => {
  const { page, errors } = await 开(1440);
  try {
    await page.locator("tbody tr", { hasText: "客户1" }).first().waitFor();
    await 到(page);
    await page.locator(".pool-head-n", { hasText: "12,652" }).waitFor();
    // 换池：总键变、池键没变、新的数还没到
    await 重画(page, { 池: "p1", 总: "t2" });
    await page.locator(".pool-line-split .pool-n-wait").first().waitFor();
    expect(await 文字(page, ".pool-pools")).toContain("线索池 10,000");
    expect(await 文字(page, ".pool-head-n")).toContain("12,652");
    expect(await page.locator(".pool-pools .pool-seg .pool-n-wait").count(), "四个池的数不空").toBe(0);
    expect(await page.locator(".pool-pools .pool-bin .pool-n-wait").count(), "回收站的数跟池和入池方式变，换池时空").toBe(1);
    expect(await page.locator(".ant-pagination:has(.pool-pg-wait)").count()).toBe(1);
    // 换排序 / 保存后刷新（两把键都没变、新的数还没到）：什么都不空
    await 到(page);
    await page.locator(".pool-line-split .pool-n-wait").first().waitFor({ state: "detached" });
    await 重画(page, { 池: "p1", 总: "t2" });
    expect(await page.locator(".pool-n-wait").count()).toBe(0);
    expect(await 文字(page, ".pool-line-split")).toContain("1,200");
    // 换关键词（池键变）：池子上的数也回到空格
    await 重画(page, { 池: "p2", 总: "t3" });
    await page.locator(".pool-pools .pool-n-wait").first().waitFor();
    expect(await 文字(page, ".pool-pools")).not.toMatch(/\d/);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("「显示历史导入」勾选框：库里有历史隐藏就随行先摆好，数没到只空后面那句；数到了框不动；没有就不摆", async () => {
  const { page, errors } = await 开(1440, { 池: "p1", 总: "t1" }, true);
  try {
    await page.locator("tbody tr", { hasText: "客户1" }).first().waitFor();
    const 框 = page.locator(".pool-hist");
    await 框.waitFor();
    expect(await page.locator('[data-testid="pool-hist-n"]').count()).toBe(0);
    const 前 = await 框.evaluate(e => e.getBoundingClientRect().left);
    // 勾一下后服务端按新筛选重画（池键变、新的数还没到）：框不能自己先消失再出现
    await 重画(page, { 池: "p3", 总: "t3" }, true);
    await page.locator(".pool-pools .pool-n-wait").first().waitFor();
    expect(await 框.count()).toBe(1);
    expect(await page.locator('[data-testid="pool-hist-n"]').count()).toBe(0);
    await 到(page);
    await page.locator('[data-testid="pool-hist-n"]').waitFor();
    expect(Math.abs((await 框.evaluate(e => e.getBoundingClientRect().left)) - 前), "数到了勾选框不挪位").toBeLessThanOrEqual(1);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
  const 没 = await 开(1440, { 池: "p1", 总: "t1" }, false);
  try {
    await 没.page.locator("tbody tr", { hasText: "客户1" }).first().waitFor();
    expect(await 没.page.locator(".pool-hist").count()).toBe(0);
    await 到(没.page);
    await 没.page.locator(".pool-head-n", { hasText: "12,652" }).waitFor();
    expect(await 没.page.locator(".pool-hist").count()).toBe(0);
  } finally { await 没.page.close(); }
});

it("「显示历史导入」勾着 → 取消：服务端新行还没到时框不先消失（filters.hist 还是 1），新行到了（hist 清空、库里没有历史隐藏）才收", async () => {
  const { page, errors } = await 开(1440, { 池: "p1", 总: "t1" }, false);
  try {
    await page.locator("tbody tr", { hasText: "客户1" }).first().waitFor();
    expect(await page.locator(".pool-hist").count()).toBe(0);
    // 勾着（地址带 hist=1、库里这次没有隐藏标记）：框在
    await page.evaluate(() => (window as unknown as W).__render({ 池: "p2", 总: "t2" }, false, "1"));
    await page.locator(".pool-hist").waitFor();
    // 点掉勾：本地先清、页面 filters 还是 hist=1（新行没到）——框不能先消失
    await page.locator(".pool-hist input[type=checkbox]").click();
    await page.waitForTimeout(150);
    expect(await page.locator(".pool-hist").count(), "取消勾选后新行没到，框还在").toBe(1);
    expect(await page.locator(".pool-hist input[type=checkbox]").isChecked()).toBe(false);
    // 新行到了：hist 清空、库里没有历史隐藏标记，才收
    await page.evaluate(() => (window as unknown as W).__render({ 池: "p3", 总: "t3" }, false, ""));
    await page.waitForFunction(() => document.querySelectorAll(".pool-hist").length === 0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("手机宽（390）：数没到和到了都不出横向滚动，池子下拉里占位不撑破", async () => {
  const { page, errors } = await 开(390);
  try {
    await page.locator("tbody tr", { hasText: "客户1" }).first().waitFor({ state: "attached" });
    const 横滚 = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(await 横滚()).toBeLessThanOrEqual(1);
    await 到(page);
    await page.locator(".pool-n-num").first().waitFor();
    expect(await 横滚()).toBeLessThanOrEqual(1);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
