/**
 * T-0674：设置 › 组织架构「岗位接任」弹窗（界面，数据全是编的，不用日期）：
 *  ① 选了原岗位人后列出将进快照的人名（0 / 1 / 多人），名单没读到前「确认接任」点不了，确认时把名单原样带给服务端；
 *  ② 接任者设了「只看某人」同样提示「暂不产生可见变化」；
 *  ③ 撤销失败的报错写「没撤销上」，不借用登记失败的「没登记上」。
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { chromium, type Browser, type Page } from "playwright";
import { 打包, 开页, 调用们 } from "./settings-ui-kit";

let browser: Browser, 包: string;
beforeAll(async () => {
  包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import C from '@/app/(app)/settings/seg/PostHandover';
    window.__render=(x)=>createRoot(document.getElementById('root')).render(<App><C users={x.users} 组织={x.组织}/></App>);`);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 人 = (id: string, name: string, bizRole: string, active = true) => ({ id, name, email: `${id}@x.com`, title: "", role: "SALES", active, customerCount: 0, oppCount: 0, bizRole });
const 属性 = (只看?: Record<string, string>) => ({
  users: [人("a", "老岗", "marketing_mgr", false), 人("b", "新岗", "marketing_mgr"), 人("c", "销售甲", "sales"), 人("d", "只看市管", "marketing_mgr")],
  组织: { 能改: true, 是老板: true, 字段权限挡: false, 部门: [], 成员: [{ id: "b", name: "新岗", bizRole: "marketing_mgr" }, { id: "c", name: "销售甲", bizRole: "sales" }, { id: "d", name: "只看市管", bizRole: "marketing_mgr" }], 只看某人: 只看 },
});
/** 下拉用键盘选（打字搜、回车选）：弹层点选在无头浏览器里会被表单层挡 */
const 键盘选 = async (page: Page, 标签: string, 名: string) => {
  const 框 = page.getByRole("combobox", { name: 标签 });
  await 框.click();
  await 框.fill(名);
  await page.waitForFunction(() => !!document.querySelector(".ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option-active"));
  await 框.press("Enter");
};
const 开弹窗选原岗位 = async (page: Page) => {
  await page.getByRole("button", { name: "岗位接任" }).click();
  await page.getByRole("dialog").waitFor();
  await 键盘选(page, "原岗位人", "老岗");
};
const 选接任者 = async (page: Page, 名: string) => {
  await 键盘选(page, "接任者", 名);
};

type 窗 = { __act?: (n: string, ...a: unknown[]) => unknown };
const 预置 = (名单: { id: string; name: string }[]) => (page: Page) => page.addInitScript((人们) => {
  (window as unknown as 窗).__act = (n: string) => n === "读接任快照预览" ? { ok: true, 人们 } : n === "读岗位接任们" ? { ok: true, 行们: [] } : { ok: true };
}, 名单);

