import { 读样式文件 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";
/* D1 · 设计语言 11-21：输入框、数字框、日期框、中栏名单搜索框（静 / 悬停 / 聚焦）、禁用框、只读框、蓝标签和灰标签在真浏览器里量一遍。
   用真的 lib/theme.ts（ConfigProvider）+ antd 控件；样式表照 app/layout.tsx 的顺序注入：globals → antd-dark → dark */
const 样式 = ["globals.css", "antd-dark.css", "dark.css"];

type 控件样 = Record<string, string>;
let browser: Browser, bundle: string;

beforeAll(async () => {
  bundle = (await build({
    stdin: {
      contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider,Input,InputNumber,DatePicker,Tag} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {themeConfig} from '@/lib/theme';
    createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN} theme={themeConfig}><App><main className='main app-content' style={{padding:16,background:'var(--panel)'}}>
      <div style={{display:'grid',gap:12,width:320}}>
        <Input id='k-in' placeholder='输入框'/>
        <InputNumber id='k-num' style={{width:'100%'}}/>
        <DatePicker id='k-date' style={{width:'100%'}}/>
        <Input id='k-dis' disabled defaultValue='禁用'/>
        <Input id='k-ro' readOnly defaultValue='只读'/>
        <aside className='pane'><div className='pane-search' id='k-pane'><input id='k-pane-in' placeholder='搜姓名、最近一句'/></div></aside>
        <div><Tag id='k-blue' color='blue'>蓝</Tag><Tag id='k-plain'>灰</Tag></div>
      </div>
    </main></App></ConfigProvider>);`,
      loader: "tsx",
      resolveDir: process.cwd(),
    },
    bundle: true, write: false, format: "iife", jsx: "automatic",
    alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, logLevel: "silent",
  })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 量(): Promise<控件样> {
  const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
  await page.addInitScript(() => Object.defineProperty(navigator, "hardwareConcurrency", { get: () => 8 })); // 跑机 4 核也不进轻量显示（T-1763）
  page.setDefaultTimeout(5000);
  try {
    await page.route("http://d1-controls.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><style>body{margin:0}</style><div id='root'></div>" }));
    await page.goto("http://d1-controls.test");
    for (const f of 样式) await page.addStyleTag({ content: 读样式文件(f) });
    await page.addScriptTag({ content: bundle });
    await page.locator("#k-blue").waitFor();
    await page.mouse.move(1300, 880);
    await page.waitForTimeout(300);
    const 框 = (sel: string) => page.evaluate((sel) => {
      const e = document.querySelector(sel)!;
      const 外 = e.closest(".ant-input-number, .ant-picker, .pane-search") ?? e;
      const c = getComputedStyle(外);
      return { 框: c.borderTopColor, 底: c.backgroundColor, 影: c.boxShadow };
    }, sel);
    const 结果: 控件样 = {};
    const 记 = (前缀: string, v: Record<string, string>) => { for (const [k, x] of Object.entries(v)) 结果[`${前缀}.${k}`] = x; };
    for (const [名, sel] of [["输入框", "#k-in"], ["数字框", "#k-num"], ["日期框", "#k-date"], ["名单搜索框", "#k-pane-in"]] as const) {
      记(`${名}.静`, await 框(sel));
      await page.hover(sel);
      await page.waitForTimeout(400); // antd 框色 0.2s 过渡
      记(`${名}.悬停`, { 框: (await 框(sel)).框 });
      await page.mouse.move(1300, 880);
      await page.focus(sel);
      await page.waitForTimeout(400);
      const 焦 = await 框(sel);
      记(`${名}.聚焦`, { 框: 焦.框, 影: 焦.影 });
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await page.waitForTimeout(400);
    }
    记("禁用框", await 框("#k-dis"));
    记("只读框", await 框("#k-ro"));
    for (const id of ["k-blue", "k-plain"]) {
      记(`标签.${id}`, await page.locator(`#${id}`).evaluate((e) => ({ 底: getComputedStyle(e).backgroundColor, 字: getComputedStyle(e).color })));
    }
    return 结果;
  } finally {
    await page.close();
  }
}

it("输入类控件白底 + --input-line、悬停 = --text-muted #636368（T-1098 加深次要字色，框色跟着走）、聚焦主色光晕；禁用框不铺灰底、只留细边（--line），只读框同框、浅灰底", async () => {
  const 现 = await 量();
  for (const 名 of ["输入框", "数字框", "日期框", "名单搜索框"]) {
    expect(现[`${名}.静.框`], 名).toBe("rgb(142, 142, 147)");
    expect(现[`${名}.静.底`], 名).toBe("rgb(255, 255, 255)");
    expect(现[`${名}.悬停.框`], 名).toBe("rgb(99, 99, 104)");
    expect(现[`${名}.聚焦.框`], 名).toBe("rgb(10, 102, 216)");
    expect(现[`${名}.聚焦.影`], 名).toMatch(/0\.18\)? 0px 0px 0px 3px$/);
  }
  // 禁用（12-25 定：灰底不好看，只留细边）：框 = --line、底透明
  expect([现["禁用框.框"], 现["禁用框.底"], 现["禁用框.影"]]).toEqual(["rgb(227, 227, 232)", "rgba(0, 0, 0, 0)", "none"]);
  // 只读（T-1095）：能选中复制、框一样，底浅灰看得出改不了
  expect([现["只读框.框"], 现["只读框.底"]]).toEqual(["rgb(142, 142, 147)", "rgb(245, 245, 247)"]);
  // 标签：蓝的也落成中性灰字（--tag-fg）；12-26 去灰：标签不铺底，改圆点加字
  expect(现["标签.k-blue.底"]).toBe("rgba(0, 0, 0, 0)");
  expect(现["标签.k-blue.字"]).toBe("rgb(66, 66, 69)");
}, 60_000);
