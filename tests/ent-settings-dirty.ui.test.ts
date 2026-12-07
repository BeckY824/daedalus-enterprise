/**
 * PR9 原型 st.dirty：12-07 起设置不再是浮层（没有关闭前确认）。改了天数就浮出「改了 N 项，还没保存」保存条，「放弃」改回原值。
 * 认 role 和文字，不认 antd 类名
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { chromium, type Browser } from "playwright";
import { 打包, 开页 } from "./settings-ui-kit";

let browser: Browser, 包: string;
beforeAll(async () => {
  包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import R from '@/app/(app)/settings/RecycleTab';import {默认三态规则} from '@/lib/project/org-rules';
    window.__render=()=>createRoot(document.getElementById('root')).render(<App><R value={{三态:{...默认三态规则,开:false},挡:null,占位词:[]}}/></App>);`);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

it("「放弃」把天数改回原值，保存条收起", async () => {
  const { page } = await 开页(browser, 包, null);
  try {
    const 格 = page.getByRole("spinbutton", { name: "内贸客户进入沉睡待定的天数" });
    const 原 = await 格.inputValue();
    await 格.fill("45");
    await 格.blur();
    await page.getByRole("button", { name: /^放\s?弃$/ }).click();
    expect(await 格.inputValue()).toBe(原);
    expect(await page.getByText("还没保存").count()).toBe(0);
  } finally { await page.close(); }
});
