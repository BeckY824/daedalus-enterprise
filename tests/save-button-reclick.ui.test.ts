/**
 * 保存键存成后再点会建两条（T-0996）。
 *   挡：对勾停留那 1.4 秒里再点、同一下点两次，「做」都只跑一次
 *   不挡：没存成（失败 / 校验不过 / 要确认被取消）能再点；存完停着的表单改了再存能存上（没传 成了 的对勾期间就能存，传了的对勾放完能存）
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { build } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, bundle: string;

beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React, { useState } from 'react'; import { createRoot } from 'react-dom/client'; import { flushSync } from 'react-dom';
    import SaveButton from '@/components/SaveButton';
    const W = window;
    W.建了 = []; W.成了次 = 0; W.回 = [];
    function 表单({ 有成了 }) {
      const [字, set字] = useState('甲');
      const 做 = async () => { await new Promise((r) => setTimeout(r, 20)); const 错 = W.回.shift(); if (错) return { ok: false, error: 错 }; W.建了.push(字); return { ok: true }; };
      return <div style={{ padding: 80 }}><input aria-label="内容" value={字} onChange={(e) => set字(e.target.value)} />
        <SaveButton 做={做} 成了={有成了 ? () => { W.成了次++; } : undefined} /></div>;
    }
    W.画 = (有成了) => flushSync(() => createRoot(document.getElementById('root')).render(<表单 有成了={有成了} />));
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type W = Record<string, any>;
async function 开(有成了: boolean, 回: string[] = []) {
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  await page.setContent("<!doctype html><meta charset='utf-8'><div id='root'></div>");
  await page.addScriptTag({ content: bundle });
  await page.evaluate(([有, 回]) => { const w = window as unknown as W; w.回 = 回; w.画(有); }, [有成了, 回] as const);
  return page;
}
const 键 = (page: Page) => page.locator("button.save-btn");
const 到 = (page: Page, 态: string) => page.locator(`button.save-btn[data-state="${态}"]`).waitFor();
const 建了 = (page: Page) => page.evaluate(() => (window as unknown as W).建了 as string[]);
const 成了次 = (page: Page) => page.evaluate(() => (window as unknown as W).成了次 as number);

describe("保存键：存成后再点（T-0996）", () => {
  it("对勾停留时再点两下：只建一条，成了 照样只调一次", async () => {
    const page = await 开(true);
    await 键(page).click();
    await 到(page, "成了");
    // 在页面里直接点：不等 playwright 的稳定判断，免得慢机器上点到对勾放完之后
    const 点时 = await page.evaluate(() => { const b = document.querySelector<HTMLButtonElement>("button.save-btn")!; const s = b.dataset.state; b.click(); b.click(); return s; });
    expect(点时).toBe("成了");
    await page.waitForFunction(() => (window as unknown as W).成了次 >= 1);
    await 到(page, "闲");
    expect(await 建了(page)).toEqual(["甲"]);
    expect(await 成了次(page)).toBe(1);
    await page.close();
  });

  it("同一下点两次：只建一条", async () => {
    const page = await 开(true);
    await page.evaluate(() => { const b = document.querySelector<HTMLButtonElement>("button.save-btn")!; b.click(); b.click(); });
    await page.waitForFunction(() => (window as unknown as W).成了次 >= 1);
    expect(await 建了(page)).toEqual(["甲"]);
    await page.close();
  });

  it("失败、校验不过、要确认被取消：没成的字还挂着就能再点，最后存上一条", async () => {
    const page = await 开(true, ["保存失败，请重试", "先把标红的格填好", "没录：可能和已有的一笔重复"]);
    for (let i = 0; i < 3; i++) {
      await 键(page).click();
      await page.waitForFunction((剩) => (window as unknown as W).回.length === 剩, 2 - i);
      await 到(page, "没成");
      expect(await 建了(page)).toEqual([]);
    }
    await 键(page).click();
    await 到(page, "成了");
    expect(await 建了(page)).toEqual(["甲"]);
    await page.close();
  });

  it("没传 成了（设置页那种停着的）：对勾还在时改了再存，照样存上", async () => {
    const page = await 开(false);
    await 键(page).click();
    await 到(page, "成了");
    await page.getByLabel("内容").fill("乙");
    const 点时 = await page.evaluate(() => { const b = document.querySelector<HTMLButtonElement>("button.save-btn")!; const s = b.dataset.state; b.click(); return s; });
    expect(点时).toBe("成了");
    await page.waitForFunction(() => (window as unknown as W).建了.length === 2);
    expect(await 建了(page)).toEqual(["甲", "乙"]);
    await page.close();
  });

  it("传了 成了 但框停着：对勾放完改了再存，照样存上", async () => {
    const page = await 开(true);
    await 键(page).click();
    await 到(page, "成了");
    // 对勾期间表单是锁着的（T-1055），放完才改得动
    await 到(page, "闲");
    await page.getByLabel("内容").fill("乙");
    await 键(page).click();
    await page.waitForFunction(() => (window as unknown as W).建了.length === 2);
    expect(await 建了(page)).toEqual(["甲", "乙"]);
    await page.close();
  });
});
