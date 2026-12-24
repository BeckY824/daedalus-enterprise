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
  const 卡 = page.locator(".home-cards .home-card");
  await expect.poll(() => 卡.count()).toBe(4);
  expect(await 卡.locator(".home-card-k").allInnerTexts()).toEqual(["本月新增", "重点项目", "暂未跟进", "3 天内回公海"]);
  // 口径直接写在卡下面（不只在悬停里）
  expect(await 卡.first().innerText()).toContain("含已结束");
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
  await expect.poll(() => page.locator(".home-cards .home-card").count()).toBe(4);
  expect(await page.locator(".home-card-soon").count()).toBe(1);
  expect(await page.locator(".home-card-soon .home-card-k").innerText()).toBe("暂未跟进");
  expect(await page.locator(".home-card-good").count()).toBe(0);
  expect(errors).toEqual([]);
  await page.close();
});

it("首页定稿（T-1092）：独立冰雾底卡（不描边，悬停白底柔影）；0 值数字次文字色；说明一行短句；完整口径在 ⓘ 浅色浮层；窄宽度不溢出", async () => {
  const { page, errors } = await 打开({ "month-new": 0, key: 2, "no-follow": 0, "due-soon": 4 });
  const 卡 = page.locator(".home-cards .home-card");
  await expect.poll(() => 卡.count()).toBe(4);
  const 色 = (sel: string, 属: string) => page.evaluate(([s, a]) => { const d = document.createElement("div"); d.style.cssText = `${a === "color" ? "color" : "background"}:var(${s})`; document.body.appendChild(d); const c = a === "color" ? getComputedStyle(d).color : getComputedStyle(d).backgroundColor; d.remove(); return c; }, [sel, 属]);
  // T-1092 首页微调⑥（改掉 12-08 的描边白卡）：不描边、无影、冰雾底圆角独立卡；白底正文上靠底色看得出卡；悬停变白 + 柔影
  // 静止态：指针先挪到卡列外面（卡宽 320，这里在右下空白处），全套并跑时出现过量到悬停那条影子
  await page.mouse.move(800, 700);
  const 雾 = await 色("--sc-mist", "background");
  expect(雾).not.toBe(await 色("--shell-card-bg", "background"));
  for (let i = 0; i < 4; i++) {
    expect(await 卡.nth(i).evaluate((e) => getComputedStyle(e).borderTopWidth)).toBe("0px");
    expect(await 卡.nth(i).evaluate((e) => getComputedStyle(e).boxShadow)).toBe("none");
    expect(await 卡.nth(i).evaluate((e) => getComputedStyle(e).backgroundColor)).toBe(雾);
    expect(await 卡.nth(i).evaluate((e) => parseFloat(getComputedStyle(e).borderTopLeftRadius))).toBeGreaterThan(0);
  }
  await 卡.nth(1).hover();
  await expect.poll(() => 卡.nth(1).evaluate((e) => getComputedStyle(e).backgroundColor)).toBe(await 色("--shell-card-bg", "background"));
  await expect.poll(() => 卡.nth(1).evaluate((e) => getComputedStyle(e).boxShadow)).not.toBe("none");
  await page.mouse.move(0, 0);
  // 0 值次文字色；有数的不是
  const 数色 = (i: number) => 卡.nth(i).locator(".home-card-v").evaluate((e) => getComputedStyle(e).color);
  expect(await 数色(0)).toBe(await 色("--text-muted", "color"));
  expect(await 数色(2)).toBe(await 色("--text-muted", "color"));
  expect(await 数色(1)).not.toBe(await 色("--text-muted", "color"));
  // 说明一行：不折行、不超出卡
  const 说 = await 卡.locator(".home-kpi-note").evaluateAll((es) => es.map((e) => ({ t: e.textContent, h: e.getBoundingClientRect().height, lh: parseFloat(getComputedStyle(e).lineHeight), nw: getComputedStyle(e).whiteSpace })));
  expect(说.map((x) => x.t)).toEqual(["本月新建 · 含已结束", "S / A 级在推项目", "负责人还没记过沟通", "3 天内 · 按客户数"]);
  for (const x of 说) { expect(x.nw).toBe("nowrap"); expect(x.h).toBeLessThanOrEqual(x.lh + 1); }
  // ⓘ：读屏名带完整口径；悬停出浅色浮层（不是黑底）
  const 信息 = 卡.nth(2).locator(".sc-info");
  expect(await 信息.getAttribute("aria-label")).toContain("在推的项目里，负责人自己还没在项目上记过一条沟通的");
  await 信息.hover();
  const 浮 = page.locator(".ant-tooltip:not(.ant-tooltip-hidden) .ant-tooltip-container");
  await 浮.waitFor();
  // 浅色：文字色比底色深（黑底浮层是白字）
  const 亮度 = (c: string) => { const m = c.match(/[\d.]+/g)!.map(Number); const k = c.startsWith("color(") ? 255 : 1; return (m[0] + m[1] + m[2]) / 3 * k; };
  const [底, 字] = await 浮.evaluate((e) => [getComputedStyle(e).backgroundColor, getComputedStyle(e).color]);
  expect(亮度(底)).toBeGreaterThan(亮度(字));
  // 窄宽度（390）不横向溢出
  await page.setViewportSize({ width: 390, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(errors).toEqual([]);
  await page.close();
});

it("3 天内回公海没读出来（取数出错）和没开客户回收分开说：展开写「没读出来，刷新再试」，读屏名同改；别的卡照常有数", async () => {
  const { page, errors } = await 打开({ "month-new": 1, key: 2, "no-follow": 3, 没读出来: ["due-soon"] });
  const 卡 = page.locator(".home-cards .home-card");
  await expect.poll(() => 卡.count()).toBe(4);
  const 头 = 卡.nth(3).locator(".home-kpi-head");
  expect(await 头.getAttribute("aria-label")).toContain("没读出来，刷新再试");
  expect(await 头.getAttribute("aria-label")).not.toContain("没开客户回收");
  expect(await 卡.nth(3).locator(".home-card-v").innerText()).toBe("—");
  await 头.click();
  expect(await 卡.nth(3).locator(".home-kpi-body").innerText()).toContain("没读出来，刷新再试");
  expect(await 卡.nth(3).innerText()).not.toContain("没开客户回收");
  expect(await 卡.nth(2).locator(".home-card-v").innerText()).toBe("3");
  expect(errors).toEqual([]);
  await page.close();
  // 没开客户回收（没有 没读出来）：照旧
  const 没开 = await 打开({ "month-new": 1, key: 2, "no-follow": 3 });
  const 卡2 = 没开.page.locator(".home-cards .home-card");
  await 卡2.nth(3).locator(".home-kpi-head").click();
  expect(await 卡2.nth(3).locator(".home-kpi-body").innerText()).toContain("没开客户回收");
  expect(await 卡2.nth(3).locator(".home-kpi-head").getAttribute("aria-label")).not.toContain("没读出来");
  expect(没开.errors).toEqual([]);
  await 没开.page.close();
});
