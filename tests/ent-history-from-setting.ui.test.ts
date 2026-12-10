/**
 * 设置 → 组织规则 →「超时未跟进自动转」旁的「历史数据起算日期」（E-572），电脑 / 手机网页同一个设置页组件：
 *   - 系统管理员（能改）：有日期框、保存、改成不启用；保存前先预估、弹确认写明几点起算和条数，取消不存，确认才存
 *   - 其他人（只读）：只显示日期或「不启用」、生效时刻，没有输入框和按钮
 *   - 生效时刻只读显示（没记过 = —）
 *   - 768 / 1024 / 1280 / 390 不横向撑出
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import type { Browser, Page } from "playwright";
import { chromium } from "playwright";
import path from "node:path";
import { 打包, 调用们 } from "./settings-ui-kit";

let browser: Browser, 包: string;
beforeAll(async () => {
  包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import OrgTab from '@/app/(app)/settings/OrgTab';
    const 人=(id,name,bizRole)=>({id,name,deptId:null,bizRole,line:null,managerId:null,dottedManagerId:null});
    window.__render=(p)=>createRoot(document.getElementById('root')).render(<App><OrgTab value={{
      部门:[],成员:[人('a','某某超长名字的业务员'.repeat(3),'sales_mgr')],能改:p.能改,是老板:p.能改,
      规则开着:{按组织看客户:false,线索分配:false,字段权限:false,市场复核:true,超时自动转:!p.规则关,主动放弃:false,无意义沟通拦:true},字段权限:{},字段权限挡:null,改权限:{},线索分配:null,
      历史起算:p.历史起算}}/></App>);`);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 无日期: 历史 = { 日期: null, 已到: false, 今天: "2026-11-30", 生效于: null };
const 有日期: 历史 = { 日期: "2026-12-15", 已到: false, 今天: "2026-11-30", 生效于: "2026-11-21 09:30" };
type 历史 = { 日期: string | null; 已到: boolean; 今天: string; 生效于: string | null };
type 参 = { 能改: boolean; 历史起算: 历史; 规则关?: boolean };
const 开 = async (p: 参, width = 1366, 数: number | null = 37) => {
  const page = await browser.newPage({ viewport: { width, height: 860 } });
  page.setDefaultTimeout(5000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  // 动作假的要在页面渲染前就挂好（通讯录同步那块一出来就读 通讯录概况）
  await page.addInitScript((n) => {
    (window as unknown as { __act: (名: string) => unknown }).__act = (名: string) =>
      名 === "预估历史起算" ? { ok: true, 数: n } : 名 === "通讯录概况" || 名 === "飞书表概况" ? { ok: false, error: "没接" } : { ok: true };
  }, 数);
  await page.route("http://settings.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://settings.test/settings");
  await page.addStyleTag({ content: 读全局样式() });
  await page.addStyleTag({ path: path.resolve("src/app/(app)/settings/settings.css") });
  await page.addScriptTag({ content: 包 });
  await page.evaluate((x) => (window as unknown as { __render: (x: unknown) => void }).__render(x), p);
  await page.getByTestId("org-history-from").waitFor().catch((e) => { throw new Error(`${e.message}\n页面报错：${errors.join(" / ")}`); });
  return { page, errors };
};
const 调的 = async (page: Page, 名: string) => (await 调用们(page)).filter(([n]) => n === 名).map(([, a]) => a);

it("系统管理员：没设显示「不启用」，生效时刻没记过显示「—」；有日期框、保存（没选日期灰）、改成不启用（没设灰）", async () => {
  const { page, errors } = await 开({ 能改: true, 历史起算: 无日期 });
  try {
    expect(await page.getByTestId("org-history-from-value").innerText()).toBe("不启用");
    expect(await page.getByTestId("org-history-since").innerText()).toContain("—");
    expect(await page.getByTestId("org-history-from-save").isDisabled()).toBe(true);
    expect(await page.getByTestId("org-history-from-clear").isDisabled()).toBe(true);
    // 只能选明天起：日期框的 min 是明天
    expect(await page.getByTestId("org-history-from-input").getAttribute("min")).toBe("2026-12-01");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("选日期保存：先预估、弹确认写明 08:30 起算 09:00 提醒 09:30 再提醒 10:00 转和条数；取消不存，确认才存", async () => {
  const { page, errors } = await 开({ 能改: true, 历史起算: 无日期 });
  try {
    await page.getByTestId("org-history-from-input").fill("2026-12-20");
    await page.getByTestId("org-history-from-save").click();
    const 框 = page.getByRole("dialog", { name: "把历史数据起算日期设成 2026-12-20？" });
    await 框.waitFor();
    const 字 = await 框.innerText();
    const 起算日 = await page.getByTestId("org-history-from-input").inputValue(); // 取框里刚填的值，不写日期字面量
    expect(字).toContain(`${起算日} 起算（当天 08:30 起计时，遇周末、节假日顺延到下一个工作日 08:30），负责人在该客户上一条有效沟通都没记过的历史线索开始计时，09:00 提醒、09:30 再提醒、10:00 转走`)
    expect(字).not.toContain("00:00 起算")
    expect(字).not.toContain("已过起算日");
    expect(字).toContain("约 37 条线索会进计时");
    expect(字).not.toMatch(/historyFrom|enterprise\./);
    expect(await 调的(page, "预估历史起算")).toEqual([["2026-12-20"]]);
    await 框.getByRole("button", { name: /^取\s*消$/ }).click();
    await 框.waitFor({ state: "hidden" });
    expect(await 调的(page, "设历史起算日期")).toEqual([]);
    await page.getByTestId("org-history-from-save").click();
    await 框.waitFor();
    await 框.getByRole("button", { name: "确认保存" }).click();
    await expect.poll(() => 调的(page, "设历史起算日期")).toEqual([["2026-12-20"]]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("条数算不出来（数 = null）：不写数字，写起算当天按规则开始计时", async () => {
  const { page } = await 开({ 能改: true, 历史起算: 无日期 }, 1366, null);
  try {
    await page.getByTestId("org-history-from-input").fill("2026-12-20");
    await page.getByTestId("org-history-from-save").click();
    const 框 = page.getByRole("dialog", { name: "把历史数据起算日期设成 2026-12-20？" });
    await 框.waitFor();
    expect(await 框.innerText()).toContain("条数这会儿算不出来");
  } finally { await page.close(); }
});

it("已设日期：显示日期和生效时刻（北京时间）；改成不启用先确认再存 null", async () => {
  const { page, errors } = await 开({ 能改: true, 历史起算: 有日期 });
  try {
    expect(await page.getByTestId("org-history-from-value").innerText()).toBe("2026-12-15 起算 · 未到"); // 起算说明只在 org-hist-note 里，不在这行重复
    expect(await page.getByTestId("org-history-since").innerText()).toContain("2026-11-21 09:30");
    expect(await page.getByTestId("org-history-from-input").inputValue()).toBe("2026-12-15");
    await page.getByTestId("org-history-from-clear").click();
    const 框 = page.getByRole("dialog", { name: "把历史数据起算改成不启用？" });
    await 框.waitFor();
    expect(await 框.innerText()).toContain("正在计时、还没转走的历史线索会停下、不再转；已经转走的不收回");
    await 框.getByRole("button", { name: "确认不启用" }).click();
    await expect.poll(() => 调的(page, "设历史起算日期")).toEqual([[null]]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("已到起算日：保存确认框多一行「已过起算日…」，没到的没有；规则关着这一行写明不计时", async () => {
  const { page } = await 开({ 能改: true, 历史起算: { ...有日期, 已到: true }, 规则关: true });
  try {
    expect(await page.getByTestId("org-history-from").innerText()).toContain("规则关着：到日期也不计时；之后打开规则，历史线索从打开那一刻起计时");
    await page.getByTestId("org-history-from-input").fill("2026-12-20");
    await page.getByTestId("org-history-from-save").click();
    const 框 = page.getByRole("dialog", { name: "把历史数据起算日期设成 2026-12-20？" });
    await 框.waitFor();
    expect(await 框.innerText()).toContain("改成新日期后，正在计时的历史线索先停下，到新日期 08:30 重新计时");
  } finally { await page.close(); }
});

it("规则开着时没有「规则关着」那句", async () => {
  const { page } = await 开({ 能改: true, 历史起算: 有日期 });
  try { expect(await page.getByTestId("org-history-from").innerText()).not.toContain("规则关着"); } finally { await page.close(); }
});

it("只读（不能改的人）：只显示值和生效时刻，没有日期框和按钮", async () => {
  for (const 历史 of [无日期, 有日期]) {
    const { page, errors } = await 开({ 能改: false, 历史起算: 历史 });
    try {
      expect(await page.getByTestId("org-history-from-value").innerText()).toBe(历史.日期 ? "2026-12-15 起算 · 未到" : "不启用");
      expect(await page.getByTestId("org-history-from-input").count()).toBe(0);
      expect(await page.getByTestId("org-history-from-save").count()).toBe(0);
      expect(await page.getByTestId("org-history-from-clear").count()).toBe(0);
      expect(await page.getByTestId("org-history-from").innerText()).not.toContain("只有系统管理员能改");
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

it.each([390, 768, 1024, 1280])("宽 %ipx：能改 / 只读都不横向撑出，值和生效时刻一行 + 省略号", async (w) => {
  for (const 能改 of [true, false]) {
    const { page } = await 开({ 能改, 历史起算: 有日期 }, w);
    try {
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      const 溢出 = await page.evaluate(() => {
        const 盒 = document.querySelector("[data-testid=org-history-from]")!.getBoundingClientRect();
        return [...document.querySelectorAll("[data-testid=org-history-from] *")].filter((e) => e.getBoundingClientRect().right > 盒.right + 1).length;
      });
      expect(溢出).toBe(0);
      for (const id of ["org-history-from-value", "org-history-since"]) {
        const h = await page.getByTestId(id).evaluate((e) => ({ 行高: parseFloat(getComputedStyle(e).lineHeight), 高: e.getBoundingClientRect().height }));
        expect(h.高).toBeLessThanOrEqual(h.行高 * 1.5);
      }
      // 状态跟在日期后面、整句露全（不被省略号截掉）：390 宽下句尾「未到」可见
      const 值 = await page.getByTestId("org-history-from-value").evaluate((e) => ({ 截: e.scrollWidth > e.clientWidth, 字: (e as HTMLElement).innerText }));
      expect(值).toEqual({ 截: false, 字: "2026-12-15 起算 · 未到" });
    } finally { await page.close(); }
  }
});
