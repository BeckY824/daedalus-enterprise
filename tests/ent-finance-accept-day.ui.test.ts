/** 验收日期那一格（T-1157）：能改的人看到日期框、明天选不了并写明原因；不能改的人只看到文字。钟用固定毫秒数 */
import { beforeAll, afterAll, it, expect } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";
import { 北京日 } from "@/lib/enterprise/cn-workday";

const T = 1_900_000_000_000 + 9 * 3_600_000, 天 = 86_400_000;
const 日 = (n: number) => 北京日(new Date(T + n * 天));
let browser: Browser; let bundle: string;
const plugin: Plugin = { name: "stub", setup(b) {
  b.onResolve({ filter: /^\.\/accept-day-actions$|^@\/packs\/finance\/ui\/projects\/id\/finance\/accept-day-actions$/ }, (a) => ({ path: a.path, namespace: "stub" }));
  b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: "export const 改验收日期Action=async(id,d)=>{(window.交过||=[]).push([id,d]);return {ok:true}};" }));
} };
beforeAll(async () => {
  const r = await build({ stdin: { contents: `import React from 'react';import {createRoot} from 'react-dom/client';
    import {AcceptDayCell} from '@/packs/finance/ui/projects/id/finance/AcceptDay';
    createRoot(document.getElementById('root')).render(<AcceptDayCell projectId="p1" 日="${日(-3)}" 能改={window.能改} 忙={false} 跑={(f)=>f()}/>);`, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" }, plugins: [plugin], logLevel: "silent" });
  bundle = r.outputFiles[0].text; browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 开页 = async (能改: boolean) => {
  const page = await browser.newPage({ timezoneId: "Asia/Shanghai" }); page.setDefaultTimeout(5000);
  await page.clock.setFixedTime(T);
  await page.route("http://card.test/**", (r) => r.fulfill({ contentType: "text/html", body: `<meta charset='utf-8'><div id='root'></div><script>window.能改=${能改}</script>` }));
  await page.goto("http://card.test"); await page.addScriptTag({ content: bundle });
  return page;
};

it("能改的人：日期框；明天选不了，弹层里写明原因；选昨天交上去", async () => {
  const page = await 开页(true);
  const 框 = page.getByRole("textbox", { name: "验收日期" });
  expect(await 框.inputValue()).toBe(日(-3));
  await 框.click();
  await expect.poll(() => page.locator(".ant-picker-dropdown").innerText()).toContain("验收日期不能晚于今天");
  const 明天 = page.locator(`td[title="${日(1)}"]`);
  expect(await 明天.getAttribute("class")).toContain("ant-picker-cell-disabled");
  await 明天.click();
  expect(await page.evaluate(() => (window as unknown as { 交过?: unknown }).交过)).toBeUndefined();
  await page.locator(`td[title="${日(-1)}"]`).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { 交过?: unknown }).交过)).toEqual([["p1", 日(-1)]]);
  await page.close();
});

it("不能改的人：只看到文字", async () => {
  const page = await 开页(false);
  await expect.poll(() => page.locator("#root").innerText()).toContain(`验收日期 ${日(-3)}`);
  expect(await page.locator("input").count()).toBe(0);
  await page.close();
});
