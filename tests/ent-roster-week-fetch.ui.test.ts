/**
 * F-085 复审必改 A：「本周要跟」那份的拉取状态（lib/roster-week-fetch.ts，CustomerRoster 用的就是这个 hook + 空态文案函数）。
 * 真 Chromium + 拦 fetch：
 *   ① 拉着没回、候选为空：不写「这一周没有排好的跟进」，写「正在取本周要跟…」
 *   ② 回 500：写失败文案，点一下重试再请求一次，回好了以后才写「这一周没有排好的跟进」
 *   ③ 切走「本周」后旧请求晚到：不写入（状态回「未拉」）
 *   ④ 名单（data）换了一份：停在「本周」会重拉
 * 请求和重画要等到了再断言（expect.poll）：线上机器忙时固定等 60 毫秒不够，会误红
 * 时钟：本用例不依赖日期，不写日历日。
 */
import { beforeAll, afterAll, expect, it } from "vitest";
import { build } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Route } from "playwright";

let browser: Browser; let bundle: string;
beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';
    import {useWeekFetch, 本周空态文案} from '@/lib/roster-week-fetch';
    function 页({开, data}){
      const {周, 状态, 重试} = useWeekFetch(开, data);
      const 文案 = 本周空态文案(true, 状态);
      const 空 = (周 ? 周.weekRows.length : 0) === 0;
      return <div><i id="s">{状态}</i>{空 && (文案 === null ? <p id="e">这一周没有排好的跟进</p> : 状态 === '失败' ? <button id="e" onClick={重试}>{文案}</button> : <p id="e">{文案}</p>)}</div>
    }
    window.__画=(o)=>{if(o.新data)window.__d={};(window.__root||=createRoot(document.getElementById('root'))).render(<页 开={o.开} data={window.__d||(window.__d={})}/>)};
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, logLevel: "silent" });
  bundle = r.outputFiles[0].text; browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

type 画参 = { 开: boolean; 新data?: boolean };
async function 打开() {
  const ctx = await browser.newContext();
  const page = await ctx.newPage(); page.setDefaultTimeout(5000);
  const 挂起: Route[] = [];
  let 拉了 = 0;
  await page.route(/\/api\/roster\/customers\?week=1/, (r) => { 拉了++; 挂起.push(r); });
  await page.route("http://roster.test/c/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://roster.test/c/a");
  await page.addScriptTag({ content: bundle });
  const 画 = async (o: 画参) => { await page.evaluate((o) => (window as unknown as { __画: (o: 画参) => void }).__画(o), o); await page.waitForTimeout(60); };
  const 回 = async (status: number, 体: unknown) => { await expect.poll(() => 挂起.length).toBeGreaterThan(0); const r = 挂起.shift()!; await r.fulfill({ status, contentType: "application/json", body: JSON.stringify(体) }); await page.waitForTimeout(60); };
  return { page, 画, 回, 拉了: () => 拉了, 状态: () => page.locator("#s").textContent(), 空态: () => page.locator("#e").textContent(), close: () => ctx.close() };
}

it("① 拉着没回、候选为空：不写「这一周没有排好的跟进」，写「正在取本周要跟…」", async () => {
  const t = await 打开();
  await t.画({ 开: true });
  await expect.poll(() => t.拉了()).toBe(1);
  await expect.poll(() => t.状态()).toBe("在拉");
  await expect.poll(() => t.空态()).toBe("正在取本周要跟…");
  expect(await t.page.content()).not.toContain("这一周没有排好的跟进");
  await t.close();
});

it("② 回 500：写失败文案，点重试再请求一次；拉好了且真空才写「这一周没有排好的跟进」", async () => {
  const t = await 打开();
  await t.画({ 开: true });
  await t.回(500, { error: "x" });
  await expect.poll(() => t.状态()).toBe("失败");
  await expect.poll(() => t.空态()).toBe("本周要跟没取到，点一下重试");
  await t.page.locator("#e").click();
  await t.page.waitForTimeout(60);
  await expect.poll(() => t.拉了()).toBe(2);
  await expect.poll(() => t.空态()).toBe("正在取本周要跟…");
  await t.回(200, { weekRows: [], weekTotal: 0 });
  await expect.poll(() => t.状态()).toBe("好了");
  await expect.poll(() => t.空态()).toBe("这一周没有排好的跟进");
  await t.close();
});

it("③ 先开「本周」再切走，旧请求晚到时不写入", async () => {
  const t = await 打开();
  await t.画({ 开: true });
  await expect.poll(() => t.拉了()).toBe(1); // 旧请求确实发出去了才切走
  await t.画({ 开: false });
  await expect.poll(() => t.状态()).toBe("未拉");
  const 到了 = t.page.waitForEvent("requestfinished");
  await t.回(200, { weekRows: [{ id: "x" }], weekTotal: 1 });
  await 到了;
  expect(await t.状态()).toBe("未拉");
  await t.close();
});

it("④ data 换了一份，停在「本周」会重新请求，旧那次的响应作废", async () => {
  const t = await 打开();
  await t.画({ 开: true });
  await expect.poll(() => t.拉了()).toBe(1);
  await t.画({ 开: true, 新data: true });
  await expect.poll(() => t.拉了()).toBe(2);
  await t.回(200, { weekRows: [{ id: "旧" }], weekTotal: 1 }); // 第一次的（已作废）
  await expect.poll(() => t.状态()).toBe("在拉");
  await t.回(200, { weekRows: [], weekTotal: 0 });
  await expect.poll(() => t.状态()).toBe("好了");
  await t.close();
});
