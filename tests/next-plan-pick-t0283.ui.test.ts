/**
 * T-0283「顺便排下次跟进」块在真浏览器里：点 3 天后 / 7 天后 / 自定义，选了才出主题（自定义才出日期），再点一次取消；
 * 390 与 1280 宽块和日期框都在视口内
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { build } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";
import { 读全局样式 } from "./css-read";

let browser: Browser, bundle: string;
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,Form} from 'antd';
    import {顺排下次跟进} from '@/app/(app)/customers/[id]/NextPlanPick';
    function 壳(){const [form]=Form.useForm();const 选=Form.useWatch('顺排选',form);window.__form=form;
      return <Form form={form} layout="vertical"><顺排下次跟进 form={form} 选={选} 改了={()=>{}}/></Form>;}
    createRoot(document.getElementById('root')).render(<App><壳/></App>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

for (const 宽 of [390, 1280]) {
  it(`${宽} 宽：选 / 取消 / 自定义出日期，块都在视口内`, async () => {
    const page = await browser.newPage({ viewport: { width: 宽, height: 800 } });
    page.setDefaultTimeout(5000);
    const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
    await page.route("http://pick.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
    await page.goto("http://pick.test/x");
    await page.addStyleTag({ content: 读全局样式() });
    await page.addScriptTag({ content: bundle });
    const 块 = page.getByTestId("fu-next-plan");
    await 块.waitFor();
    expect(await page.getByLabel("下次跟进主题").count()).toBe(0);
    await page.getByRole("button", { name: "3 天后" }).click();
    await page.getByLabel("下次跟进主题").waitFor();
    expect(await page.getByRole("button", { name: "3 天后" }).getAttribute("aria-pressed")).toBe("true");
    expect(await page.evaluate(() => (window as unknown as { __form: { getFieldValue(k: string): unknown } }).__form.getFieldValue("顺排选"))).toBe(3);
    await page.getByRole("button", { name: "7 天后" }).click();
    expect(await page.evaluate(() => (window as unknown as { __form: { getFieldValue(k: string): unknown } }).__form.getFieldValue("顺排选"))).toBe(7);
    await page.getByLabel("下次跟进日期").waitFor({ state: "detached" });
    await page.getByRole("button", { name: "自定义" }).click();
    await page.getByLabel("下次跟进日期").waitFor();
    const 框 = await 块.boundingBox();
    const 日期 = await page.getByLabel("下次跟进日期").boundingBox();
    expect(框 && 框.x >= 0 && 框.x + 框.width <= 宽, `块 ${JSON.stringify(框)}`).toBe(true);
    expect(日期 && 日期.x >= 0 && 日期.x + 日期.width <= 宽, `日期框 ${JSON.stringify(日期)}`).toBe(true);
    await page.getByRole("button", { name: "自定义" }).click();
    await page.getByLabel("下次跟进主题").waitFor({ state: "detached" });
    expect(errors).toEqual([]);
    await page.close();
  });
}
