/**
 * 设置 → 功能使用情况（FeatureUsageTab.tsx，T-0741）界面：没给这个 prop（不是系统管理员）网址带 tab 也没有这一栏；
 * 默认 4 周、没人用在最前；能换周数、按状态筛；读失败一句话 + 重试，别的栏照常；390 宽页面不横滚。数据全是编的
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { chromium, type Browser, type Page } from "playwright";
import { 打包, 开页, 调用们 } from "./settings-ui-kit";

let browser: Browser, bundle: string;
beforeAll(async () => {
  bundle = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import V from '@/app/(app)/settings/SettingsView';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import {查功能使用} from '@/app/(app)/settings/feature-usage-actions';
    window.__render=(p)=>{createRoot(document.getElementById('root')).render(<App><div className='shell'><main className='main app-content'><V business={DEFAULT_BUSINESS} {...p} 功能使用={p.给?{查:查功能使用}:null}/></main></div></App>)};`);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const props = (给: boolean) => ({
  users: [], me: { id: "u0", name: "成员0", email: "u0@example.com", role: "ADMIN", title: "" },
  isAdmin: true, 只读: false, 只个人: false, 身份: "系统管理员", 企业版: true, 我的角色: ["director"], logs: [], 导出记录: [],
  llm: { source: null, baseUrl: "", model: "", keyMasked: null, options: [] }, aiUsage: [], 机器: null, 给,
});
/** 页面打开前装好假动作：第一次拉就拿到数；window.__坏 = true 时读失败 */
const 装假 = (坏 = false) => async (page: Page) => {
  await page.addInitScript((坏) => {
    const w = window as unknown as { __坏: boolean; __act: (n: string, 周: number) => unknown };
    w.__坏 = 坏;
    w.__act = (n, 周) => {
      if (n !== "查功能使用") return { ok: true };
      if (w.__坏) return { ok: false, error: "功能使用情况暂时读不到，请稍后再试" };
      const 周们 = Array.from({ length: 周 }, (_, i) => `2099-${String(12 - Math.floor(i / 4)).padStart(2, "0")}-${String(28 - (i % 4) * 7).padStart(2, "0")}`);
      const 行 = (名: string, 状态: string, 次: number) => ({ 名, 状态, 周: 周们.map(() => ({ 人: 次 ? 2 : 0, 次 })) });
      return { ok: true, 数据: { 周们, 行们: [行("编造的一个特别特别长的功能名字用来看省略号", "没人用", 0), 行("编造功能乙", "没打开", 0), 行("编造功能丙", "在用", 7)] } };
    };
  }, 坏);
};
const 行 = (page: Page) => page.locator("[data-testid=feature-usage] .ant-table-row");

it("没给这个 prop：?tab=feature-usage 打开也没有这一栏", async () => {
  const { page, errors } = await 开页(browser, bundle, props(false), 1366, "?tab=feature-usage", 装假());
  try {
    await page.locator('[data-set-group="data"] .set-nav-grp').click();
    await page.getByRole("tab", { name: /操作日志/ }).waitFor();
    expect(await page.getByRole("tab", { name: /功能使用情况/ }).count()).toBe(0);
    expect(await page.locator("[data-testid=feature-usage]").count()).toBe(0);
    expect((await 调用们(page)).filter(([n]) => n === "查功能使用")).toEqual([]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

for (const w of [390, 1440]) {
  it(`${w} 宽：默认 4 周、没人用在最前；换周数、按状态筛；页面不横滚、长名电脑一行省略号、手机折行写全`, async () => {
    const { page, errors } = await 开页(browser, bundle, props(true), w, "?tab=feature-usage", 装假());
    try {
      await page.addStyleTag({ content: "body{margin:0}" });
      await 行(page).first().waitFor();
      expect(await 行(page).count()).toBe(3);
      expect(await 行(page).first().innerText()).toContain("没人用");
      const 头 = page.locator("[data-testid=feature-usage] thead").first();
      expect(await 头.locator("th").count()).toBe(6);
      expect(await 头.innerText()).toContain("本周");
      expect(await 行(page).nth(2).innerText()).toContain("2 人 · 7 次");
      const 长 = await 行(page).first().locator(".ml-cell").evaluate((el) => ({ 截: el.scrollWidth > el.clientWidth, 高: el.getBoundingClientRect().height }));
      if (w < 768) { // 手机：功能名折行露全（UI-1226 有意改）
        expect(长.截).toBe(false);
        expect(长.高).toBeGreaterThan(30);
        expect((await 行(page).first().locator(".ml-cell").innerText()).replace(/\s/g, "")).toBe("编造的一个特别特别长的功能名字用来看省略号");
      } else {
        expect(长.截).toBe(true);
        expect(长.高).toBeLessThan(30);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      if (process.env.T0741_SHOT) await page.locator("[data-testid=feature-usage]").screenshot({ path: `${process.env.T0741_SHOT}/fu-${w}.png` });

      await page.getByRole("combobox", { name: "按状态筛" }).click();
      await page.locator(".ant-select-item-option", { hasText: "在用" }).click();
      await page.getByText("共 1 个功能").waitFor();
      expect(await 行(page).count()).toBe(1);

      await page.getByRole("combobox", { name: "看几周" }).click();
      await page.locator(".ant-select-item-option", { hasText: "最近 8 周" }).click();
      await page.waitForFunction(() => document.querySelectorAll("[data-testid=feature-usage] thead th").length === 10);
      expect((await 调用们(page)).filter(([n]) => n === "查功能使用").map(([, a]) => a)).toEqual([[4], [8]]);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
}

it("读失败：这一栏只给一句话，别的栏照常；点重试读到了就出表", async () => {
  const { page, errors } = await 开页(browser, bundle, props(true), 1366, "?tab=feature-usage", 装假(true));
  try {
    await page.locator("[data-testid=feature-usage]").getByText("功能使用情况暂时读不到，请稍后再试").waitFor();
    await page.getByRole("tab", { name: /操作日志/ }).waitFor();
    await page.evaluate(() => { (window as unknown as { __坏: boolean }).__坏 = false; });
    await page.getByRole("button", { name: "重试" }).click();
    await 行(page).first().waitFor();
    expect(await page.locator("[data-testid=feature-usage] [role=alert]").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
