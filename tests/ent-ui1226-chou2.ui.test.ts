/**
 * UI-1226 看图修·丑二：离职交接返回与手机卡片、项目附件来源与关联客户卡头、手机可点高度、成员抽屉底栏。
 * 量真元素：位置、尺寸、点得到的高度（elementFromPoint，含伪元素热区）、底色
 */
import { 读全局样式 } from "./css-read";
import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, 包: string;
const plugin: Plugin = { name: "chou2", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}export const useLinkStatus=()=>({pending:false});");
  stub(/settings\/actions$/, "export const deactivateUser=async()=>({ok:true});");
  stub(/customer-detail-actions$|^\.\/actions$/, "const 好=async()=>({ok:true});export const 交接分线=async()=>({ok:true}),交接客户=好,交接项目=好,交接全部=好,交接平均=好,交接人工指定=好;");
  stub(/handover-actions$/, "export const 确认交接=async()=>({ok:true}),撤回交接=确认交接,拒收交接=确认交接,改接手人=确认交接;");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  包 = (await build({
    stdin: { loader: "tsx", resolveDir: process.cwd(), contents: `
      import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider,Button,Card,Input,Segmented,Select} from 'antd';
      import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
      import HandoverView from '@/app/(app)/projects/handover/HandoverView';
      const 人们=[{id:'a',name:'离职甲',上级:'上级',交接中:false,单条等确认:0,客户:[{id:'c1',name:'示例客户',项目数:1}],项目:[],其余:{线索:0,渠道:0,主渠道:0,待办:0}}];
      const 画=(x)=>createRoot(document.getElementById('root')).render(<ConfigProvider><App><BusinessProvider value={DEFAULT_BUSINESS}>{x}</BusinessProvider></App></ConfigProvider>);
      window.__handover=()=>画(<HandoverView 人们={人们} 候选={[{id:'x',name:'接手甲'}]} 项目模式 系统管理员 下属={[]}/>);
      const 间={margin:'40px 20px'};
      window.__hit=()=>画(<div>
        <div style={间}><Button id="b">取消</Button></div>
        <div style={间}><Select id="s" style={{width:200}} options={[{value:'1',label:'甲'}]} placeholder="选"/></div>
        <div style={间}><Segmented options={['甲','乙']}/></div>
        <div style={间}><Select id="c" style={{width:200}} allowClear value="1" options={[{value:'1',label:'甲'}]}/></div>
        <div style={间}><button className="dock-x">x</button></div>
        <div style={间}><button className="member-name-btn" style={{height:30}}>顾</button></div>
        <div style={间}><span className="kit-metric-k"><button className="sc-info">i</button></span></div>
      </div>);
      window.__side=()=>画(<div>
        <aside className="cd-side" style={{width:238}}><div className="proj-fold"><Card title={<span className="mod-t"><span className="mod-t-n">项目关联客户</span><span className="mod-cnt">（1）</span></span>} extra={<Button type="text" size="small">+ 关联</Button>}>x</Card><button className="proj-fold-btn">v</button></div></aside>
        <div style={{width:200}}><div className="proj-att-src">来自沟通：<Button type="link" size="small" className="proj-att-link">某某某 · 2000-01-01 08:55 电话里确认了现状</Button></div></div>
      </div>);
      window.__foot=()=>画(<div className="ant-drawer-body"><div className="member-drawer-foot"><Button>关闭</Button></div></div>);
    ` }, bundle: true, write: false, format: "iife", jsx: "automatic",
    alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent",
  })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(width: number, 画: string): Promise<Page> {
  const 手机 = width < 768;
  const page = await (await browser.newContext({ viewport: { width, height: 900 }, isMobile: 手机, hasTouch: 手机 })).newPage(); page.setDefaultTimeout(5000);
  await page.route("http://src.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><meta name='viewport' content='width=device-width'><div id='root'></div>" }));
  await page.goto("http://src.test");
  await page.addStyleTag({ content: 读全局样式() });
  for (const f of ["src/app/(app)/projects/handover/handover.css", "src/app/(app)/settings/settings-drawer.css"]) await page.addStyleTag({ content: fs.readFileSync(f, "utf8") });
  await page.addScriptTag({ content: 包 });
  await page.evaluate((n) => (window as unknown as Record<string, () => void>)[n](), 画);
  return page;
}

