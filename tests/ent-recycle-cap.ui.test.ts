/**
 * E-926 一 界面：设置块（系统管理员可编辑 / 市场管理只读）、成员行「暂停（回收次数已满）」+「确认恢复」按钮可见性与确认框、?highlight= 高亮、首页提示两种文案
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { chromium, type Browser } from "playwright";
import { 打包, 开页, 调用们 } from "./settings-ui-kit";

let browser: Browser, 包: string;
beforeAll(async () => {
  包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import Card from '@/app/(app)/settings/LeadAssignCard';
    import Line from '@/app/(app)/dashboard/RecyclePauseLine';
    window.__render=(p)=>createRoot(document.getElementById('root')).render(<App>{p.首页 !== undefined ? <Line 提示={p.首页}/> : <Card {...p}/>}</App>);`);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 行 = (userId: string, name: string, 回收暂停: unknown) => ({ userId, name, line: "内贸", 已分: 1, 配额: null, 设的配额: 30, 加额: 0, 待补: 0, 另补: 0, 持有: 2, 待认领: 0, 参与: !回收暂停, 参与状态: "允许", 能设配额: false, 能改参与: false, 参与可选: [], 轮到: null, 回收暂停 });
const 停 = (能确认恢复: boolean, 由 = "直属上级") => ({ 本月次数: { 超时: 2, 沉睡: 0 }, 能确认恢复, 由 });

it("设置块：系统管理员可编辑并保存，市场管理只读", async () => {
  const a = await 开页(browser, 包, { rows: [行("u1", "甲", null)], 回收上限: { 超时: 3, 沉睡: null, 能自领公海: false, 能改: true } });
  await a.page.getByTestId("org-recycle-cap-overdue").fill("5");
  await a.page.getByTestId("org-recycle-cap-self-claim").click();
  await a.page.getByTestId("org-recycle-cap-save").click();
  await a.page.waitForFunction(() => ((window as unknown as { __calls?: [string, unknown[]][] }).__calls ?? []).some((c) => c[0] === "存回收上限设置"));
  const 存 = (await 调用们(a.page)).find((c) => c[0] === "存回收上限设置");
  expect(存?.[1][0]).toEqual({ 超时: 5, 沉睡: null, 能自领公海: true });
  expect(a.errors).toEqual([]);
  await a.page.close();
  const b = await 开页(browser, 包, { rows: [行("u1", "甲", null)], 回收上限: { 超时: 3, 沉睡: null, 能自领公海: false, 能改: false } });
  expect(await b.page.getByTestId("org-recycle-cap-overdue").isDisabled()).toBe(true);
  expect(await b.page.getByTestId("org-recycle-cap-readonly").count()).toBe(1);
  expect(await b.page.getByTestId("org-recycle-cap-save").count()).toBe(0);
  await b.page.close();
  const c = await 开页(browser, 包, { rows: [行("u1", "甲", null)] });
  expect(await c.page.getByTestId("org-recycle-cap").count()).toBe(0);
  await c.page.close();
});

it("成员行：暂停标记；能确认恢复的才有按钮，点了先问、确认后调动作；高亮那一行", async () => {
  const p = await 开页(browser, 包, { rows: [行("u2", "乙", 停(true)), 行("u3", "丙", 停(false, "系统管理员")), 行("u4", "丁", null)] }, 1366, "?highlight=u2");
  expect(await p.page.getByTestId("org-lead-recycle-paused-u2").textContent()).toBe("暂停（回收次数已满）");
  expect(await p.page.getByTestId("org-lead-recycle-resume-u3").count()).toBe(0);
  expect(await p.page.getByTestId("org-lead-recycle-wait-u3").textContent()).toContain("系统管理员");
  expect(await p.page.getByTestId("org-lead-recycle-paused-u4").count()).toBe(0);
  expect(await p.page.getByTestId("org-lead-assign-u2").getAttribute("data-highlight")).toBe("1");
  expect(await p.page.getByTestId("org-lead-assign-u3").getAttribute("data-highlight")).toBeNull();
  await p.page.getByTestId("org-lead-recycle-resume-u2").click();
  await p.page.getByText("恢复后本月从现在起重新计数").waitFor({ state: "visible" }); // 气泡有进场动画，别立刻判
  await p.page.getByRole("button", { name: "确认恢复" }).last().click();
  await p.page.waitForFunction(() => ((window as unknown as { __calls?: [string, unknown[]][] }).__calls ?? []).some((c) => c[0] === "解除回收暂停动作"));
  expect((await 调用们(p.page)).some((c) => c[0] === "解除回收暂停动作" && c[1][0] === "u2")).toBe(true);
  expect(p.errors).toEqual([]);
  await p.page.close();
});

it("规则关着：只摆回收次数上限块和被暂停成员的确认恢复行（没有配额表），能恢复、高亮落到那一行", async () => {
  const 成员 = (userId: string, name: string, 能确认恢复: boolean, 由 = "直属上级") => ({ userId, name, 本月次数: { 超时: 2, 沉睡: 0 }, 能确认恢复, 由 });
  const p = await 开页(browser, 包, { rows: [], 回收上限: { 超时: 3, 沉睡: null, 能自领公海: false, 能改: true }, 仅回收暂停: [成员("u2", "乙", true), 成员("u3", "丙", false)] }, 1366, "?highlight=u2");
  expect(await p.page.getByTestId("org-recycle-cap").count()).toBe(1);
  expect(await p.page.getByTestId("org-recycle-cap-save").count()).toBe(1);
  expect(await p.page.getByTestId("org-lead-eta-note").count()).toBe(0);
  expect(await p.page.getByTestId("org-lead-auto-u2").count()).toBe(0);
  expect(await p.page.getByTestId("org-lead-assign-u2").getAttribute("data-highlight")).toBe("1");
  expect(await p.page.getByTestId("org-lead-assign-u3").getAttribute("data-highlight")).toBeNull();
  expect(await p.page.getByTestId("org-lead-recycle-wait-u3").textContent()).toContain("直属上级");
  await p.page.getByTestId("org-lead-recycle-resume-u2").click();
  await p.page.getByRole("button", { name: "确认恢复" }).last().click();
  await p.page.waitForFunction(() => ((window as unknown as { __calls?: [string, unknown[]][] }).__calls ?? []).some((c) => c[0] === "解除回收暂停动作"));
  expect((await 调用们(p.page)).some((c) => c[0] === "解除回收暂停动作" && c[1][0] === "u2")).toBe(true);
  expect(p.errors).toEqual([]);
  await p.page.close();
  const 空 = await 开页(browser, 包, { rows: [], 仅回收暂停: [] });
  expect(await 空.page.getByTestId("org-recycle-only-empty").count()).toBe(1);
  await 空.page.close();
});

it("T-0880 规则开着：不在成员表里的（不是销售）被暂停也列出来，能确认恢复；没有表里成员时不摆空表", async () => {
  const p = await 开页(browser, 包, { rows: [], 表外暂停们: [{ userId: "m1", name: "渠道甲", 本月次数: { 超时: 0, 沉睡: 1 }, 能确认恢复: true, 由: "直属上级" }] }, 1366, "?highlight=m1");
  expect(await p.page.getByTestId("org-lead-assign-m1").getAttribute("data-highlight")).toBe("1");
  expect(await p.page.getByTestId("org-lead-eta-note").count()).toBe(0);
  await p.page.getByTestId("org-lead-recycle-resume-m1").click();
  await p.page.getByRole("button", { name: "确认恢复" }).last().click();
  await p.page.waitForFunction(() => ((window as unknown as { __calls?: [string, unknown[]][] }).__calls ?? []).some((c) => c[0] === "解除回收暂停动作"));
  expect(p.errors).toEqual([]);
  await p.page.close();
});

it("首页提示：有上级写直属上级，没上级写系统管理员，没暂停不画", async () => {
  const a = await 开页(browser, 包, { 首页: { 次数: 3, 由: "直属上级" } });
  // 12-08 对稿：首页只画一颗状态胶囊（短句），全文收进 ⓘ 浮层（aria-label 带全文）
  const 胶囊 = a.page.getByTestId("home-recycle-pause");
  expect((await 胶囊.textContent())?.trim()).toBe("本月被系统收回 3 次 · 已暂停接收");
  expect(await 胶囊.locator(".sc-info").getAttribute("aria-label")).toContain("本月被系统收回 3 次，已暂停接收新客户和分配，需直属上级确认后恢复");
  expect(await 胶囊.evaluate((e) => e.getBoundingClientRect().width < e.parentElement!.getBoundingClientRect().width * 0.9)).toBe(true);
  await a.page.close();
  const b = await 开页(browser, 包, { 首页: { 次数: 2, 由: "系统管理员" } });
  expect(await b.page.getByTestId("home-recycle-pause").locator(".sc-info").getAttribute("aria-label")).toContain("需系统管理员确认后恢复");
  await b.page.close();
  const d = await 开页(browser, 包, { 首页: { 次数: 2, 由: "直属上级", 月: 2 } });
  expect((await d.page.getByTestId("home-recycle-pause").textContent())?.trim()).toBe("2 月被系统收回 2 次 · 已暂停接收");
  expect(await d.page.getByTestId("home-recycle-pause").locator(".sc-info").getAttribute("aria-label")).toContain("2 月被系统收回 2 次，已暂停接收新客户和分配");
  await d.page.close();
  const c = await 开页(browser, 包, { 首页: null });
  expect(await c.page.getByTestId("home-recycle-pause").count()).toBe(0);
  await c.page.close();
});

it("回收上限：改了又改回现值不算脏；保存失败保留草稿和脏标记", async () => {
  const p = await 开页(browser, 包, { rows: [行("u1", "甲", null)], 回收上限: { 超时: 3, 沉睡: null, 能自领公海: false, 能改: true } });
  await p.page.evaluate(() => { (window as unknown as { __act: unknown }).__act = () => ({ ok: false, error: "不测" }); });
  const 框 = p.page.getByTestId("org-recycle-cap-overdue");
  const 脏 = () => p.page.locator("[data-dirty-key]").count();
  await 框.fill("5");
  await p.page.waitForFunction(() => document.querySelectorAll("[data-dirty-key]").length === 1);
  expect(await 脏()).toBe(1);
  await 框.fill("3");
  await p.page.waitForFunction(() => document.querySelectorAll("[data-dirty-key]").length === 0);
  expect(await 脏()).toBe(0);
  await 框.fill("5");
  await p.page.getByTestId("org-recycle-cap-save").click();
  await p.page.waitForFunction(() => ((window as unknown as { __calls?: [string, unknown[]][] }).__calls ?? []).some((c) => c[0] === "存回收上限设置"));
  expect(await 框.inputValue()).toBe("5");
  expect(await 脏()).toBe(1);
  expect(p.errors).toEqual([]);
  await p.page.close();
});
