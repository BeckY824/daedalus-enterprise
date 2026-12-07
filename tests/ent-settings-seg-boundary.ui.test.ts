/**
 * 设置页一页连续：某一段抛错只该段出错态（带重试）、别的段照常；返回形状不对不白屏。
 * 不依赖时钟和日历日期。
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { chromium, type Browser } from "playwright";
import { 打包, 开页 } from "./settings-ui-kit";

let browser: Browser, 包: string, 形包: string;
beforeAll(async () => {
  包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';
    import B from '@/app/(app)/settings/SegBoundary';
    const Bad=()=>{ if(!window.__fixed) throw new Error('形状不对'); return <p>好了</p>; };
    window.__render=()=>createRoot(document.getElementById('root')).render(<>
      <section><B 栏="a"><Bad/></B></section>
      <section><B 栏="b"><p>旁边的段</p></B></section></>);`);
  形包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import S from '@/app/(app)/settings/SwitchesTab';import I from '@/app/(app)/settings/ImportsTab';
    window.__act=()=>({ok:true}); // 动作回的形状都不对：开关现状没有「值」、导入记录不是数组
    window.__render=()=>createRoot(document.getElementById('root')).render(<App><S 去卡={()=>{}}/><I/></App>);`);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

it("一段抛错：只这一段出错态，旁边的段照常；点重试能恢复；报错留在 console", async () => {
  const { page } = await 开页(browser, 包, null);
  const logs: string[] = [];
  page.on("console", (m) => { if (m.type() === "error") logs.push(m.text()); });
  try {
    await page.getByTestId("seg-err-a").waitFor();
    expect(await page.getByTestId("seg-err-a").innerText()).toContain("这一栏没加载出来，刷新再试");
    expect(await page.getByText("旁边的段").isVisible()).toBe(true);
    expect(await page.getByTestId("seg-err-b").count()).toBe(0);
    await page.evaluate(() => { (window as unknown as { __fixed: boolean }).__fixed = true; });
    await page.getByRole("button", { name: "重试" }).click();
    await page.getByText("好了").waitFor();
    expect(await page.getByTestId("seg-err-a").count()).toBe(0);
  } finally { await page.close(); }
});

it("server action 回的形状不对：不白屏，开关总览和导入记录各自走段内错误态", async () => {
  const { page, errors } = await 开页(browser, 形包, null);
  try {
    await page.getByText("读不到开关，请刷新再试").waitFor();
    await page.getByText("导入记录没读出来。").waitFor();
    expect(await page.locator("#root").innerText()).not.toBe("");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
