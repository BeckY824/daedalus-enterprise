import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";
/* 12-14 员工 F-080：手机（约 360–400 宽）新建客户选渠道，弹层被「常用」一排撑得比屏幕宽、被推出左边，
   「常用」字看不见、搜索结果一片空白。真 ChannelPicker + globals.css：弹层左右都在视口里、结果点得到、没打字的两列点得到。
   度量类断言：mini 绿不算数，以 PR CI 为准 */
let browser: Browser, bundle: string;
const 长常用 = ["Facebook｜某某某超长常用渠道名测试一二三四五", "抖音｜另一个很长的常用渠道名测试六七八九十", "小红书｜第三个特别长的常用渠道名测试甲乙丙丁"];
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import ChannelPicker from '@/components/ChannelPicker';
    const root=createRoot(document.getElementById('root'));
    const 长=${JSON.stringify(长常用)};
    const chs=[...长.map((n,i)=>({id:'r'+i,name:n,attr:null,platform:n.split('｜')[0],active:true,常用序:i+1})),
      {id:'b1',name:'百度｜信息流',attr:null,platform:'百度',active:true},{id:'b2',name:'百度｜搜索',attr:null,platform:'百度',active:true},{id:'b3',name:'百度｜品专',attr:null,platform:'百度',active:true},
      {id:'z1',name:'转介绍｜老客户',attr:null,platform:'转介绍',active:true}];
    window.__picked=null;
    window.__render=()=>root.render(<ConfigProvider locale={zhCN}><div style={{padding:'200px 16px 0'}}><ChannelPicker aria-label='渠道' channels={chs} onChange={(id)=>{window.__picked=id}}/></div></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(width: number) {
  const page = await browser.newPage({ viewport: { width, height: 740 } }); page.setDefaultTimeout(5000);
  await page.route("http://chanpop.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://chanpop.test"); await page.addScriptTag({ content: bundle });
  // globals.css 放到 antd 运行时样式前面（和应用里一样）
  await page.evaluate((css) => { const s = document.createElement("style"); s.textContent = css; document.head.prepend(s); }, 读全局样式());
  await page.evaluate(() => (window as unknown as { __render: () => void }).__render());
  return page;
}
const 量弹层 = (page: import("playwright").Page) => page.evaluate(() => {
  const r = document.querySelector(".chan-picker-pop")!.getBoundingClientRect();
  const 常用 = document.querySelector(".chan-recent-t")!.getBoundingClientRect();
  return { 左: r.left, 右: r.right, 常用左: 常用.left, 常用右: 常用.right, 横滚: document.documentElement.scrollWidth > window.innerWidth };
});

for (const width of [360, 390]) {
  it(`手机（${width} 宽）打字搜渠道：弹层在视口里、「常用」看得见、第一条结果点得中`, async () => {
    const page = await 开(width);
    try {
      await page.getByRole("combobox", { name: "渠道" }).click();
      await page.keyboard.type("百度");
      const 项 = page.locator(".chan-picker-pop .ant-cascader-menu-item").filter({ hasText: "百度" }).first();
      await 项.waitFor(); await page.waitForTimeout(150);
      const 量 = await 量弹层(page);
      expect(量.左).toBeGreaterThanOrEqual(0);
      expect(量.右).toBeLessThanOrEqual(width);
      expect(量.常用左).toBeGreaterThanOrEqual(0);
      expect(量.常用右).toBeLessThanOrEqual(width);
      const 框 = (await 项.boundingBox())!;
      expect(框.x).toBeGreaterThanOrEqual(0);
      expect(框.x + 框.width).toBeLessThanOrEqual(width);
      const 中 = await 项.evaluate((e) => { const r = e.getBoundingClientRect(); const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!t && e.contains(t); });
      expect(中).toBe(true);
      await 项.click();
      expect(await page.evaluate(() => (window as unknown as { __picked: string | null }).__picked)).toBe("b1");
    } finally { await page.close(); }
  });
}

it("手机（360 宽）没打字：常用一排不撑破弹层，两列菜单都在视口里、点得到", async () => {
  const page = await 开(360);
  try {
    await page.getByRole("combobox", { name: "渠道" }).click();
    const 列 = (k: number) => page.locator(".chan-picker-pop .ant-cascader-menu").nth(k).locator(".ant-cascader-menu-item");
    await 列(0).filter({ hasText: "百度" }).hover();
    await 列(1).first().waitFor(); await page.waitForTimeout(150);
    const 量 = await 量弹层(page);
    expect(量.左).toBeGreaterThanOrEqual(0);
    expect(量.右).toBeLessThanOrEqual(360);
    for (const k of [0, 1]) {
      const 框 = (await 列(k).first().boundingBox())!;
      expect(框.x, `第${k + 1}列左`).toBeGreaterThanOrEqual(0);
      expect(框.x + 框.width, `第${k + 1}列右`).toBeLessThanOrEqual(360);
    }
    // 常用胶囊每个都在弹层里、一行省略
    const 胶囊 = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>(".chan-recent-i")].map((e) => {
      const r = e.getBoundingClientRect(); const cs = getComputedStyle(e);
      return { 左: r.left, 右: r.right, 省略: cs.textOverflow === "ellipsis" && cs.whiteSpace === "nowrap" };
    }));
    expect(胶囊.length).toBe(3);
    for (const c of 胶囊) { expect(c.左).toBeGreaterThanOrEqual(0); expect(c.右).toBeLessThanOrEqual(360); expect(c.省略).toBe(true); }
    await 列(1).first().click();
    expect(await page.evaluate(() => (window as unknown as { __picked: string | null }).__picked)).toBe("b1");
  } finally { await page.close(); }
});
