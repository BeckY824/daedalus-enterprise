/** 跟进点阵的提示：触屏点一下、鼠标点一下、悬停、键盘聚焦都是第一下就出、不被收回；28 格整块只占一次 Tab、方向键移动 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { build } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";
import { 读全局样式 } from "./css-read";

let browser: Browser, 包: string;
beforeAll(async () => {
  包 = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';
    import FollowDots from '@/components/FollowDots';import HomeDots from '@/app/(app)/dashboard/HomeDots';
    const 天=Array.from({length:28},(_,i)=>({日:'D'+i,条:i%5,档:i%5}));
    createRoot(document.getElementById('root')).render(<><button id="前">前</button><FollowDots 数={{天,本周:3,上周同期:1}}/><button id="后">后</button><div id="空"><HomeDots 取={async()=>({天:天.map((d)=>({...d,条:0,档:0})),本周:0,上周同期:0})}/></div><div id="有"><HomeDots 取={async()=>({天,本周:3,上周同期:1})}/></div></>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(触 = false, 宽 = 触 ? 390 : 1100) {
  const ctx = await browser.newContext({ viewport: { width: 宽, height: 600 }, hasTouch: 触, isMobile: 触 });
  const page = await ctx.newPage(); page.setDefaultTimeout(5000);
  await page.route("http://dots.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<!doctype html><meta charset='utf-8'><div id='root' style='padding:60px 12px'></div>" }));
  await page.goto("http://dots.test/");
  await page.addStyleTag({ content: 读全局样式() });
  await page.addScriptTag({ content: 包 });
  await page.locator(".fdots-cell").first().waitFor();
  return { ctx, page, 格: page.locator(".fdots-cell"), 提示: page.locator(".ant-tooltip:not(.ant-tooltip-hidden)") };
}
/** 等过开合动画和悬停延时之后还在，才算留得住 */
async function 留住(p: Awaited<ReturnType<typeof 开>>, 话: string) {
  await p.page.waitForTimeout(500);
  expect(await p.提示.filter({ hasText: 话 }).count(), 话).toBe(1);
}

it("触屏点一下就出提示，换一格也是一下", async () => {
  const p = await 开(true);
  try {
    await p.格.nth(3).tap();
    await 留住(p, "D3 · 3 条");
    await p.格.nth(7).tap();
    await 留住(p, "D7 · 2 条");
  } finally { await p.ctx.close(); }
});

it("点了不给焦点的浏览器（苹果手机）：只来一个 click 也出提示", async () => {
  const p = await 开(true);
  try {
    await p.格.nth(4).evaluate((e: HTMLElement) => e.click());
    await 留住(p, "D4 · 4 条");
  } finally { await p.ctx.close(); }
});

it("鼠标点一下提示不收回", async () => {
  const p = await 开();
  try {
    await p.格.nth(5).click();
    await 留住(p, "D5 · 0 条");
  } finally { await p.ctx.close(); }
});

it("鼠标悬停出提示", async () => {
  const p = await 开();
  try {
    await p.格.nth(6).hover();
    await 留住(p, "D6 · 1 条");
  } finally { await p.ctx.close(); }
});

for (const 宽 of [1100, 390]) {
  it(`${宽}：键盘整块只占一次 Tab，落在今天那格出提示，方向键移动`, async () => {
    const p = await 开(false, 宽);
    try {
      const 焦 = () => p.page.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.id);
      await p.page.locator("#前").focus();
      await p.page.keyboard.press("Tab");
      expect(await 焦()).toBe("D27 · 2 条");
      await 留住(p, "D27 · 2 条");
      await p.page.keyboard.press("ArrowLeft");
      expect(await 焦()).toBe("D26 · 1 条");
      await 留住(p, "D26 · 1 条");
      const 列 = await p.page.locator(".fdots-grid").evaluate((e) => getComputedStyle(e).gridTemplateColumns.split(" ").length);
      await p.page.keyboard.press("ArrowUp");
      expect(await 焦()).toBe(列 === 28 ? "D26 · 1 条" : `D${26 - 列} · ${(26 - 列) % 5} 条`);
      await p.page.keyboard.press("Home");
      expect(await 焦()).toBe("D0 · 0 条");
      await p.page.keyboard.press("ArrowLeft");
      expect(await 焦()).toBe("D0 · 0 条");
      await p.page.keyboard.press("Tab");
      expect(await 焦()).toBe("后");
      // 回来还停在刚才那一格
      await p.page.keyboard.press("Shift+Tab");
      expect(await 焦()).toBe("D0 · 0 条");
    } finally { await p.ctx.close(); }
  });
}

it("顶栏小点（12-25 用户）：28 天全空整块不摆；有一天有数就摆 28 颗", async () => {
  const p = await 开();
  try {
    await p.page.locator("#有 .home-dots").waitFor();
    expect(await p.page.locator("#有 .home-dots-row i").count()).toBe(28);
    expect(await p.page.locator("#空 .home-dots").count()).toBe(0);
  } finally { await p.ctx.close(); }
});
