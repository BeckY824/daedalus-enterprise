/**
 * 1215A-24：没权限 / 功能没打开的说明页 + 跟进计划角标旁的 ⓘ。
 * 真组件 + 真全局样式，390 / 360 / 1280 各量：文字在、按钮在视口内、不横滚；ⓘ 浮层出得来且不出视口。不依赖今天的日期。
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, 包: string;
const plugin: Plugin = { name: "noaccess", setup(b) {
  b.onResolve({ filter: /^next\/link$/ }, (a) => ({ path: a.path, namespace: "fixture" }));
  b.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({ contents: "export default function L({prefetch,...p}){return <a {...p}/>}", loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  包 = (await build({
    stdin: { loader: "tsx", resolveDir: process.cwd(), contents: `
      import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider,Button} from 'antd';import zhCN from 'antd/locale/zh_CN';
      import NoAccessPage from '@/components/NoAccessPage';import FollowPlanBox from '@/app/(app)/customers/FollowPlanBox';
      window.__go=(k)=>{
        const 内容=k==='tip'
          ? <div style={{padding:'80px 24px 0',display:'flex',justifyContent:'flex-end'}}><FollowPlanBox><Button className='cust-head-follow'>跟进计划<span className='cust-head-follow-n'>3</span></Button></FollowPlanBox></div>
          : k==='off' ? <NoAccessPage 类型='未打开'/> : <NoAccessPage 类型='无权限' 找谁='系统管理员或财务负责人'/>;
        createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App>{内容}</App></ConfigProvider>);
      };` },
    bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") },
    loader: { ".css": "empty" }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent",
  })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(width: number, 种: string): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width, height: 800 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://src.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://src.test"); await page.addStyleTag({ content: 读全局样式() });
  await page.addScriptTag({ content: 包 });
  await page.evaluate((k) => (window as unknown as Record<string, (k: string) => void>).__go(k), 种);
  return { page, errors };
}
const 不横滚 = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

describe("没权限 / 没打开说明页", () => {
  for (const width of [390, 360, 1280]) {
    it(`${width} 宽：没权限一句话 + 找谁 + 返回首页按钮，在视口内、不横滚`, async () => {
      const { page, errors } = await 开(width, "no");
      try {
        await page.getByText("你没有查看这一页的权限").waitFor();
        expect(await page.getByText("系统管理员或财务负责人").count()).toBe(1);
        const 钮 = page.getByRole("link", { name: "返回首页" });
        expect(await 钮.getAttribute("href")).toBe("/dashboard");
        const r = (await 钮.boundingBox())!;
        expect(r.x).toBeGreaterThanOrEqual(0);
        expect(r.x + r.width).toBeLessThanOrEqual(width);
        expect(await 不横滚(page)).toBe(true);
        expect(await page.getByText("没找到").count()).toBe(0);
        expect(errors).toEqual([]);
      } finally { await page.close(); }
    }, 60_000);
    it(`${width} 宽：功能没打开不说成没权限`, async () => {
      const { page, errors } = await 开(width, "off");
      try {
        await page.getByText("这个功能还没打开").waitFor();
        expect(await page.getByText("没有查看这一页的权限").count()).toBe(0);
        expect(await page.getByRole("link", { name: "返回首页" }).count()).toBe(1);
        expect(await 不横滚(page)).toBe(true);
        expect(errors).toEqual([]);
      } finally { await page.close(); }
    }, 60_000);
  }
});

describe("跟进计划角标旁 ⓘ", () => {
  it("390 宽：页头那颗「跟进计划」本来就收起（手机顶栏有入口），ⓘ 跟着收，不留孤零零一个", async () => {
    const { page, errors } = await 开(390, "tip");
    try {
      await page.locator(".cust-head-follow-box").waitFor({ state: "attached" });
      expect(await page.getByTestId("cust-head-follow-info").isVisible()).toBe(false);
      expect(await 不横滚(page)).toBe(true);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);
  for (const width of [1280, 1024]) {
    it(`${width} 宽：悬停 / 聚焦出浅色浮层「只数逾期和今天」，浮层在视口内`, async () => {
      const { page, errors } = await 开(width, "tip");
      try {
        const 信息 = page.getByTestId("cust-head-follow-info");
        await 信息.click();
        const 层 = page.locator(".ant-tooltip:not(.ant-tooltip-hidden)");
        await 层.waitFor();
        expect(await 层.innerText()).toContain("只数逾期和今天");
        const r = (await 层.boundingBox())!;
        expect(r.x).toBeGreaterThanOrEqual(0);
        expect(r.x + r.width).toBeLessThanOrEqual(width);
        expect(errors).toEqual([]);
      } finally { await page.close(); }
    }, 60_000);
  }
});