it("离职交接：返回链接用公用页头那一种，灰字、图标和字隔开", async () => {
  for (const w of [1440, 390]) {
    const page = await 开(w, "__handover");
    const 回 = page.getByTestId("handover-back");
    await 回.waitFor();
    expect(await 回.getAttribute("class")).toBe("back-to-list");
    expect(await 回.evaluate((e) => !!e.closest(".page-head-back"))).toBe(true);
    const 图 = (await 回.locator(".anticon").boundingBox())!, 字 = (await 回.locator(".back-to-list-t").boundingBox())!;
    expect(字.x - 图.x - 图.width).toBeGreaterThanOrEqual(4);
    await page.context().close();
  }
}, 60_000);

it("离职交接 390：客户行是一张卡，没有表头，项目数写在名字下面一行", async () => {
  const page = await 开(390, "__handover");
  await page.locator(".ls-ho-name").waitFor();
  expect(await page.locator(".ant-table-thead").first().isVisible()).toBe(false);
  const 名 = (await page.locator(".ls-ho-name").boundingBox())!;
  const 数 = (await page.locator("td[data-label='项目']").boundingBox())!;
  expect(数.y).toBeGreaterThanOrEqual(名.y + 名.height - 1);
  expect(数.width).toBeGreaterThan(200);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.context().close();
}, 60_000);

it("右栏 238 宽：关联客户标题写全；来自沟通标签一行、链接在下一行", async () => {
  const page = await 开(1440, "__side");
  const 题 = page.locator(".ant-card-head-title");
  await 题.waitFor();
  expect(await 题.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
  const r = await page.locator(".proj-att-src").evaluate((e) => {
    const 文 = document.createRange(); 文.selectNode(e.firstChild!);
    return { 行数: 文.getClientRects().length, 底: 文.getBoundingClientRect().bottom, 链顶: e.querySelector("a,button")!.getBoundingClientRect().top, 超: e.scrollWidth - e.clientWidth };
  });
  expect(r.行数).toBe(1);
  expect(r.链顶).toBeGreaterThanOrEqual(r.底 - 3);
  expect(r.超).toBeLessThanOrEqual(0);
  await page.context().close();
}, 60_000);

it("390 触屏：钮、下拉、胶囊分段、清除叉、面板头部钮、成员行、ⓘ 点得到的高度够 44", async () => {
  const page = await 开(390, "__hit");
  await page.locator("#b").waitFor();
  const 量 = (选: string) => page.locator(选).first().evaluate((el) => {
    el.scrollIntoView({ block: "center" });
    const r = el.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
    const 中 = (yy: number) => { const h = document.elementFromPoint(x, yy); return !!h && el.contains(h); };
    let u = 0, d = 0; while (u < 30 && 中(y - u - 1)) u++; while (d < 30 && 中(y + d + 1)) d++;
    return u + d + 1;
  });
  const 得: Record<string, number> = {};
  for (const s of ["#b", ".ant-select", ".ant-segmented-item", ".ant-select-clear", ".dock-x", ".member-name-btn", ".sc-info"]) 得[s] = await 量(s);
  expect(Object.entries(得).filter(([, h]) => h < 43)).toEqual([]);
  // 看上去的大小不变
  expect((await page.locator("#b").boundingBox())!.height).toBeLessThan(40);
  await page.context().close();
}, 60_000);

it("成员抽屉底栏不透明", async () => {
  const page = await 开(1440, "__foot");
  await page.locator(".member-drawer-foot").waitFor();
  const 色 = await page.locator(".member-drawer-foot").evaluate((e) => getComputedStyle(e).backgroundColor);
  expect(色).toMatch(/^rgb\(/);
  await page.context().close();
}, 60_000);
