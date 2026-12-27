/**
 * 客户页项目切换条 + 全站焦点（T-0901，用户 12-23：「完全禁止这种框出现」）：真浏览器里逐帧量，画面上没有蓝圈。
 *   切换条：落地（?project=）、鼠标切、键盘切、按过键再点、切回窗口、后退、触屏，深浅两色
 *   可点的：左栏链接、antd 按钮（含点按水波）、分段、勾选、页码、能滚动的区域、程序聚焦的容器；键盘走到叠浅灰
 *   正在打字的输入框细边照旧
 * 12-07 二轮：项目切换条（圆角胶囊，没有「更多」下拉）：项目多了横向滚动，点哪颗 replace 到 ?project=<点的那个>、不滚动
 */
import { 读全局样式, 读样式文件 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";

let browser: Browser, 包: string;
const 桩: Plugin = { name: "flash", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(u,o){(window.__换??=[]).push([u,o])}});export const useSearchParams=()=>new URLSearchParams(location.search);");
  stub(/^next\/link$/, "export default function L({prefetch,scroll,replace,href,...p}){return <a href={href} {...p} onClick={e=>{e.preventDefault();(window.__换??=[]).push([href,{scroll}])}}/>}");
  stub(/projects\/\[id\]\/ProjectDetail$/, "export default function D(){return null}");
  stub(/projects\/\[id\]\/ProjectFold$/, "export const FoldSplit=()=>null,ProjectFold=({children})=>children,模块钮色={};");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  包 = (await build({ stdin: { contents: `
    import React from 'react';import AntdConfig from '@/components/AntdConfig';import {Button,Checkbox,Input,Pagination,Segmented} from 'antd';import {createRoot} from 'react-dom/client';
    import {ProjectSwitch} from '@/app/(app)/customers/[id]/ProjectZone';
    const root=createRoot(document.getElementById('root'));
    const 长='某某超长贸易进出口有限公司年度框架采购项目'.repeat(3);
    window.__render=({个数,当前,宽=640})=>{
      const 页签们=[{id:'p1',name:'项目一',节点:'报价',阶段:'商机'},{id:'p2',name:长,节点:'线索验证',阶段:'线索'},{id:'p3',name:'第三个'+长,节点:'报价',阶段:'商机'}].slice(0,个数);
      root.render(<div style={{width:宽}}><ProjectSwitch 数据={{customerId:'c1',页签们,锁数:0}} 当前id={当前}/></div>);
    };
    window.__场=(名们)=>{const 场=()=>{const [当前,set]=React.useState('p1');React.useEffect(()=>{const f=()=>set(new URLSearchParams(location.search).get('project')??'p1');window.addEventListener('popstate',f);window.__到=(u)=>{history.pushState(null,'',u);f()};return()=>window.removeEventListener('popstate',f)},[]);
      return <AntdConfig><nav className='rail' style={{height:56,minHeight:0}}><a className='rail-item on' id='nav' href='#x' onClick={e=>e.preventDefault()}>客户</a></nav>
        <div style={{width:640}} onClick={e=>{const a=e.target.closest('[role=tab][href]');if(a)window.__到(a.getAttribute('href'))}}><ProjectSwitch 数据={{customerId:'c1',页签们:名们.map((name,i)=>({id:'p'+(i+1),name,节点:'线索验证',阶段:'线索'})),锁数:0}} 当前id={当前}/></div>
        <Button id='btn'>普通</Button><Button id='pri' type='primary'>主要</Button><Checkbox id='chk'>勾</Checkbox><Segmented options={['列表','看板']}/><Pagination total={50}/>
        <div id='scr' style={{height:40,overflow:'auto'}}><div style={{height:200}}>长</div></div><div id='box' tabIndex={-1}>容器</div><Input id='inp'/></AntdConfig>};
      root.render(<场/>)};
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [桩], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(查: string, p: { 个数: number; 当前: string; 宽?: number }, reducedMotion: "reduce" | "no-preference" = "no-preference") {
  const page = await browser.newPage({ viewport: { width: 1280, height: 600 }, reducedMotion }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://flash.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto(`http://flash.test/customers/c1${查}`); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: 包 });
  await page.evaluate(x => (window as unknown as { __render: (x: object) => void }).__render(x), p);
  await page.locator(".cd-pj").waitFor();
  return { page, errors };
}

it("放不下就横向滚动（没有「更多」下拉）：点哪颗胶囊就 replace 到 ?project=<那个>、不滚动，点的就是那一个", async () => {
  const { page, errors } = await 开("?project=p1", { 个数: 3, 当前: "p1", 宽: 260 });
  try {
    expect(await page.locator(".cd-pj-more").count()).toBe(0);
    const 排 = page.locator(".cd-pj-pills");
    // 三颗都在，排放不下时自己横滚、页面不横滚
    expect(await page.locator(".cd-pj-pills [role=tab]").count()).toBe(3);
    expect(await 排.evaluate((e) => e.scrollWidth > e.clientWidth)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const 三 = page.locator('.cd-pj-pills [role=tab][href*="p3"]');
    await 三.scrollIntoViewIfNeeded();
    await 三.click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __换?: [string, { scroll?: boolean }][] }).__换 ?? [])).toEqual([["/customers/c1?project=p3", { scroll: false }]]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

/** 页面里装逐帧量：outline / 有扩散无模糊的影 / 四边边框是蓝的都记下，连伪元素；正在打字的 .ant-input 不算 */
const 装量 = () => {
  const 笔 = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
  const 记 = new Map<string, boolean>();
  const 蓝 = (c: string) => { if (!记.has(c)) { 笔.clearRect(0, 0, 1, 1); 笔.fillStyle = c; 笔.fillRect(0, 0, 1, 1); const [r, g, b, a] = 笔.getImageData(0, 0, 1, 1).data; 记.set(c, a > 12 && b > r + 25 && b >= g); } return 记.get(c)!; };
  const 出 = new Set<string>();
  // 12-26 定：当前页码和小筛选一样「黑字 + 外圈框」，框色只能是 --brand-line；换别的蓝照记
  const 探 = document.body.appendChild(document.createElement("i"));
  探.style.color = "var(--brand-line)";
  const 当前页框 = (e: Element, s: CSSStyleDeclaration) => e.matches(".ant-pagination-item-active") && s.borderTopColor === getComputedStyle(探).color;
  const 帧 = () => {
    for (const e of document.querySelectorAll("body *")) for (const p of [null, "::before", "::after"]) {
      if (e.matches(".ant-input, .ant-checkbox, .ant-checkbox *")) continue;
      const s = getComputedStyle(e, p);
      if (p && (s.content === "none" || s.content === "normal")) continue;
      if (s.display === "none" || s.visibility === "hidden" || Number(s.opacity) < 0.02) continue;
      const 名 = `${e.tagName}.${e.getAttribute("class") ?? ""}${p ?? ""}`;
      if (s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0) 出.add(`${名} outline ${s.outlineWidth}`);
      for (const m of s.boxShadow.matchAll(/((?:rgba?|color|oklab)\([^)]*\)) 0px 0px 0px ([\d.]+)px/g)) if (Number(m[2]) > 0 && 蓝(m[1])) 出.add(`${名} 影`);
      if (!e.matches(".ant-btn-primary") && !当前页框(e, s) && (["Top", "Right", "Bottom", "Left"] as const).every((k) => parseFloat(s[`border${k}Width`]) > 0 && 蓝(s[`border${k}Color`]))) 出.add(`${名} 边`);
    }
    requestAnimationFrame(帧);
  };
  帧();
  (window as unknown as { __取: () => string[] }).__取 = () => { const r = [...出]; 出.clear(); return r; };
};

for (const [模, 深, 触] of [["浅色", false, false], ["深色", true, false], ["触屏 390", false, true]] as const) it(`T-0901 ${模}：怎么切项目、怎么拿到焦点，画面上都没有蓝圈`, async () => {
  const ctx = await browser.newContext({ viewport: { width: 触 ? 390 : 1000, height: 600 }, hasTouch: 触 });
  const page = await ctx.newPage(); page.setDefaultTimeout(5000);
  const 图 = process.env.T0901_SHOT;
  try {
    await page.route("http://flash.test/**", r => r.fulfill({ contentType: "text/html", body: "<!doctype html><meta charset='utf-8'><div id='root'></div>" }));
    await page.goto("http://flash.test/customers/c1?project=p1");
    await page.addStyleTag({ content: 读全局样式() + 读样式文件("dark.css") + 读样式文件("antd-dark.css") });
    if (深) await page.evaluate(() => document.documentElement.setAttribute("data-mode", "dark"));
    await page.addScriptTag({ content: 包 });
    await page.evaluate(() => (window as unknown as { __场: (x: string[]) => void }).__场(["造数项目P01a", "造数项目P01b"]));
    await page.locator(".cd-pj-pill").first().waitFor();
    await page.evaluate(装量);
    const 签 = page.locator(".cd-pj-pill");
    const 坏: Record<string, string[]> = {};
    const 量 = async (名: string, f: () => Promise<unknown>) => {
      await f(); await page.waitForTimeout(350);
      const r = await page.evaluate(() => (window as unknown as { __取: () => string[] }).__取());
      if (图) await page.screenshot({ path: `${图}-${模}-${名}.png`, clip: { x: 0, y: 0, width: 触 ? 390 : 680, height: 260 } });
      if (r.length) 坏[名] = r;
    };
    const 点 = (l: ReturnType<typeof page.locator>) => (触 ? l.tap() : l.click());
    const 到 = (u: string) => page.evaluate((x) => (window as unknown as { __到: (u: string) => void }).__到(x), u);
    await 量("落地", async () => {});
    await 量("点第二颗", () => 点(签.nth(1)));
    expect(await 签.nth(1).getAttribute("aria-selected")).toBe("true");
    await 量("后退", () => page.goBack());
    await 量("换地址落地", () => 到("/customers/c1?project=p2"));
    await 量("点左栏", () => 点(page.locator("#nav")));
    await 量("点左栏后按 Shift", () => page.keyboard.press("Shift"));
    await 量("按过键再切项目", () => 点(签.nth(0)));
    await 量("切后按 Shift", () => page.keyboard.press("Shift"));
    await 量("切回窗口", async () => { const q = await ctx.newPage(); await q.close(); await page.bringToFront(); });
    await 量("点按钮", () => 点(page.locator("#btn")));
    await 量("点主按钮", () => 点(page.locator("#pri")));
    await 量("点分段", () => 点(page.locator(".ant-segmented-item").nth(1)));
    await 量("程序聚焦容器", () => page.evaluate(() => document.getElementById("box")!.focus()));
    await 量("键盘走一圈", async () => {
      await page.locator("#nav").focus();
      for (let i = 0; i < 18; i++) { await page.keyboard.press("Tab"); await page.waitForTimeout(40); }
    });
    expect(坏).toEqual({});
    // 键盘走到的看得出来：浅灰底叠在上面；选中那颗字下蓝线留着、浅灰照叠（12-26 切换条改字下蓝线）
    const 底 = (s: string) => page.evaluate((x) => { const e = document.querySelector<HTMLElement>(x)!; e.focus(); return getComputedStyle(e).backgroundImage; }, s);
    await page.keyboard.press("Tab");
    expect(await 底("#pri")).toContain("linear-gradient");
    const 浅灰 = await 底(".cd-pj-pill:not(.on)");
    expect(浅灰).toContain("linear-gradient");
    const 选中 = await 底(".cd-pj-pill.on");
    expect(选中).toMatch(/^linear-gradient\(rgb\((10, 102, 216|107, 149, 255)\), rgb\(/); // 品牌蓝线（浅 / 深）
    expect(选中.endsWith(`, ${浅灰}`), 选中).toBe(true);
    // 正在打字的输入框细边照旧
    expect(await page.evaluate(() => { const e = document.getElementById("inp")!; e.focus(); return new Promise((r) => setTimeout(() => r(getComputedStyle(e).boxShadow), 400)); })).not.toBe("none");
  } finally { await ctx.close(); }
}, 60_000);
