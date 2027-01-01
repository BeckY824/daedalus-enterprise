/**
 * 设置 → 项目模式：改必填清单前试算（C-05）、组织规则「改回上一版」（C-02）。
 *   - 没改清单：不摆试算条；改了：停手后调一次试算，显示「改后有 N 个在推项目卡在这一步会被拦」，能点开看名单（前 20 条）；保存只调 改组织规则（保存逻辑不变）
 *   - 没给试算 / 回退动作（没权限的人）：都不摆
 *   - 改回上一版：点了先读预览，弹后果框写差异和必填试算，确认才调执行；读不出（没有更早一版）时在卡里写原因、不弹框
 *   - 390 / 1366 宽不横向溢出
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { chromium, type Browser } from "playwright";
import { 打包, 开页, 调用们 } from "./settings-ui-kit";

let browser: Browser, bundle: string;
beforeAll(async () => {
  bundle = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import T from '@/app/(app)/settings/ProjectSettingsTab';import {默认组织规则} from '@/lib/project-core/org-rules';
    const 动 = (n) => async (...a) => { (window.__calls ??= []).push([n, a]); return window.__act?.(n, ...a) ?? { ok: true }; };
    window.fetch = async (u, i) => new Response(JSON.stringify(await 动('试算必填Action')(JSON.parse(i.body).必填)));
    let root;window.__render=({__无试算=false,__无回退=false,__不能回=undefined,...p})=>(root??=createRoot(document.getElementById('root'))).render(<ConfigProvider locale={zhCN}><App><T 成员={[]} value={{角色们:[],类别们:[],企业选项:null,持有:{},提成比例:null,能改提成比例:false,
      试算必填:!__无试算,回退:__无回退?undefined:{预览:动('预览回退Action'),执行:动('回退上一版Action'),不能回:__不能回},
      挡:{字典:null,持有上限:null,节点时限:null,必填字段:null,阶段规则:null},组织规则:{...默认组织规则,节点推进:{...默认组织规则.节点推进,...p}}}}/></App></ConfigProvider>);`);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 试算样子 = { ok: true, 结果: { 总数: 3, 各节点: [{ 节点: "生产备货", 数: 3 }], 前几条: [
  { id: "p1", 名: "甲项目", 节点: "生产备货", 还差: ["备货状态（已备货）"] }, { id: "p2", 名: "乙项目", 节点: "生产备货", 还差: ["备货状态（已备货）"] }, { id: "p3", 名: "丙项目超长名称".repeat(8), 节点: "生产备货", 还差: ["备货状态（已备货）"] }], 只算了: null } };

for (const 宽 of [390, 1024, 1366]) {
  it(`${宽}px 必填试算：改了才摆、点开看名单、保存只调改组织规则；不横向溢出`, async () => {
    const { page, errors } = await 开页(browser, bundle, { 开: true, 必填: {}, 生效于: null }, 宽);
    try {
      await page.evaluate((r) => { (window as unknown as { __act: (n: string) => unknown }).__act = (n) => (n === "试算必填Action" ? r : { ok: true }); }, 试算样子);
      const 卡 = page.locator(".ant-card").filter({ has: page.locator(".ant-card-head-title", { hasText: /^节点推进$/ }) });
      await 卡.waitFor();
      expect(await 卡.getByTestId("必填试算").count()).toBe(0);
      const 框 = 卡.locator(`[aria-label="「生产备货」的必填"]`);
      await 框.click();
      await page.keyboard.type("已备货");
      await page.locator(".ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option-active").filter({ hasText: "备货状态（已备货）" }).waitFor();
      await page.keyboard.press("Enter");
      await page.keyboard.press("Escape");
      const 条 = 卡.getByTestId("必填试算");
      await 条.getByText("改后有 3 个在推项目卡在这一步会被拦（生产备货 3 个）。").waitFor();
      const 试算调用 = (await 调用们(page)).filter(([n]) => n === "试算必填Action");
      expect(试算调用.length).toBe(1);
      expect(试算调用[0][1][0]).toEqual({ 生产备货: ["已备货"] });
      expect(await 条.getByTestId("试算名单").count()).toBe(0);
      await 条.getByRole("button", { name: "看项目名单" }).click();
      await 条.getByTestId("试算名单").getByText(/生产备货 · 还差 备货状态（已备货） · 甲项目/).waitFor();
      expect(await 条.getByTestId("试算名单").locator("li").count()).toBe(3);
      expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
      // 「节点 · 还差 xxx」两段不省略，只有超长项目名「…」（丙项目超长名称 × 8）
      const 段 = await 条.getByTestId("试算名单").locator("li").nth(2).evaluate((li) => {
        const 节 = li.querySelector(".set-trial-node")!, 名 = li.querySelector(".set-trial-name")!;
        return { 节截: 节.scrollWidth > 节.clientWidth, 名截: 名.scrollWidth > 名.clientWidth };
      });
      expect(段.节截).toBe(false);
      if (宽 === 390) expect(段.名截).toBe(true);
      // 展开长名单后外层卡片不被 li 的 nowrap 撑宽：省略号生效
      expect(await 卡.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      expect(await 条.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      await 卡.getByRole("button", { name: /^保\s*存$/ }).click();
      await expect.poll(async () => (await 调用们(page)).filter(([n]) => n === "改组织规则").map(([, a]) => a[0])).toEqual([{ 节点推进: { 必填: { 生产备货: ["已备货"] } } }]);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);
}

it("没给试算 / 回退动作的人：试算条和改回上一版卡都不摆", async () => {
  const { page, errors } = await 开页(browser, bundle, { __无试算: true, __无回退: true, 开: true, 必填: { 生产备货: ["已备货"] }, 生效于: null }, 1366);
  try {
    await page.locator(".ant-card").filter({ has: page.locator(".ant-card-head-title", { hasText: /^节点推进$/ }) }).waitFor();
    expect(await page.getByTestId("改回上一版").count()).toBe(0);
    expect(await page.getByTestId("必填试算").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("改回上一版：先读预览、弹框写差异和必填试算，确认才调执行；读不出时卡里写原因", async () => {
  const { page, errors } = await 开页(browser, bundle, { 开: true, 必填: {}, 生效于: null }, 390);
  try {
    await page.evaluate((r) => {
      (window as unknown as { __act: (n: string) => unknown }).__act = (n) => {
        if (n === "预览回退Action") return { ok: true, 谁: "系统管理员甲", 后台: false, 行id: "行1", at: "2026-11-28T10:00:00.000Z", 话们: ["节点推进必填：潜客培育 没配 → 来源"], 试算: r.结果, 节点推进关: false, 回收: { 超时: 2, 三态: { 变: 5, 进公海: 1 }, 三态开关: null } };
        return { ok: true };
      };
    }, 试算样子);
    const 卡 = page.getByTestId("改回上一版");
    await 卡.getByRole("button", { name: "改回上一版" }).click();
    const 框 = page.getByRole("dialog");
    await 框.getByText("这次要撤的是：系统管理员甲 11-28 18:00（北京时间）的那次保存。").waitFor();
    await 框.getByText(/节点推进必填：潜客培育 没配 → 来源/).waitFor();
    await 框.getByText(/改后有 3 个在推项目卡在这一步会被拦/).waitFor();
    await 框.getByText(/约有 2 个项目会被收回线索公海/).waitFor();
    await 框.getByText(/约 5 位客户状态会变、其中约 1 位会到期进客户公海/).waitFor();
    expect((await 调用们(page)).filter(([n]) => n === "回退上一版Action").length).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
    await 框.getByRole("button", { name: "改回上一版" }).click();
    await expect.poll(async () => (await 调用们(page)).filter(([n]) => n === "回退上一版Action").map(([, a]) => a[0])).toEqual(["行1"]);

    // 三态开关两种方向、上一版节点推进关、后台改的
    for (const [回收, 话] of [[{ 超时: null, 三态: null, 三态开关: { 到: "开", 进公海: 4 } }, "改回后客户回收会打开，按现在的数据约 4 位客户会到期进客户公海"], [{ 超时: null, 三态: null, 三态开关: { 到: "开", 进公海: 0 } }, "改回后客户回收会打开，按现在的数据没有客户会因此到期进客户公海"], [{ 超时: null, 三态: { 变: 3, 进公海: 0 }, 三态开关: null }, "改回后约 3 位客户状态会变，没有客户会因此到期进客户公海"], [{ 超时: null, 三态: null, 三态开关: { 到: "关", 进公海: null } }, "改回后客户回收会关掉"]] as const) {
      await page.evaluate((回) => { (window as unknown as { __act: (n: string) => unknown }).__act = (n) => (n === "预览回退Action" ? { ok: true, 谁: "系统", 后台: true, 行id: "行2", at: "2026-11-28T10:00:00.000Z", 话们: [], 试算: null, 节点推进关: true, 回收: 回 } : { ok: true }); }, 回收);
      await 卡.getByRole("button", { name: "改回上一版" }).click();
      const 框2 = page.getByRole("dialog");
      await 框2.getByText(话).waitFor();
      await 框2.getByText("这次要撤的是：后台改的 11-28 18:00（北京时间）的那次保存。").waitFor();
      await 框2.getByText("改回后节点推进是关的，不拦任何项目。").waitFor();
      expect(await 框2.getByText(/卡在这一步会被拦/).count()).toBe(0);
      await 框2.getByRole("button", { name: /^取\s*消$/ }).click();
      await 框2.waitFor({ state: "hidden" });
    }

    await page.evaluate(() => { (window as unknown as { __act: (n: string) => unknown }).__act = (n) => (n === "预览回退Action" ? { ok: false, error: "还没有更早的一版留痕，没有可以改回去的" } : { ok: true }); });
    await 卡.getByRole("button", { name: "改回上一版" }).click();
    await 卡.getByRole("alert").getByText("还没有更早的一版留痕，没有可以改回去的").waitFor();
    expect(await page.getByRole("dialog").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("读不出可回的上一版：按钮置灰、写白话原因，点不了；1024 宽不溢出", async () => {
  const { page, errors } = await 开页(browser, bundle, { __不能回: "上一次是后台改的，没留可回的版本；请直接改设置", 开: true, 必填: {}, 生效于: null }, 1024);
  try {
    const 卡 = page.getByTestId("改回上一版");
    await 卡.getByTestId("不能回原因").getByText(/上一次是后台改的/).waitFor();
    expect(await 卡.getByRole("button", { name: "改回上一版" }).isDisabled()).toBe(true);
    expect((await 调用们(page)).filter(([n]) => n === "预览回退Action").length).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("试算没算完时再改清单：不发新请求，回来后按最新清单补算一次；超上限主句写「至少」", async () => {
  const { page, errors } = await 开页(browser, bundle, { 开: true, 必填: {}, 生效于: null }, 1024);
  try {
    await page.evaluate((r) => {
      const w = window as unknown as { __act: (n: string) => unknown; __放: () => void };
      w.__act = (n) => n === "试算必填Action" ? new Promise((ok) => { const 旧 = w.__放; w.__放 = () => { 旧?.(); ok({ ok: true, 结果: { ...r.结果, 只算了: 3000, 共: 9000 } }); }; }) : { ok: true };
    }, 试算样子);
    const 卡 = page.locator(".ant-card").filter({ has: page.locator(".ant-card-head-title", { hasText: /^节点推进$/ }) });
    const 选 = async (节点: string, 字: string, 项: string) => {
      await 卡.locator(`[aria-label="「${节点}」的必填"]`).click();
      await page.keyboard.type(字);
      await page.locator(".ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option-active").filter({ hasText: 项 }).waitFor();
      await page.keyboard.press("Enter");
      await page.keyboard.press("Escape");
    };
    await 选("生产备货", "已备货", "备货状态（已备货）");
    await expect.poll(async () => (await 调用们(page)).filter(([n]) => n === "试算必填Action").length).toBe(1);
    // 第二次改：再勾第二个字段（试算还没回来）
    await 卡.locator(`[aria-label="「生产备货」的必填"]`).click();
    await page.keyboard.type("备货");
    await page.locator(".ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option:not(.ant-select-item-option-selected)").first().click();
    await page.keyboard.press("Escape");
    await page.waitForTimeout(1200);
    expect((await 调用们(page)).filter(([n]) => n === "试算必填Action").length).toBe(1);
    await page.evaluate(() => (window as unknown as { __放: () => void }).__放());
    await expect.poll(async () => (await 调用们(page)).filter(([n]) => n === "试算必填Action").length).toBe(2);
    await page.evaluate(() => (window as unknown as { __放: () => void }).__放());
    await 卡.getByTestId("必填试算").getByText(/改后至少有 3 个在推项目/).waitFor();
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("改回上一版：超时回收有变时写明收回个数或「下次扫库时收回」，没变只写已改回上一版", async () => {
  const { page, errors } = await 开页(browser, bundle, { 开: true, 必填: {}, 生效于: null }, 1280);
  try {
    const 预览基 = { ok: true, 谁: "系统管理员甲", 后台: false, 行id: "行1", at: "2026-11-28T10:00:00.000Z", 话们: ["超时回收：7 → 3 天"], 试算: null, 节点推进关: false };
    const 情况 = [
      [{ ...预览基, 回收: { 超时: 2, 三态: null, 三态开关: null } }, { ok: true, 收回: 2 }, "已改回上一版，2 个项目回到了线索公海"],
      [{ ...预览基, 回收: { 超时: 2, 三态: null, 三态开关: null } }, { ok: true }, "已改回上一版，下次扫库时收回"],
      [{ ...预览基, 话们: ["持有上限：5 → 3"], 回收: { 超时: null, 三态: null, 三态开关: null } }, { ok: true }, "已改回上一版"],
    ] as const;
    const 卡 = page.getByTestId("改回上一版");
    for (const [预, 执, 期望] of 情况) {
      await page.evaluate(([p, r]) => {
        (window as unknown as { __act: (n: string) => unknown }).__act = (n) => (n === "预览回退Action" ? p : r);
      }, [预, 执]);
      await 卡.getByRole("button", { name: "改回上一版" }).click();
      const 框 = page.getByRole("dialog");
      await 框.getByRole("button", { name: "改回上一版" }).click();
      await 框.waitFor({ state: "hidden" });
      const 条 = page.locator(".set-note");
      await 条.waitFor();
      expect((await 条.innerText()).replace(/^!\s*|✓\s*/, "").trim()).toBe(期望);
    }
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("改回上一版：执行失败（如并发竞态）时，真实原因显示在弹窗 .csq-err 里、不落到背后的 .set-note", async () => {
  const { page, errors } = await 开页(browser, bundle, { 开: true, 必填: {}, 生效于: null }, 1280);
  try {
    await page.evaluate(() => {
      (window as unknown as { __act: (n: string) => unknown }).__act = (n) =>
        n === "预览回退Action"
          ? { ok: true, 谁: "系统管理员甲", 后台: false, 行id: "行1", at: "2026-11-28T10:00:00.000Z", 话们: ["持有上限：5 → 3"], 试算: null, 节点推进关: false, 回收: { 超时: null, 三态: null, 三态开关: null } }
          : { ok: false, error: "刚刚有人改过设置，没改回去；请刷新后再看" };
    });
    const 卡 = page.getByTestId("改回上一版");
    await 卡.getByRole("button", { name: "改回上一版" }).click();
    const 框 = page.getByRole("dialog");
    await 框.getByRole("button", { name: "改回上一版" }).click();
    const 错 = 框.locator(".csq-err");
    await 错.waitFor();
    expect(await 错.innerText()).toContain("刚刚有人改过设置，没改回去；请刷新后再看");
    expect(await page.locator(".set-note").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("T-1551：试算没回来时点保存，保存当场发出，不等试算", async () => {
  const { page, errors } = await 开页(browser, bundle, { 开: true, 必填: {}, 生效于: null }, 1024);
  try {
    await page.evaluate(() => { (window as unknown as { __act: (n: string) => unknown }).__act = (n) => (n === "试算必填Action" ? new Promise(() => {}) : { ok: true }); });
    const 卡 = page.locator(".ant-card").filter({ has: page.locator(".ant-card-head-title", { hasText: /^节点推进$/ }) });
    await 卡.locator(`[aria-label="「生产备货」的必填"]`).click();
    await page.keyboard.type("已备货");
    await page.locator(".ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option-active").filter({ hasText: "备货状态（已备货）" }).waitFor();
    await page.keyboard.press("Enter");
    await page.keyboard.press("Escape");
    await expect.poll(async () => (await 调用们(page)).filter(([n]) => n === "试算必填Action").length).toBe(1);
    await 卡.getByRole("button", { name: /^保\s*存$/ }).click();
    await expect.poll(async () => (await 调用们(page)).filter(([n]) => n === "改组织规则").length).toBe(1);
    await 卡.getByTestId("必填试算").waitFor({ state: "detached" });
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("T-1551：试算不是 Server Action（Next 在浏览器里把 Server Action 排队，保存会等它）", async () => {
  const { readFileSync } = await import("node:fs");
  expect(readFileSync("src/app/(app)/settings/revert-trial-actions.ts", "utf8")).not.toContain("function 试算必填");
  expect(readFileSync("src/app/(app)/settings/RevertTrial.tsx", "utf8")).toContain('fetch("/api/settings/required-trial"');
});
