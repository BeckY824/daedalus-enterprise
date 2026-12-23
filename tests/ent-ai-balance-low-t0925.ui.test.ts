/**
 * T-0925 设置 → AI 接入「余额低于多少时提醒」的界面：电脑 1280 和手机 390 各跑一遍。
 * 真浏览器 + 真 antd + 全局样式；服务端动作是假的，存在 window.__现 里，「刷新」= 整个卡重新挂一遍再读
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { chromium, type Browser, type Page } from "playwright";
import { 打包, 开页, 调用们 } from "./settings-ui-kit";

type 现状 = { 线: number | null; 能查: boolean; 查不到: boolean };
let browser: Browser, 包: string;
beforeAll(async () => {
  包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import C from '@/app/(app)/settings/AiBalanceLowCard';
    let root;
    window.__act=async(名,值)=>{
      if(名==='读余额提醒Action'){if(window.__读坏)throw new Error('x');return window.__现;}
      if(window.__存坏)return {ok:false,error:'没改成，请稍后再试'};
      window.__现={...window.__现,线:值};return {ok:true};
    };
    window.__render=(p)=>{Object.assign(window,p);root?.unmount();root=createRoot(document.getElementById('root'));root.render(<App><C/><i data-testid="挂好"/></App>);};`);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 默认: 现状 = { 线: null, 能查: true, 查不到: false };
const 重挂 = (page: Page, p: object = {}) => page.evaluate((x) => (window as unknown as { __render: (x: unknown) => void }).__render(x), p);
const 框 = (page: Page) => page.getByLabel("余额低于多少积分时提醒");
const 键 = (page: Page) => page.getByTestId("ai-balance-low").locator("button");
const 存过 = async (page: Page) => (await 调用们(page)).filter(([名]) => 名 === "设余额提醒Action").map(([, 参]) => 参[0]);
const 横滚 = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const 错话 = "请填大于 0 的数，不提醒就清空";

for (const 宽 of [1280, 390]) {
  const 跑 = async (p: object, 做: (page: Page) => Promise<void>) => {
    const { page, errors } = await 开页(browser, 包, p, 宽);
    try {
      await 做(page);
      expect(await 横滚(page)).toBe(0);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  };

  it(`${宽}：默认空、保存键灰；存后刷新仍是原值；清空保存 = 不提醒`, () => 跑({ __现: 默认 }, async (page) => {
    await 框(page).waitFor();
    expect(await 框(page).inputValue()).toBe("");
    expect(await 键(page).isDisabled()).toBe(true);
    await 框(page).fill("500");
    await 键(page).click();
    await page.getByText("已保存").first().waitFor();
    expect(await 键(page).isDisabled()).toBe(true);
    await 重挂(page);
    await expect.poll(() => 框(page).inputValue()).toBe("500");
    await 框(page).fill("");
    await 键(page).click();
    await page.getByText("已保存").first().waitFor();
    await 重挂(page);
    await 框(page).waitFor();
    expect(await 框(page).inputValue()).toBe("");
    expect(await 存过(page)).toEqual([500, null]);
  }));

  it(`${宽}：填 0、负数、字母、小数：不改填的字，就地说清，存不了；改对了提示就没了`, () => 跑({ __现: { ...默认, 线: 500 } }, async (page) => {
    for (const [填, 话] of [["0", 错话], ["-5", 错话], ["abc", 错话], ["1.5", "请填整数，不提醒就清空"]]) {
      await 框(page).fill(填);
      await 框(page).blur();
      expect(await page.getByRole("alert").innerText(), 填).toBe(话);
      expect(await 框(page).inputValue()).toBe(填);
      expect(await 键(page).isDisabled(), 填).toBe(true);
      expect(await 横滚(page)).toBe(0);
    }
    await 框(page).fill("300");
    expect(await page.getByRole("alert").count()).toBe(0);
    expect(await 键(page).isDisabled()).toBe(false);
    expect(await 存过(page)).toEqual([]);
  }));

  it(`${宽}：没查到余额写明要团队管理员的 Key；别的服务商写查不到；读设置失败写一句`, () => 跑({ __现: { ...默认, 线: 500, 查不到: true } }, async (page) => {
    await page.getByText("要用团队管理员的 Key 才查得到").waitFor();
    expect(await 横滚(page)).toBe(0);
    await 重挂(page, { __现: { ...默认, 能查: false } });
    await page.getByText("当前服务商查不到余额").waitFor();
    await 重挂(page, { __读坏: true });
    await page.getByText("没读到，刷新再试").waitFor();
    expect(await 框(page).count()).toBe(0);
  }));

  it(`${宽}：只读管理员（服务端回 null）看不到这块`, () => 跑({ __现: null }, async (page) => {
    await page.getByTestId("挂好").waitFor({ state: "attached" });
    await expect.poll(async () => (await 调用们(page)).length).toBeGreaterThan(0);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    expect(await page.getByTestId("ai-balance-low").count()).toBe(0);
  }));

  it(`${宽}：保存失败：说没保存上，填的数还在，能再存`, () => 跑({ __现: 默认, __存坏: true }, async (page) => {
    await 框(page).fill("500");
    await 键(page).click();
    await page.getByRole("tooltip").getByText("没改成，请稍后再试").waitFor();
    expect(await 框(page).inputValue()).toBe("500");
    expect(await 键(page).isDisabled()).toBe(false);
    expect(await 横滚(page)).toBe(0);
  }));
}
