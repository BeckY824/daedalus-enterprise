import { 读全局样式 } from "./css-read";
// 1216A-82：更多筛选弹层限高、里面滚；1440x900、1280x800、390x844、360x740 都能滚到最后一项。截图目录 POP_SHOTS_DIR（默认 /tmp，不入库）
import { afterAll, beforeAll, expect, it } from "vitest";
import { build } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";
let browser: Browser, js: string;
beforeAll(async () => {
  js = (await build({ stdin: { loader: "tsx", resolveDir: process.cwd(), contents: `
    import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider,Space} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {useCustomFilters} from '@/components/CustomFilters';import FilterSelect from '@/components/FilterSelect';
    import {额外筛选项们} from '@/components/extra-filter-items';import {客户额外条目们} from '@/app/(app)/customers/extra-filters';
    const 老=['级别','客户类型','归档档位','客户来源','国家','久未跟进','手机号','创建时间'];
    function P(){const [xf,set]=useState('');const 带=location.hash!=='#old';
      const {外露,更多按钮}=useCustomFilters('customers',[...老.map(n=>({键:n,名:n,宽:140,默认外露:false,有值:false,渲染:(style)=><FilterSelect style={style} placeholder={n} options={[]}/>})),...(带?额外筛选项们(客户额外条目们({企业版:true,看得到电话:true,看得到金额:true}),xf,set):[])]);
      return <div style={{padding:'120px 16px 0 300px'}} className="list-bar"><Space>{外露}{更多按钮}</Space><i id="xf">{xf}</i></div>}
    window.__go=()=>createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><P/></App></ConfigProvider>);
  ` }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" }, logLevel: "error" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });
for (const [w, h] of [[1440, 900], [1280, 800], [390, 844], [360, 740]]) for (const 版 of ["old", "new"]) it(`${版} ${w}x${h}：弹层上下都在视口里`, async () => {
  const page = await browser.newPage({ viewport: { width: w, height: h } }); page.setDefaultTimeout(8000);
  await page.route("http://src.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://src.test/#" + 版); await page.addStyleTag({ content: 读全局样式() + (w <= 390 ? ".list-bar{padding-left:16px!important}" : "") }); await page.addScriptTag({ content: js });
  await page.evaluate(() => (window as never as { __go(): void }).__go());
  await page.locator("[data-cf-more]").click(); await page.locator(".ant-popover").waitFor(); await page.waitForTimeout(500);
  const r = await page.evaluate(() => { const p = document.querySelector(".ant-popover")!.getBoundingClientRect(); const b = document.querySelector("[data-cf-more]")!.getBoundingClientRect(); return { 左: Math.round(p.left), 右: Math.round(p.right), 视宽: document.documentElement.clientWidth, top: Math.round(p.top), bottom: Math.round(p.bottom), 高: Math.round(p.height), 钮底: Math.round(b.bottom), 视口: innerHeight, 页高: document.documentElement.scrollHeight, 滚: getComputedStyle(document.querySelector(".ant-popover .ant-space")!.parentElement!).overflowY }; });
  // 里面能滚到最后一项：滚到底后「自定义筛选项」整个在视口里、弹层不横滚
  const 末 = await page.evaluate(() => {
    const box = document.querySelector(".cf-more-scroll") as HTMLElement; box.scrollTop = box.scrollHeight;
    const b = [...document.querySelectorAll(".ant-popover button")].find((x) => x.textContent?.includes("自定义筛选项"))!.getBoundingClientRect();
    return { 底: Math.round(b.bottom), 顶: Math.round(b.top), 视口: innerHeight, 横滚: box.scrollWidth > box.clientWidth, 页横滚: document.documentElement.scrollWidth > innerWidth };
  });
  console.log(版, w, h, JSON.stringify(r), JSON.stringify(末));
  expect(末.底).toBeLessThanOrEqual(末.视口); expect(末.顶).toBeGreaterThanOrEqual(0); expect(末.横滚).toBe(false);
  await page.screenshot({ path: `${process.env.POP_SHOTS_DIR ?? "/tmp"}/pop-${版}-${w}.png` }); await page.close();
  expect(r.左).toBeGreaterThanOrEqual(0); expect(r.右).toBeLessThanOrEqual(r.视宽);
  expect(r.top).toBeGreaterThanOrEqual(0); expect(r.bottom).toBeLessThanOrEqual(r.视口);
}, 30_000);
