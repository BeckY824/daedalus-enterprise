/**
 * T-0283「顺便排下次跟进」块在真浏览器里：点 3 天后 / 7 天后 / 自定义，选了才出主题（自定义才出日期），再点一次取消；
 * 390 与 1280 宽块和日期框都在视口内
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { build } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";
import { 顺排日, 顺排日已过 } from "@/lib/follow-next-plan";
import { 读全局样式 } from "./css-read";

let browser: Browser, bundle: string;
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,Form} from 'antd';
    import {顺排下次跟进, AI计划行} from '@/app/(app)/customers/[id]/NextPlanPick';
    function 壳(){const [form]=Form.useForm();const 选=Form.useWatch('顺排选',form);window.__form=form;
      return <Form form={form} layout="vertical"><顺排下次跟进 form={form} 选={选} 改了={()=>{}}/>
        <AI计划行 plan={{subject:'确认报价',plannedAt:new Date(Date.UTC(2030,0,2)).toISOString().slice(0,10),method:'电话沟通',checked:true}} 手排了={选!=null} onChange={()=>{}}/></Form>;}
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

it("AI 拆出计划 + 选 3 天后：AI 行置灰并写「已手排下次跟进，这条不建」，只落手排那条；取消后恢复", async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.setDefaultTimeout(5000);
  await page.route("http://pick.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://pick.test/x");
  await page.addStyleTag({ content: 读全局样式() });
  await page.addScriptTag({ content: bundle });
  const 框 = page.getByTestId("fu-ai-plan");
  const AI行 = page.locator("label", { hasText: "同时创建下次跟进计划" });
  await AI行.waitFor();
  expect(await 框.isDisabled()).toBe(false);
  expect(await 框.isChecked()).toBe(true);
  expect(await AI行.innerText()).not.toContain("这条不建");
  await page.getByRole("button", { name: "3 天后" }).click();
  await expect.poll(() => 框.isDisabled()).toBe(true);
  expect(await 框.isChecked()).toBe(false);
  expect(await AI行.innerText()).toContain("已手排下次跟进，这条不建");
  await page.getByRole("button", { name: "3 天后" }).click();
  await expect.poll(() => 框.isDisabled()).toBe(false);
  await page.close();
});

it("自定义日期置灰按北京日：伦敦傍晚（北京已过零点）时北京的「今天」可选、前一天不可选", () => {
  const 现在 = new Date(Date.UTC(2030, 5, 10, 20, 30)); // 伦敦 21:30（6-10）/ 北京 6-11 04:30
  const 北京今天 = 顺排日(0, 现在), 前一天 = 顺排日(-1, 现在);
  expect(北京今天).toBe(顺排日(1, new Date(Date.UTC(2030, 5, 10, 8)))); // 比伦敦日期晚一天
  expect(顺排日已过(北京今天, 现在)).toBe(false);
  expect(顺排日已过(前一天, 现在)).toBe(true);
});
