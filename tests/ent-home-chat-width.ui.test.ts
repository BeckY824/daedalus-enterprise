/**
 * 企业版首页驾驶舱，问过之后（10-31 改版 R1）：
 *   还没问（.cli-empty）：一列居中 760，四个数在框里横排（12-25 改版，原右侧一列）；
 *   问过之后：卡收起，对话铺满这一格，你的话贴着右边（右侧不再空一大片）；10-31 起对话套外框（.cli-frame），贴的是框里的右边；
 *   窄格（手机）问过之后卡也收起。
 *   HC-5（11-23）原「格宽 ≥1340 卡不收」已于 12-07 作废：任何宽度问过之后卡都收起。
 * 只钉样式（globals.css），结构照 HomeChat 现有的 class 摆。
 */
import { 读全局样式 } from "./css-read";
import { beforeAll, afterAll, expect, it } from "vitest";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser;
beforeAll(async () => { browser = await chromium.launch(); }, 120_000);
afterAll(async () => { await browser?.close(); });

const 条 = `<div class="home-cards"><a class="home-card">卡</a><a class="home-card">卡</a><a class="home-card">卡</a><a class="home-card">卡</a></div>`;
const 页 = (空: boolean) => `<meta charset='utf-8'><main style="padding:24px">
  <div class="cli${空 ? " cli-empty" : ""}"><div class="cli-ck"><div class="cli-ck-g">
    <div class="cli-col cli-frame">${空 ? `<div class="cli-welcome">问候${条}</div>` : `<div class="cli-log"><div class="cli-turn"><div class="cli-user"><div class="cli-bubble">本月新增几个项目</div></div><div class="cli-a">回答</div></div></div>${条}`}
      <div class="cli-composer"><div class="cli-input">输入</div></div></div>
  </div></div></div></main>`;

async function 打开(空: boolean, width: number): Promise<Page> {
  const page = await browser.newPage({ viewport: { width, height: 800 }, reducedMotion: "reduce" }); page.setDefaultTimeout(5000);
  await page.route("http://ent.test/**", r => r.fulfill({ contentType: "text/html", body: 页(空) }));
  await page.goto("http://ent.test/dashboard");
  await page.addStyleTag({ content: 读全局样式() });
  // 全套高负载下样式表生效、排版落定会慢一拍（HC-5 量到过差 8px，即 body 默认外边距还在）：
  // 等条件，不等固定时间——字体就绪，且连续两帧各格位置尺寸不再变
  await page.evaluate(() => document.fonts.ready.then(() => new Promise<void>((resolve) => {
    const 量 = () => Array.from(document.querySelectorAll(".cli-ck-g, .cli-col, .home-cards")).map((e) => { const r = e.getBoundingClientRect(); return `${r.left},${r.right},${r.width}`; }).join("|");
    let 上 = "";
    const 帧 = () => { const 这 = 量(); if (这 === 上) resolve(); else { 上 = 这; requestAnimationFrame(帧); } };
    requestAnimationFrame(帧);
  })));
  return page;
}
const 框 = (page: Page, sel: string) => page.locator(sel).first().evaluate((e) => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, w: r.width }; });

// 12-25 改版（用户选设计稿）：右侧一列卡收成框里横排一条，对话一列居中 760
const 卡在框里一行 = async (page: Page) => {
  const 格 = await 框(page, ".cli-ck-g"), 列 = await 框(page, ".cli-col"), 卡 = await 框(page, ".home-cards");
  expect(列.w).toBeLessThanOrEqual(760);
  expect(Math.abs((列.l - 格.l) - (格.r - 列.r))).toBeLessThan(2);
  expect(卡.l).toBeGreaterThanOrEqual(列.l);
  expect(卡.r).toBeLessThanOrEqual(列.r);
  expect(new Set(await page.locator(".home-card").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)))).size).toBe(1);
};

it("还没问：对话一列居中 760，四个数在框里横排一行", async () => {
  const page = await 打开(true, 1280);
  expect(await page.locator(".home-cards").isVisible()).toBe(true);
  await 卡在框里一行(page);
  await page.close();
});

it("问过之后（格宽 <1340）：卡收起，对话铺满，你的话贴右边", async () => {
  const page = await 打开(false, 1280);
  expect(await page.locator(".home-cards").isVisible()).toBe(false);
  // 全套并发跑时排版偶尔慢一拍（10-31 pre-push 量到差 8px）：等到量得稳再判
  await expect.poll(async () => Math.abs((await 框(page, ".cli-col")).w - (await 框(page, ".cli-ck-g")).w), { timeout: 3000 }).toBeLessThan(1);
  await expect.poll(async () => Math.abs((await 框(page, ".cli-bubble")).r - (await 框(page, ".cli-log")).r), { timeout: 3000 }).toBeLessThan(1);
  await page.close();
});

it("窄格（手机）问过之后卡也收起", async () => {
  const page = await 打开(false, 375);
  expect(await page.locator(".home-cards").isVisible()).toBe(false);
  await page.close();
  const 空页 = await 打开(true, 375);
  expect(await 空页.locator(".home-cards").isVisible()).toBe(true);
  await 空页.close();
});

// 12-07 用户：开始聊天之后右侧四张卡任何宽度都不显示（原 HC-5「格宽 ≥1340 卡不收」作废）；对话铺满这一格
// main 左右内边距各 24：格宽 = 视口 − 48
for (const 宽 of [1920, 2560, 1388, 1387]) {
  it(`问过之后（视口 ${宽}，格宽 ${宽 - 48}）：卡也收起，对话铺满这一格`, async () => {
    const page = await 打开(false, 宽);
    expect(await page.locator(".home-cards").isVisible()).toBe(false);
    await expect.poll(async () => Math.abs((await 框(page, ".cli-col")).w - (await 框(page, ".cli-ck-g")).w), { timeout: 3000 }).toBeLessThan(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.close();
  });
  it(`还没问（视口 ${宽}）：一列居中，四个数横排`, async () => {
    const page = await 打开(true, 宽);
    expect(await page.locator(".home-cards").isVisible()).toBe(true);
    await 卡在框里一行(page);
    await page.close();
  });
}
