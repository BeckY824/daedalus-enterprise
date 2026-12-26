/**
 * 企业版首页四张指标卡（10-29 定稿：本月新增、重点项目、暂未跟进、3 天内回公海）：
 *   竖排四张，每张点进项目页对应的筛选 /projects?f=…；今日待办不再是卡（数在 数提醒，见 tests/ent-home-cards.test.ts）；
 *   暂未跟进、3 天内回公海有数时标橙色，0 是灰数；口径写在卡下面一行小字。
 */
import { 读全局样式 } from "./css-read";
import { beforeAll, afterAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser; let bundle: string;
const plugin: Plugin = { name: "ent-home-cards", setup(b) {
  b.onResolve({ filter: /^next\/link$/ }, a => ({ path: a.path, namespace: "stub", pluginData: "import React from 'react';export default function L({href,prefetch,...p}){return <a href={href} {...p}/>}" }));
  // 卡上的链接挂了 <LinkPending />（跳转优化 PR-A），它经 lib/nav-pending 引 next/navigation：浏览器里打包真的那份会因为没有 process 直接抛
  b.onResolve({ filter: /^next\/navigation$/ }, a => ({ path: a.path, namespace: "stub", pluginData: "export const useRouter=()=>({push(){},replace(){},refresh(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);" }));
  b.onLoad({ filter: /.*/, namespace: "stub" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';
    import HomeCards from '@/app/(app)/dashboard/HomeCards';
    window.__画=(数)=>createRoot(document.getElementById('root')).render(<div style={{width:320}}><HomeCards 数={数}/></div>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" });
  bundle = r.outputFiles[0].text; browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 打开(数: Record<string, number | string[]>): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width: 1024, height: 800 }, reducedMotion: "reduce" }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://ent.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://ent.test/dashboard");
  await page.addStyleTag({ content: 读全局样式() });
  await page.addScriptTag({ content: bundle });
  await page.evaluate((x) => (window as unknown as { __画: (o: unknown) => void }).__画(x), 数);
  await page.locator(".home-cards").waitFor();
  return { page, errors };
}

it("四张卡、顺序、链接；不再有今日待办和「另有 M 条逾期」", async () => {
  const { page, errors } = await 打开({ "month-new": 1, key: 2, "no-follow": 3, "due-soon": 4 });
  const 卡 = page.locator(".home-cards .home-kpi-card");
  await expect.poll(() => 卡.count()).toBe(4);
  expect(await 卡.locator(".home-card-k").allInnerTexts()).toEqual(["本月新增", "重点项目", "暂未跟进", "3 天内回公海"]);
  // 12-25 用户选甲：版面上只剩名字和数；口径在读屏名和悬停提示里
  expect(await 卡.first().innerText()).not.toContain("含已结束");
  expect(await 卡.first().locator(".home-kpi-head").getAttribute("aria-label")).toContain("含已结束");
  // PR5b home.kpi：点卡原地展开，展开里那颗「看这 N 个项目 ›」才去项目页对应的筛选
  const 链接们: (string | null)[] = [];
  for (let i = 0; i < 4; i++) {
    await 卡.nth(i).getByRole("button", { expanded: false }).click();
    链接们.push(await 卡.nth(i).getByRole("link").getAttribute("href"));
  }
  expect(链接们).toEqual(["/projects?f=month-new", "/projects?f=key", "/projects?f=no-follow", "/customers?scope=visible&recycleWithin=3"]);
  // 同一时刻只展开一张
  expect(await page.locator(".home-kpi-card.is-open").count()).toBe(1);
  expect(await page.locator(".home-card-more").count()).toBe(0);
  expect(await page.getByText("今日待办").count()).toBe(0);
  expect(errors).toEqual([]);
  await page.close();
});

it("暂未跟进、3 天内回公海有数才标橙色（红色只留给已过期的）；0 不着色", async () => {
  const { page, errors } = await 打开({ "month-new": 1, key: 2, "no-follow": 3, "due-soon": 0 });
  await expect.poll(() => page.locator(".home-cards .home-kpi-card").count()).toBe(4);
  expect(await page.locator(".home-card-soon").count()).toBe(1);
  expect(await page.locator(".home-card-soon .home-card-k").innerText()).toBe("暂未跟进");
  expect(await page.locator(".home-card-good").count()).toBe(0);
  expect(errors).toEqual([]);
  await page.close();
});

it("指标一行小字（12-25 用户选甲）：没有外框、ⓘ、箭头、小字说明；0 值字淡；悬停出口径提示；390 不横滚、可点高 44", async () => {
  const { page, errors } = await 打开({ "month-new": 0, key: 2, "no-follow": 0, "due-soon": 4 });
  const 卡 = page.locator(".home-cards .home-kpi-card");
  await expect.poll(() => 卡.count()).toBe(4);
  const 条 = page.locator(".home-cards");
  expect(await 条.evaluate((e) => [getComputedStyle(e).backgroundColor, getComputedStyle(e).boxShadow])).toEqual(["rgba(0, 0, 0, 0)", "none"]);
  expect(await page.locator(".home-kpi-note, .home-kpi-chev, .home-kpi-info").count()).toBe(0);
  const 淡 = await page.evaluate(() => { const d = document.createElement("div"); d.style.color = "var(--text-muted)"; document.body.append(d); const c = getComputedStyle(d).color; d.remove(); return c; });
  const 数色 = (i: number) => 卡.nth(i).locator(".home-card-v").evaluate((e) => getComputedStyle(e).color);
  expect(await 数色(0)).toBe(淡);
  expect(await 数色(1)).not.toBe(淡);
  await 卡.nth(2).locator(".home-kpi-head").hover();
  await page.locator(".ant-tooltip:not(.ant-tooltip-hidden)").getByText("在推的项目里，负责人自己还没在项目上记过一条沟通的").waitFor();
  await page.setViewportSize({ width: 390, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect((await 卡.first().locator(".home-kpi-head").boundingBox())!.height).toBeGreaterThanOrEqual(44);
  expect(errors).toEqual([]);
  await page.close();
});

it("3 天内回公海没读出来（取数出错）和没开客户回收分开说：展开写「没读出来，刷新再试」，读屏名同改；别的卡照常有数", async () => {
  const { page, errors } = await 打开({ "month-new": 1, key: 2, "no-follow": 3, 没读出来: ["due-soon"] });
  const 卡 = page.locator(".home-cards .home-kpi-card");
  await expect.poll(() => 卡.count()).toBe(4);
  const 头 = 卡.nth(3).locator(".home-kpi-head");
  expect(await 头.getAttribute("aria-label")).toContain("没读出来，刷新再试");
  // 口径那句里本来就带「没开客户回收时首页不摆这张卡」（悬停说明 12-25 起进读屏名），这里只看状态话不是「没开」
  expect(await 头.getAttribute("aria-label")).not.toContain("显示「—」");
  expect(await 头.getAttribute("aria-label")).toMatch(/^3 天内回公海 没读出来，刷新再试，/);
  expect(await 卡.nth(3).locator(".home-card-v").innerText()).toBe("—");
  await 头.click();
  expect(await 卡.nth(3).locator(".home-kpi-body").innerText()).toContain("没读出来，刷新再试");
  expect(await 卡.nth(3).innerText()).not.toContain("没开客户回收");
  expect(await 卡.nth(2).locator(".home-card-v").innerText()).toBe("3");
  expect(errors).toEqual([]);
  await page.close();
  // 没开客户回收（没有 没读出来）：这一个不摆
  const 没开 = await 打开({ "month-new": 1, key: 2, "no-follow": 3 });
  await expect.poll(() => 没开.page.locator(".home-cards .home-kpi-card").count()).toBe(3);
  expect(await 没开.page.getByText("3 天内回公海").count()).toBe(0);
  await 没开.page.close();
});

it("口径说明：390 点开指标卡就看得见（触屏没有悬停）；电脑上仍只走悬停提示", async () => {
  const { page, errors } = await 打开({ "month-new": 0, key: 2, "no-follow": 3, "due-soon": 4 });
  const 卡 = page.locator(".home-cards .home-kpi-card").nth(2);
  await 卡.locator(".home-kpi-head").click();
  const 话 = 卡.locator(".home-kpi-body").getByText("在推的项目里，负责人自己还没在项目上记过一条沟通的（按项目数）");
  expect(await 话.isVisible()).toBe(false);
  await page.setViewportSize({ width: 390, height: 800 });
  await 话.waitFor();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(errors).toEqual([]);
  await page.close();
});