for (const [标题, 名单, 期望] of [
  ["0 人", [], "原岗位人名下现在没有已停用的直属下属"],
  ["1 人", [{ id: "s1", name: "渠运一" }], "这 1 位已停用成员建的：渠运一"],
  ["多人", [{ id: "s1", name: "渠运一" }, { id: "s2", name: "渠运二" }, { id: "s3", name: "渠运三" }], "这 3 位已停用成员建的：渠运一、渠运二、渠运三"],
] as const) {
  it(`名单预览：${标题}；确认接任把名单编号原样带给服务端`, async () => {
    const { page, errors } = await 开页(browser, 包, 属性(), 1366, "", 预置([...名单]));
    try {
      await 开弹窗选原岗位(page);
      await 选接任者(page, "新岗");
      expect(await page.getByTestId("post-handover-roster").innerText()).toContain(期望);
      await page.getByRole("button", { name: /确认接任/ }).click();
      await page.waitForFunction(() => ((window as unknown as { __calls?: [string, unknown[]][] }).__calls ?? []).some(([n]) => n === "岗位接任"));
      const 调 = (await 调用们(page)).filter(([n]) => n === "岗位接任").map(([, a]) => a);
      expect(调).toEqual([["a", "b", false, 名单.map((x) => x.id)]]);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);
}

it("名单还没读到时（预览请求挂着）「确认接任」点不了", async () => {
  const { page } = await 开页(browser, 包, 属性(), 1366, "", (p) => p.addInitScript(() => {
    (window as unknown as 窗).__act = (n: string) => n === "读接任快照预览" ? new Promise(() => {}) : n === "读岗位接任们" ? { ok: true, 行们: [] } : { ok: true };
  }));
  try {
    await 开弹窗选原岗位(page);
    await 选接任者(page, "新岗");
    expect(await page.getByRole("button", { name: /确认接任/ }).isDisabled()).toBe(true);
    expect(await page.getByTestId("post-handover-roster").count()).toBe(0);
  } finally { await page.close(); }
}, 60_000);

it("接任者设了「只看某人」：提示暂不产生可见变化；正常市场管理不提示", async () => {
  const { page, errors } = await 开页(browser, 包, 属性({ d: "c" }), 1366, "", 预置([]));
  try {
    await 开弹窗选原岗位(page);
    await 选接任者(page, "只看市管");
    expect(await page.getByTestId("post-handover-not-mm").count()).toBe(1);
    await 选接任者(page, "新岗");
    expect(await page.getByTestId("post-handover-not-mm").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("撤销失败：报错条写「没撤销上」，不出现「没登记上」", async () => {
  const { page, errors } = await 开页(browser, 包, 属性(), 1366, "", (p) => p.addInitScript(() => {
    (window as unknown as 窗).__act = (n: string) => n === "读岗位接任们" ? { ok: true, 行们: [{ id: "r1", 原: "a", 原名: "老岗", 接: "b", 接名: "新岗", 操作人: "x", 操作人名: "总管", 时间: "2000-01-01T00:00:00.000Z" }] }
      : n === "撤销岗位接任" ? { ok: false, error: "这条接任登记已经不在了，刷新看看" } : { ok: true, 人们: [] };
  }));
  try {
    await page.getByRole("button", { name: "岗位接任" }).click();
    await page.getByRole("dialog").waitFor();
    await page.getByTestId("post-handover-list").getByRole("button", { name: /^撤\s*销$/ }).click();
    await page.getByRole("dialog", { name: "撤销这次接任？" }).getByRole("button", { name: /^撤\s*销$/ }).click(); // 后果框的确认键
    const 条 = page.getByTestId("post-handover-revoke-err");
    await 条.waitFor();
    expect(await 条.innerText()).toContain("没撤销上");
    expect(await page.getByTestId("post-handover-err").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("确认被服务端拒（名单有变化）：重读名单显示新名单，再确认带新编号", async () => {
  const { page, errors } = await 开页(browser, 包, 属性(), 1366, "", (p) => p.addInitScript(() => {
    let 读次 = 0, 接次 = 0;
    (window as unknown as 窗).__act = (n: string) => {
      if (n === "读接任快照预览") return { ok: true, 人们: ++读次 === 1 ? [{ id: "s1", name: "渠运一" }] : [{ id: "s1", name: "渠运一" }, { id: "s2", name: "渠运二" }] };
      if (n === "岗位接任") return ++接次 === 1 ? { ok: false, error: "原岗位人名下已停用的人有变化，请重新选一下原岗位人再确认名单" } : { ok: true };
      return n === "读岗位接任们" ? { ok: true, 行们: [] } : { ok: true };
    };
  }));
  try {
    await 开弹窗选原岗位(page);
    await 选接任者(page, "新岗");
    await page.getByTestId("post-handover-roster").waitFor();
    await page.getByRole("button", { name: /确认接任/ }).click();
    await page.waitForFunction(() => document.querySelector('[data-testid="post-handover-roster"]')?.textContent?.includes("渠运二"));
    expect(await page.getByTestId("post-handover-err").innerText()).toContain("名单有变化，已更新，请核对后再确认");
    await page.getByRole("button", { name: /确认接任/ }).click();
    await page.waitForFunction(() => ((window as unknown as { __calls?: [string, unknown[]][] }).__calls ?? []).filter(([n]) => n === "岗位接任").length >= 2);
    const 调 = (await 调用们(page)).filter(([n]) => n === "岗位接任").map(([, a]) => a);
    expect(调[1]).toEqual(["a", "b", false, ["s1", "s2"]]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("关窗重开选同一原岗位人：新名单读到前不亮旧名单、确认按钮灰", async () => {
  const { page } = await 开页(browser, 包, 属性(), 1366, "", (p) => p.addInitScript(() => {
    let 读次 = 0;
    (window as unknown as 窗).__act = (n: string) => n === "读接任快照预览" ? (++读次 === 1 ? { ok: true, 人们: [{ id: "s1", name: "渠运一" }] } : new Promise(() => {})) : n === "读岗位接任们" ? { ok: true, 行们: [] } : { ok: true };
  }));
  try {
    await 开弹窗选原岗位(page);
    await 选接任者(page, "新岗");
    await page.getByTestId("post-handover-roster").waitFor();
    await page.getByRole("button", { name: /取\s*消/ }).click();
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    await 开弹窗选原岗位(page);
    await 选接任者(page, "新岗");
    expect(await page.getByTestId("post-handover-roster").count()).toBe(0);
    expect(await page.getByRole("button", { name: /确认接任/ }).isDisabled()).toBe(true);
  } finally { await page.close(); }
}, 60_000);
