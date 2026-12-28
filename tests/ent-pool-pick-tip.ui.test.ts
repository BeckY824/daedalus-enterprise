/**
 * T-1377：公海选人框里被截断的长名字，第一次悬停就出全名（悬停会顺手把这一行选中，行与底下后果话跟着变）。
 * 真 PoolAssignPicker + 真 TruncTip + 全局样式。
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, bundle: string;
const 长 = (i: number) => `第${i}位名字特别特别长的同事用来看省略号后面到底写的是什么内容尾巴${i}`;
const plugin: Plugin = { name: "pool-pick-tip", setup(b) {
  b.onResolve({ filter: /^next\/navigation$/ }, a => ({ path: a.path, namespace: "fixture" }));
  b.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({ contents: "export const usePathname=()=>'/pool';", loader: "js" }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import TruncTip from '@/components/TruncTip';
    import PoolAssignPicker from '@/app/(app)/pool/PoolAssignPicker';
    const 长 = ${长.toString()};
    const 人们 = [{value:'s',label:'短名'}, ...Array.from({length: 20}, (_, i) => ({value:'u'+i, label: 长(i)}))];
    createRoot(document.getElementById('root')).render(<><TruncTip/><PoolAssignPicker open 题="把「甲」分配给" 人们={人们}
      后果={(名) => 名 + ' 会收到通知 · 待办一起转给他 · 8 秒内可撤销'} 做={() => {}} onClose={() => {}}/></>);`, resolveDir: process.cwd(), loader: "tsx" },
    bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(宽: number, 触屏 = false): Promise<Page> {
  const page = await browser.newPage({ viewport: { width: 宽, height: 700 }, hasTouch: 触屏, isMobile: 触屏 });
  page.setDefaultTimeout(5000);
  await page.route("http://pool-pick-tip.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><style>body{margin:0}</style><div id='root'></div>" }));
  await page.goto("http://pool-pick-tip.test/");
  await page.addStyleTag({ content: 读全局样式() });
  await page.addScriptTag({ content: bundle });
  await page.locator(".pool-pick-p").first().waitFor();
  await page.waitForTimeout(500); // 弹窗进场动画走完
  return page;
}
const 行 = (page: Page, id: string) => page.locator(`.pool-pick-p[data-id="${id}"] .pool-pick-n`);
const 浮层 = (page: Page) => page.locator(".trunc-tip.is-on");
/** 鼠标移上去、停住（分几步走，和真人一样有多次 mousemove） */
async function 停在(page: Page, id: string) {
  const r = (await 行(page, id).boundingBox())!;
  await page.mouse.move(r.x + 20, r.y + r.height / 2, { steps: 3 });
  await page.waitForTimeout(500);
}

it("第一次悬停出全名；滚动名单后出的是这一行的；没截断的不出；键盘上下选不冒", async () => {
  const page = await 开(900);
  try {
    const 上边 = () => 行(page, "u0").evaluate(el => el.getBoundingClientRect().y);
    const 原位 = await 上边();
    await 停在(page, "u0");
    expect(await 上边(), "悬停选中后名单不挪").toBe(原位);
    expect(await 浮层(page).count(), "第一次悬停").toBe(1);
    expect(await 浮层(page).innerText()).toBe(长(0));

    await page.locator(".pool-pick-list").evaluate(el => { el.scrollTop = 200; });
    await page.waitForTimeout(100);
    await page.mouse.move(5, 5);
    await 停在(page, "u9");
    expect(await 浮层(page).innerText()).toBe(长(9));

    await page.mouse.move(5, 5);
    await page.locator(".pool-pick-list").evaluate(el => { el.scrollTop = 0; });
    await 停在(page, "s");
    expect(await 浮层(page).count(), "短名").toBe(0);

    await page.mouse.move(5, 5);
    await page.getByLabel("搜同事名字").focus();
    for (let i = 0; i < 6; i++) await page.keyboard.press("ArrowDown");
    await page.waitForTimeout(400);
    expect(await 浮层(page).count(), "键盘").toBe(0);
  } finally { await page.close(); }
}, 30_000);

it("手机 390 宽没有悬停：名字看得到全名，不横滚", async () => {
  const page = await 开(390, true);
  try {
    const 量 = await 行(page, "u0").evaluate(el => ({ 截: el.scrollWidth > el.clientWidth + 1, 横: document.documentElement.scrollWidth > window.innerWidth }));
    expect(量).toEqual({ 截: false, 横: false });
  } finally { await page.close(); }
}, 30_000);

it("名字很长：选中后「分给 X」不顶出弹窗（电脑、手机）", async () => {
  for (const 宽 of [900, 390]) {
    const page = await 开(宽, 宽 === 390);
    try {
      await page.locator('.pool-pick-p[data-id="u1"]').click();
      const 钮 = (await page.locator(".pool-pick-foot > .ant-btn-primary").boundingBox())!, 框 = (await page.locator(".ant-modal-container").boundingBox())!;
      expect(钮.x, `${宽} 左`).toBeGreaterThanOrEqual(框.x);
      expect(钮.x + 钮.width, `${宽} 右`).toBeLessThanOrEqual(框.x + 框.width);
    } finally { await page.close(); }
  }
});
