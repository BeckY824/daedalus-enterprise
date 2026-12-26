import { 读全局样式 } from "./css-read";
// UI 三改丙二：点钮出来的面板左边＝钮左边、离钮 4、不带小三角，靠右屏边才右对右；下拉选中项是离面板左右各 4 的圆角块。
// POP_ENGINE=chromium,webkit 两个内核都跑（用户用 Safari）；POP_SHOTS_DIR 给了才出图
import { afterAll, beforeAll, expect, it } from "vitest";
import { build } from "esbuild";
import os from "node:os";
import path from "node:path";
import { chromium, webkit, type Browser, type Page } from "playwright";

const 内核们 = (process.env.POP_ENGINE ?? "chromium").split(",");
const 浏览器: Record<string, Browser> = {}; let js: string;
beforeAll(async () => {
  js = (await build({ stdin: { loader: "tsx", resolveDir: process.cwd(), contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,Select,Dropdown,Cascader,Button} from 'antd';
    import AntdConfig from '@/components/AntdConfig';import FilterSelect from '@/components/FilterSelect';import PoolRatingChip from '@/components/PoolRatingChip';
    import {useCustomFilters} from '@/components/CustomFilters';
    const 项=(n)=>Array.from({length:n},(_,i)=>({value:'v'+i,label:'沟通方式 '+(i+1)}));
    const 级联=[{value:'a',label:'华东',children:[{value:'a1',label:'杭州'}]},{value:'b',label:'华南'}];
    const 评级={级:'A',分:80,依据:[{项:'需求',分:30,话:'说清了'}],先核对:false};
    function P(){const {更多按钮}=useCustomFilters('customers',['级别','客户类型','国家'].map(n=>({键:n,名:n,宽:140,默认外露:false,有值:false,渲染:(style)=><FilterSelect style={style} placeholder={'全部'+n} options={[]}/>})));
      const w=innerWidth;
      return <div style={{padding:'16px'}} >
        <div className="list-bar" style={{display:'flex',gap:12,marginBottom:420}}>{更多按钮}<span id="rate"><PoolRatingChip 评级={评级}/></span></div>
        <div style={{display:'flex',gap:12,marginBottom:420}}>
          <span id="short"><Select style={{width:160}} defaultValue="v1" options={项(5)}/></span>
          <span id="long"><Select style={{width:160}} defaultValue="v1" options={项(30)}/></span>
        </div>
        <div style={{display:'flex',gap:12,marginBottom:420}}>
          <span id="menu"><Dropdown trigger={['click']} menu={{items:[{key:'1',label:'改名'},{key:'2',label:'删除'}],selectedKeys:['1']}}><Button>更多</Button></Dropdown></span>
          <span id="cas"><Cascader style={{width:160}} options={级联} defaultValue={['b']}/></span>
          <span id="fp"><FilterSelect style={{width:160}} value="v1" options={项(30)} placeholder="全部负责人"/></span>
        </div>
        <div id="edge" style={{display:'flex',justifyContent:'flex-end',marginBottom:420}}><PoolRatingChip 评级={评级}/></div>
      </div>}
    window.__go=()=>createRoot(document.getElementById('root')).render(<AntdConfig><App><P/></App></AntdConfig>);
  ` }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" }, logLevel: "error" })).outputFiles[0].text;
  for (const k of 内核们) 浏览器[k] = k === "webkit" ? await webkit.launch({ executablePath: os.homedir() + "/Library/Caches/ms-playwright/webkit-2227/pw_run.sh" }) : await chromium.launch({ ignoreDefaultArgs: ["--hide-scrollbars"] });
}, 120_000);
afterAll(async () => { for (const b of Object.values(浏览器)) await b.close(); });

async function 开页(内核: string, w: number) {
  const page = await 浏览器[内核].newPage({ viewport: { width: w, height: 900 } }); page.setDefaultTimeout(8000);
  await page.route("http://src.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://src.test/"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: js });
  await page.evaluate(() => (window as never as { __go(): void }).__go());
  return page;
}
async function 点开(page: Page, 钮: string, 层: string, 图: string, 内核: string) {
  await page.locator(钮).click(); await page.locator(层).last().waitFor(); await page.waitForTimeout(500);
  if (process.env.POP_SHOTS_DIR) await page.screenshot({ path: `${process.env.POP_SHOTS_DIR}/丙二-${内核}-${图}-${page.viewportSize()!.width}.png` });
}
/** 面板（看得见的白底框）相对触发框的位置 */
const 位置 = (page: Page, 钮: string, 层: string) => page.evaluate(([钮, 层]) => {
  const b = document.querySelector(钮)!.getBoundingClientRect(); const all = document.querySelectorAll(层); const p = all[all.length - 1].getBoundingClientRect();
  return { 左差: Math.round(p.left - b.left) || 0, 右差: Math.round(p.right - b.right) || 0, 缝: Math.round(p.top - b.bottom), 三角: document.querySelectorAll(".ant-popover-arrow").length };
}, [钮, 层]);
/** 选中块到面板左右边的距离、圆角 */
const 选中块 = (page: Page, 面板: string, 项: string) => page.evaluate(([面板, 项]) => {
  const p = document.querySelector(面板)!.getBoundingClientRect(); const e = document.querySelector(项)!; const r = e.getBoundingClientRect();
  return { 左: Math.round(r.left - p.left), 右: Math.round(p.right - r.right), 角: parseFloat(getComputedStyle(e).borderTopLeftRadius) };
}, [面板, 项]);

for (const 内核 of 内核们) for (const w of [1440, 390]) {
  for (const [名, 钮, 层] of [["更多筛选", "[data-cf-more]", ".ant-popover-container"], ["评级气泡", "#rate button", ".ant-popover-container"]]) it(`${内核} ${w} ${名}：左对左、离钮 4、没有小三角`, async () => {
    const page = await 开页(内核, w); await 点开(page, 钮, 层, 名, 内核);
    const r = await 位置(page, 钮, 层); await page.close();
    expect(Math.abs(r.左差)).toBeLessThanOrEqual(1); expect(r).toMatchObject({ 缝: 4, 三角: 0 });
  }, 30_000);
  it(`${内核} ${w} 靠右屏边：右对右`, async () => {
    const page = await 开页(内核, w); await 点开(page, "#edge button", ".ant-popover-container", "靠右", 内核);
    const r = await 位置(page, "#edge button", ".ant-popover-container"); await page.close();
    expect(r).toMatchObject({ 右差: 0, 缝: 4, 三角: 0 });
  }, 30_000);
  it(`${内核} ${w} 更多筛选：框左右留白相等、底部 12`, async () => {
    const page = await 开页(内核, w); await 点开(page, "[data-cf-more]", ".ant-popover-container", "留白", 内核);
    const r = await page.evaluate(() => {
      const p = document.querySelector(".ant-popover-container")!.getBoundingClientRect(); const k = [...document.querySelectorAll(".cf-more-scroll .ant-select")].map((x) => x.getBoundingClientRect());
      const 末 = [...document.querySelectorAll(".cf-more-scroll button")].at(-1)!.getBoundingClientRect();
      return { 左: Math.round(k[0].left - p.left), 右: Math.round(p.right - k[0].right), 底: Math.round(p.bottom - 末.bottom) };
    }); await page.close();
    console.log(内核, w, JSON.stringify(r));
    expect(Math.abs(r.左 - r.右)).toBeLessThanOrEqual(1); expect(r.底).toBe(12);
  }, 30_000);
  for (const [id, 图] of [["short", "选择框短"], ["long", "选择框长"]]) it(`${内核} ${w} ${图}：选中块离面板左右各 4、圆角，面板左对框左`, async () => {
    const page = await 开页(内核, w); await 点开(page, `#${id} .ant-select`, ".ant-select-dropdown", 图, 内核);
    const r = await 选中块(page, ".ant-select-dropdown", ".ant-select-item-option-selected"); const 位 = await 位置(page, `#${id} .ant-select`, ".ant-select-dropdown");
    const 字差 = await page.evaluate((id) => Math.round(document.querySelector(".ant-select-item-option-selected .ant-select-item-option-content")!.getBoundingClientRect().left - document.querySelector(`#${id} .ant-select`)!.getBoundingClientRect().left - 12), id);
    await page.close();
    expect(r.左).toBe(4); expect(r.右).toBe(4); expect(r.角).toBeGreaterThan(0); expect(Math.abs(位.左差)).toBeLessThanOrEqual(1); expect(位.缝).toBe(4); expect(Math.abs(字差)).toBeLessThanOrEqual(1);
  }, 30_000);
  for (const [名, 钮, 面板, 项] of [
    ["下拉菜单", "#menu button", ".ant-dropdown-menu", ".ant-dropdown-menu-item-selected"],
    ["级联", "#cas .ant-select", ".ant-cascader-dropdown", ".ant-cascader-menu-item-active"],
    ["长筛选", "#fp .ant-select", ".fp-pop", ".fp-opt-selected"],
  ]) it(`${内核} ${w} ${名}：选中块离面板左右各 4、圆角`, async () => {
    const page = await 开页(内核, w); await 点开(page, 钮, 面板, 名, 内核);
    const r = await 选中块(page, 面板, 项); const 位 = await 位置(page, 钮, 面板); await page.close();
    // 窄屏放不下时右对右
    expect(r.左).toBe(4); expect(r.右).toBe(4); expect(r.角).toBeGreaterThan(0); expect(Math.min(Math.abs(位.左差), Math.abs(位.右差))).toBeLessThanOrEqual(1); expect(位.缝).toBe(4);
  }, 30_000);
}
