/**
 * 对勾期间锁表单（T-1055）：传了 成了 的框，「已保存」停那 1.4 秒里打字进不去（改了也会随框关掉丢）；
 * 关闭键照常能点；没存上、没传 成了 的页面照常可改。
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { build } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, bundle: string;

beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React, { useState } from 'react'; import { createRoot } from 'react-dom/client'; import { flushSync } from 'react-dom';
    import { Modal, Drawer } from 'antd';
    import SaveButton from '@/components/SaveButton';
    const W = window;
    W.回 = []; W.关了 = 0;
    function 表单({ 样 }) {
      const [字, set字] = useState('甲');
      const [开, set开] = useState(true);
      const 做 = async () => { await new Promise((r) => setTimeout(r, 20)); const 错 = W.回.shift(); return 错 ? { ok: false, error: 错 } : { ok: true }; };
      const 关 = () => { W.关了++; set开(false); };
      const 格 = <input aria-label="内容" value={字} onChange={(e) => set字(e.target.value)} />;
      const 键 = <SaveButton 做={做} 成了={样 === '页面' ? undefined : () => set开(false)} />;
      if (样 === '弹窗') return <Modal open={开} onCancel={关} footer={键}>{格}</Modal>;
      if (样 === '抽屉') return <Drawer open={开} onClose={关}><form onSubmit={(e) => e.preventDefault()}>{格}{键}</form></Drawer>;
      return <div style={{ padding: 80 }}>{格}{键}</div>;
    }
    W.画 = (样) => flushSync(() => createRoot(document.getElementById('root')).render(<表单 样={样} />));
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type W = Record<string, any>;
async function 开(样: string, 回: string[] = []) {
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  await page.setContent("<!doctype html><meta charset='utf-8'><div id='root'></div>");
  await page.addScriptTag({ content: bundle });
  await page.evaluate(([样, 回]) => { const w = window as unknown as W; w.回 = 回; w.画(样); }, [样, 回] as const);
  await page.getByLabel("内容").waitFor();
  return page;
}
const 到 = (page: Page, 态: string) => page.locator(`button.save-btn[data-state="${态}"]`).waitFor();
/** 在页面里直接聚焦再敲字：不等 playwright 的可操作判断，对勾只停 1.4 秒 */
async function 敲(page: Page) {
  await page.evaluate(() => document.querySelector<HTMLInputElement>('input[aria-label="内容"]')!.focus());
  await page.keyboard.press("End");
  await page.keyboard.type("乙");
  return page.evaluate(() => ({
    字: document.querySelector<HTMLInputElement>('input[aria-label="内容"]')!.value,
    态: document.querySelector<HTMLElement>("button.save-btn")!.dataset.state,
  }));
}

describe("对勾期间锁表单（T-1055）", () => {
  for (const 样 of ["弹窗", "抽屉"]) {
    it(`${样}：对勾期间打字进不去；焦点留在框里、关闭键能点`, async () => {
      const page = await 开(样);
      // 从输入框里发起（回车保存那一路）：焦点不能因为锁住掉到框外
      await page.getByLabel("内容").focus();
      await page.evaluate(() => document.querySelector<HTMLButtonElement>("button.save-btn")!.click());
      await 到(page, "成了");
      expect(await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]'))).toBe(true);
      expect(await 敲(page)).toEqual({ 字: "甲", 态: "成了" });
      await page.locator('[role="dialog"] button[aria-label="Close"]').click({ timeout: 800 });
      expect(await page.evaluate(() => (window as unknown as W).关了)).toBe(1);
      await page.close();
    });

    it(`${样}：没存上时照常可改`, async () => {
      const page = await 开(样, ["保存失败，请重试"]);
      await page.evaluate(() => document.querySelector<HTMLButtonElement>("button.save-btn")!.click());
      await 到(page, "没成");
      expect(await 敲(page)).toEqual({ 字: "甲乙", 态: "没成" });
      await page.close();
    });
  }

  it("页面型（没传 成了）：对勾期间接着改", async () => {
    const page = await 开("页面");
    await page.evaluate(() => document.querySelector<HTMLButtonElement>("button.save-btn")!.click());
    await 到(page, "成了");
    expect(await 敲(page)).toEqual({ 字: "甲乙", 态: "成了" });
    await page.close();
  });
});
