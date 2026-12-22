/**
 * T-0765 个人资料页「我的 AI 用量」：显示次数、按功能、最近 14 天；没用过一句话；390 宽不横滚；没给数据（不是企业版）不摆
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { chromium, type Browser } from "playwright";
import { 打包, 开页 } from "./settings-ui-kit";

let browser: Browser, 包: string;
beforeAll(async () => {
  包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import P from '@/app/(app)/settings/ProfileTab';
    window.__render=(p)=>createRoot(document.getElementById('root')).render(<App><P {...p}/></App>);`);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const me = { name: "周宁", title: "销售", email: "u1" };
const 每天 = (次们: number[]) => 次们.map((次, i) => ({ 日: `0000-11-${String(i + 11)}`, 次 }));

it("390 宽：次数、功能、14 天都在，不横滚；不提点数 / token / 模型 / 费用 / 额度", async () => {
  const { page, errors } = await 开页(browser, 包, { me, AI用量: { 本月: 1234, 功能: [{ 名: "问数据", 次: 1200 }, { 名: "录音点评整理", 次: 34 }], 每天: 每天([0, 0, 120, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 5]) } }, 390);
  try {
    const 块 = page.getByTestId("my-ai-usage");
    await 块.waitFor();
    const 字 = await 块.innerText();
    expect(字).toContain("我的 AI 用量");
    expect(字).toContain("本月共用了 1234 次");
    expect(await page.getByTestId("my-ai-feature").allInnerTexts()).toEqual([expect.stringMatching(/问数据\s*1200 次/), expect.stringMatching(/录音点评整理\s*34 次/)]);
    const 天 = await page.getByTestId("my-ai-day").allInnerTexts();
    expect(天).toHaveLength(14);
    expect(天[2]).toMatch(/11-13\s*120/);
    expect(天[13]).toMatch(/今天\s*5/);
    expect(字).not.toMatch(/点数|token|模型|费用|额度|排名/i);
    const 溢 = await page.evaluate(() => ({ 页: document.documentElement.scrollWidth - document.documentElement.clientWidth, 格: [...document.querySelectorAll('[data-testid="my-ai-day"]')].some((e) => e.scrollWidth > e.clientWidth) }));
    expect(溢).toEqual({ 页: 0, 格: false });
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("一次没用过：只写「本月还没有用过 AI」；上月末用过：这句 + 14 天；没给数据：整块不摆", async () => {
  const 空 = { 本月: 0, 功能: [], 每天: 每天(Array(14).fill(0)) };
  for (const [AI用量, 天数] of [[空, 0], [{ ...空, 每天: 每天([1, ...Array(13).fill(0)]) }, 14]] as const) {
    const { page } = await 开页(browser, 包, { me, AI用量 }, 390);
    try {
      await page.getByText("本月还没有用过 AI", { exact: true }).waitFor();
      expect(await page.getByTestId("my-ai-day").count()).toBe(天数);
    } finally { await page.close(); }
  }
  const { page } = await 开页(browser, 包, { me, AI用量: null }, 390);
  try {
    await page.getByTestId("profile-title").waitFor();
    expect(await page.getByTestId("my-ai-usage").count()).toBe(0);
  } finally { await page.close(); }
});

it("读失败：写「暂时读不出来，刷新试试」，不写 0、不写没用过", async () => {
  const { page } = await 开页(browser, 包, { me, AI用量: "读不出" }, 390);
  try {
    const 字 = await page.getByTestId("my-ai-usage").innerText();
    expect(字).toContain("暂时读不出来，刷新试试");
    expect(字).not.toMatch(/0|还没有用过/);
  } finally { await page.close(); }
});
