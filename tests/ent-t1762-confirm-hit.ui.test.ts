/** T-1762 补：确认框（Modal.confirm、useModal）的按钮在手机上点区至少 --hit-touch；电脑不变 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build } from "esbuild";
import { chromium, type Browser } from "playwright";

let browser: Browser, bundle: string;

beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React,{useEffect} from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider,Modal} from 'antd';
    const 稿={title:'确认一下',content:'编造的说明',okText:'确定',cancelText:'取消'};
    function 页(){const [modal,holder]=Modal.useModal();useEffect(()=>{window.__静态?Modal.confirm(稿):modal.confirm(稿);},[]);return holder;}
    createRoot(document.getElementById('root')).render(<ConfigProvider><App><页/></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", define: { "process.env.NODE_ENV": '"production"' }, logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

/** 每个按钮：看上去的高度，和竖直方向实际点得到它的高度 */
async function 量(w: number, 触屏: boolean, 静态: boolean) {
  const page = await browser.newPage({ viewport: { width: w, height: 800 }, hasTouch: 触屏, isMobile: 触屏 }); page.setDefaultTimeout(5000);
  try {
    await page.setContent("<meta charset='utf-8'><meta name='viewport' content='width=device-width, initial-scale=1'><div id='root'></div>");
    await page.addStyleTag({ content: 读全局样式() });
    await page.evaluate((s) => Object.assign(window, { __静态: s }), 静态);
    await page.addScriptTag({ content: bundle });
    await page.locator(".ant-modal-confirm-btns button").nth(1).waitFor();
    await page.waitForTimeout(600); // 弹窗缩放动画走完再量
    return await page.evaluate(() => [...document.querySelectorAll(".ant-modal-confirm-btns button")].map((钮) => {
      const r = 钮.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
      let 点区 = 0;
      for (let d = -40; d <= 40; d++) if (钮.contains(document.elementFromPoint(x, y + d + 0.5))) 点区++;
      return { 高: Math.round(r.height), 点区 };
    }));
  } finally { await page.close(); }
}

for (const 静态 of [true, false]) {
  const 名 = 静态 ? "Modal.confirm" : "useModal";
  it(`390 触屏 ${名}：两个按钮点区至少 44`, async () => {
    const 钮们 = await 量(390, true, 静态);
    expect(钮们.length).toBe(2);
    for (const 钮 of 钮们) expect(钮.点区).toBeGreaterThanOrEqual(44);
  });
  it(`1280 鼠标 ${名}：点区就是按钮本身的高`, async () => {
    for (const 钮 of await 量(1280, false, 静态)) { expect(钮.高).toBeLessThan(44); expect(Math.abs(钮.点区 - 钮.高)).toBeLessThanOrEqual(1); }
  });
}
