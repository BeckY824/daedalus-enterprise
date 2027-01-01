/**
 * T-1091 丙3-3（定稿 3c）：参与名单搜姓名、线 / 参与筛选、部门路径列。
 * 名单是整份加载好的（本月分配情况 不分页），筛选在页面上做；谁能改、存什么不变。
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { chromium, type Browser, type Page } from "playwright";
import { 打包, 开页 } from "./settings-ui-kit";

let browser: Browser, 包: string;
beforeAll(async () => {
  包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import C from '@/app/(app)/settings/LeadAssignCard';
    window.__render=(p)=>createRoot(document.getElementById('root')).render(<App><div className="set-box"><C {...p}/></div></App>);`);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 行 = (userId: string, name: string, line: string | null, 参与状态: string, 部门路径?: string, 多 = {}) => ({
  userId, name, line, 部门路径, 参与状态, 参与: 参与状态 === "允许", 已分: 6, 夜间: 0, 配额: 30, 设的配额: 30, 加额: 0, 待补: 0, 另补: 0, 持有: 8, 待认领: 0,
  能设配额: true, 能改参与: true, 参与可选: ["允许", "暂停", "禁止"], 轮到: { 数: 2 }, 回收暂停: null, ...多,
});
const 行们 = [
  行("a", "成员甲", "外贸", "允许", "外贸事业部 / 销售部 / 一战队"),
  行("b", "成员乙", "内贸", "暂停", "内贸事业部 / 销售部"),
  行("c", "成员丙", null, "禁止", undefined, { bothLines: true }),
  行("d", "测试丁", "内贸", "允许", "内贸事业部 / 销售部", { 回收暂停: { 本月次数: { 超时: 3, 沉睡: 0 }, 能确认恢复: true, 由: "系统管理员" } }),
];

async function 开(width = 1366) {
  const { page, errors } = await 开页(browser, 包, { rows: 行们 }, width);
  await page.getByTestId("org-lead-assign").waitFor();
  return { page, errors };
}
const 在场 = (page: Page) => page.locator("[data-testid=org-lead-assign] tbody tr").evaluateAll((els) => els.map((el) => (el as HTMLElement).dataset.testid!.replace("org-lead-assign-", "")));
const 选 = async (page: Page, testid: string, 项: string) => {
  await page.getByTestId(testid).click();
  await page.locator(`.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option[title="${项}"]`).click();
};

it("部门路径列：按定稿排在姓名后面，没部门的写「—」；配额单独一列", async () => {
  const { page, errors } = await 开();
  try {
    expect(await page.locator("[data-testid=org-lead-assign] thead th").allTextContents())
      .toEqual(["姓名", "部门路径", "业务线", "参与自动分配", "本月已分", "配额", "当前持有", "前面约几条"]);
    expect(await page.getByTestId("org-lead-dept-a").textContent()).toBe("外贸事业部 / 销售部 / 一战队");
    expect(await page.getByTestId("org-lead-dept-c").textContent()).toBe("—");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("搜姓名：只留名字里带这几个字的；清掉全回来；搜不到写一句", async () => {
  const { page, errors } = await 开();
  try {
    const 框 = page.getByTestId("org-lead-search");
    await 框.fill(" 成员 ");
    expect(await 在场(page)).toEqual(["a", "b", "c"]);
    expect(await page.getByTestId("org-lead-count").textContent()).toBe("3 / 4 人");
    await 框.fill("查无此人");
    expect(await 在场(page)).toEqual([]);
    expect(await page.getByTestId("org-lead-none").textContent()).toContain("没有符合的人");
    await 框.fill("");
    expect(await 在场(page)).toEqual(["a", "b", "c", "d"]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("线筛选：内贸 / 外贸带上两边都做的人；参与筛选：回收次数已满的算暂停；两个叠着筛", async () => {
  const { page, errors } = await 开();
  try {
    await 选(page, "org-lead-line", "内贸");
    expect(await 在场(page)).toEqual(["b", "c", "d"]);
    await 选(page, "org-lead-line", "外贸");
    expect(await 在场(page)).toEqual(["a", "c"]);
    await 选(page, "org-lead-line", "两边都做");
    expect(await 在场(page)).toEqual(["c"]);
    await 选(page, "org-lead-line", "全部业务线");
    await 选(page, "org-lead-state", "暂停");
    expect(await 在场(page)).toEqual(["b", "d"]);
    await 选(page, "org-lead-state", "允许");
    expect(await 在场(page)).toEqual(["a"]);
    await 选(page, "org-lead-state", "禁止");
    expect(await 在场(page)).toEqual(["c"]);
    await 选(page, "org-lead-line", "外贸");
    await 选(page, "org-lead-state", "暂停");
    expect(await 在场(page)).toEqual([]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("筛过以后改参与和配额，存的和改前一样（人、值）", async () => {
  const { page, errors } = await 开();
  try {
    await page.getByTestId("org-lead-search").fill("成员乙");
    await page.getByTestId("org-lead-auto-b").getByText("允许").click();
    await page.getByRole("spinbutton", { name: "成员乙 的每月配额" }).fill("12");
    await page.keyboard.press("Enter");
    await expect.poll(() => page.evaluate(() => (window as unknown as { __calls?: unknown[] }).__calls ?? []))
      .toEqual([["设自动分配参与", ["b", "允许"]], ["设配额", ["b", 12]]]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

for (const w of [390, 1024, 1366]) {
  it(`${w} 宽：整页和名单都不横滚${w === 390 ? "，搜索、筛选、参与、配额的点击区 ≥44" : ""}`, async () => {
    const { page } = await 开(w);
    try {
      const 坏 = await page.evaluate(() => {
        const 出: string[] = [];
        if (document.documentElement.scrollWidth > window.innerWidth) 出.push(`页面 ${document.documentElement.scrollWidth}`);
        for (const el of document.querySelectorAll<HTMLElement>(".org-lead-list, .org-lead-list table, .org-lead-bar"))
          if (el.scrollWidth > el.clientWidth + 1) 出.push(`${el.className} ${el.scrollWidth} > ${el.clientWidth}`);
        return 出;
      });
      expect(坏).toEqual([]);
      if (w !== 390) return;
      const 矮 = await page.locator(".org-lead-bar .ant-input-affix-wrapper, .org-lead-bar .ant-select, .org-lead-list .ant-segmented-item, .org-lead-list .ant-input-number")
        .evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().height)).filter((h) => h < 44));
      expect(矮).toEqual([]);
    } finally { await page.close(); }
  });
}

it("业务线一列：勾了两边的写「两边都做」，空着的写「没设」（T-1755）", async () => {
  const { page, errors } = await 开页(browser, 包, { rows: [行("c", "成员丙", null, "允许", undefined, { bothLines: true }), 行("e", "成员戊", null, "允许")] });
  try {
    await page.getByTestId("org-lead-assign").waitFor();
    expect(await page.locator("[data-testid=org-lead-assign] td[data-label=业务线]").allInnerTexts()).toEqual(["两边都做", "没设"]);
    await 选(page, "org-lead-line", "内贸");
    expect(await 在场(page)).toEqual(["c", "e"]);
    await 选(page, "org-lead-line", "两边都做");
    expect(await 在场(page)).toEqual(["c"]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
