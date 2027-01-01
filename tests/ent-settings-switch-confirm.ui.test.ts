/**
 * 设置开关 N6 / N8（11-23）：项目模式原卡上一点就生效的四项补后果框，「先数再确认」抽成共用钩子后原卡照旧。
 *   - 节点推进开关（开、关）、「管哪些项目」改回全部项目、前两个进程要沟通、往前推权限：先弹后果框，取消不存，确认才调 改组织规则
 *   - 改成「开启之后新建的」只少管：不问，当场存（ent-node-advance-scope 也钉着）
 *   - 超时回收打开：预览 0 个不弹框直接存；有的话框里写个数
 *   - 持有上限打开：框里写现在几人到上限
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { chromium, type Browser, type Page } from "playwright";
import { 打包, 开页, 调用们 } from "./settings-ui-kit";

let browser: Browser, 包: string;
beforeAll(async () => {
  包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import C from '@/app/(app)/settings/ProjectSettingsTab';import {默认组织规则} from '@/lib/project-core/org-rules';
    window.__render=(p)=>createRoot(document.getElementById('root')).render(<App><C 成员={[{id:'u1',name:'甲'},{id:'u2',name:'乙'}]} value={{角色们:[],类别们:[],
      组织规则:{...默认组织规则,节点推进:{...默认组织规则.节点推进,开:p.推进开,范围:p.范围},超时回收:{...默认组织规则.超时回收,开:p.超时开??false},公海:{...默认组织规则.公海,默认上限:3}},企业选项:null,持有:{u1:5,u2:1},提成比例:null,能改提成比例:false,时限节点:p.时限节点,
      挡:{字典:null,持有上限:null,节点时限:null,必填字段:null,阶段规则:null}}}/></App>);`);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 开 = (p: { 推进开?: boolean; 范围?: "全部" | "新建"; 超时开?: boolean; 时限节点?: "全部" | string[]; 预览?: number } = {}) => 开页(browser, 包, { 推进开: false, 范围: "全部", ...p }).then(async (r) => {
  await r.page.evaluate((n) => { (window as unknown as { __act: (名: string) => unknown }).__act = (名: string) => (名 === "预览超时回收" ? { ok: true, 个数: n, 团队: false } : { ok: true, 收回: 0 }); }, p.预览 ?? 0);
  return r;
});
const 改了 = async (page: Page) => (await 调用们(page)).filter(([n]) => n === "改组织规则").map(([, a]) => a[0]);

it("前两个进程要沟通、往前推权限：先弹后果框；取消不存，确认才存", async () => {
  const { page, errors } = await 开();
  try {
    await page.getByRole("switch", { name: "前两个进程要沟通" }).click();
    const 框 = page.getByRole("dialog", { name: "打开「前两个进程各要一条沟通」？" });
    await 框.waitFor();
    expect(await 框.innerText()).toContain("影响谁");
    await 框.getByRole("button", { name: /^取\s*消$/ }).click();
    await 框.waitFor({ state: "hidden" });
    expect(await 改了(page)).toEqual([]);
    expect(await page.getByRole("switch", { name: "前两个进程要沟通" }).isChecked()).toBe(false);

    // 需求状态补全期已去掉（E-1107 第 4 题）：页面上不再有这个开关
    expect(await page.getByRole("switch", { name: "需求状态补全期" }).count()).toBe(0);

    await page.getByRole("radio", { name: /仅上级推/ }).click();
    const 框2 = page.getByRole("dialog", { name: "「谁能往前推进程」改成「仅上级推」？" });
    expect(await 框2.innerText()).toContain("有直属上级的负责人自己推不动，由直属上级和总管理推");
    await 框2.getByRole("button", { name: "确认改" }).click();
    await expect.poll(() => 改了(page)).toEqual([{ 阶段: { 推进权限: "仅上级推" } }]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("节点推进：开、关都先弹后果框；改回全部项目弹框，改成新建的不问", async () => {
  const a = await 开();
  try {
    await a.page.getByRole("switch", { name: "节点推进" }).click();
    const 框 = a.page.getByRole("dialog", { name: "打开「节点推进」？" });
    expect(await 框.innerText()).toContain("存量项目下次保存或点「完成节点」时按必填走");
    await 框.getByRole("button", { name: /^取\s*消$/ }).click();
    expect(await 改了(a.page)).toEqual([]);
  } finally { await a.page.close(); }

  const b = await 开({ 推进开: true, 范围: "新建" });
  try {
    await b.page.getByRole("switch", { name: "节点推进" }).click();
    await b.page.getByRole("dialog", { name: "关掉「节点推进」？" }).waitFor();
    await b.page.getByRole("button", { name: /^取\s*消$/ }).click();
    await b.page.getByText("全部项目", { exact: true }).click();
    const 框 = b.page.getByRole("dialog", { name: "节点推进改成管全部项目？" });
    await 框.getByRole("button", { name: "确认改" }).click();
    await expect.poll(() => 改了(b.page)).toEqual([{ 节点推进: { 范围: "全部" } }]);
  } finally { await b.page.close(); }
});

it("超时回收打开：先数 0 个不弹框直接存；有 3 个框里写明个数（原卡和总览共用一个钩子）", async () => {
  const a = await 开({ 预览: 0 });
  try {
    await a.page.getByRole("switch", { name: "超时回收", exact: true }).click();
    await expect.poll(() => 改了(a.page)).toEqual([{ 超时回收: { 开: true } }]);
    expect(await a.page.getByRole("dialog").count()).toBe(0);
  } finally { await a.page.close(); }

  const b = await 开({ 预览: 3 });
  try {
    await b.page.getByRole("switch", { name: "超时回收", exact: true }).click();
    const 框 = b.page.getByRole("dialog", { name: "按新设置，现在会有 3 个项目回到线索公海" });
    await 框.getByRole("button", { name: "确认打开" }).click();
    await expect.poll(() => 改了(b.page)).toEqual([{ 超时回收: { 开: true } }]);
  } finally { await b.page.close(); }
});

it("持有上限打开：先数已到上限几人（默认 3 个，甲手上 5 个）", async () => {
  const { page } = await 开();
  try {
    await page.getByRole("switch", { name: "项目持有上限" }).click();
    const 框 = page.getByRole("dialog", { name: "开持有上限？" });
    expect(await 框.innerText()).toContain("按 3 个算，现在有 1 人已经到了上限");
    await 框.getByRole("button", { name: "开持有上限" }).click();
    await expect.poll(() => 改了(page)).toEqual([{ 公海: { 持有上限开: true } }]);
  } finally { await page.close(); }
});

it("隐藏潜客培育（10.1 审后）：阶段规则里有开关，拨开先弹后果框，确认才存", async () => {
  const { page, errors } = await 开();
  try {
    const 键 = page.getByRole("switch", { name: "隐藏潜客培育" });
    await 键.waitFor();
    expect(await 键.isChecked()).toBe(false);
    await 键.click();
    const 框 = page.getByRole("dialog", { name: /隐藏潜客培育/ });
    await 框.waitFor();
    await 框.getByRole("button", { name: "确认打开" }).click();
    await expect.poll(() => 改了(page)).toEqual([{ 阶段: { 隐藏潜客培育: true } }]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("超时回收关着时：写明「关着，天数可以先改」、天数框可见且按权限启用、能保存且不弹回收确认（T-0180）", async () => {
  const { page, errors } = await 开({ 超时开: false, 预览: 3 });
  try {
    const 卡 = page.locator(".ant-card").filter({ has: page.locator(".ant-card-head-title", { hasText: /^超时回收$/ }) });
    await 卡.waitFor();
    expect(await 卡.getByRole("switch", { name: "超时回收", exact: true }).isChecked()).toBe(false);
    const 文 = await 卡.innerText();
    expect(文).toContain("打开后，没填天数的进程按 7 天算");
    expect(文).toContain("关着，天数可以先改");
    const 潜客格 = 卡.getByRole("spinbutton", { name: "「潜客培育」的处理时长" });
    await 潜客格.waitFor();
    expect(await 潜客格.isDisabled()).toBe(false);
    await 潜客格.fill("10");
    await 潜客格.blur();
    await 卡.getByRole("button", { name: /^保\s*存$/ }).click();
    await expect.poll(() => 改了(page)).toEqual([{ 超时回收: { 节点天数: { 潜客培育: 10 }, 外贸节点天数: {} } }]);
    expect(await page.getByRole("dialog").count()).toBe(0);
    expect((await 调用们(page)).filter(([n]) => n === "预览超时回收")).toEqual([]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }

  const 限权 = await 开({ 超时开: false, 时限节点: ["潜客培育"] });
  try {
    const 卡 = 限权.page.locator(".ant-card").filter({ has: 限权.page.locator(".ant-card-head-title", { hasText: /^超时回收$/ }) });
    expect(await 卡.getByRole("spinbutton", { name: "「潜客培育」的处理时长" }).isDisabled()).toBe(false);
    expect(await 卡.getByRole("spinbutton", { name: "「线索验证」的处理时长" }).isDisabled()).toBe(true);
    expect(限权.errors).toEqual([]);
  } finally { await 限权.page.close(); }
});

it("超时回收开着：不显示「关着」那句；改天数照旧先数再确认（对拍）", async () => {
  const { page, errors } = await 开({ 超时开: true, 预览: 0 });
  try {
    const 卡 = page.locator(".ant-card").filter({ has: page.locator(".ant-card-head-title", { hasText: /^超时回收$/ }) });
    await 卡.waitFor();
    expect(await 卡.innerText()).not.toContain("关着，天数可以先改");
    const 格 = 卡.getByRole("spinbutton", { name: "「潜客培育」的处理时长" });
    await 格.fill("10");
    await 格.blur();
    await 卡.getByRole("button", { name: /^保\s*存$/ }).click();
    await expect.poll(() => 改了(page)).toEqual([{ 超时回收: { 节点天数: { 潜客培育: 10 }, 外贸节点天数: {} } }]);
    expect((await 调用们(page)).filter(([n]) => n === "预览超时回收").length).toBe(1);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("超时回收关着：1440 / 1280 / 1024 / 390 四档下，天数框都在卡内、不横向溢出，内贸 / 外贸两格各自成对不被拆开（T-0180 实量）", async () => {
  const 量 = [] as { w: number; 溢出: boolean; 越界: number; 拆开: number; 行数: number }[];
  for (const w of [1440, 1280, 1024, 390]) {
    const { page, errors } = await 开页(browser, 包, { 推进开: false, 范围: "全部", 超时开: false }, w);
    try {
      const 卡 = page.locator(".ant-card").filter({ has: page.locator(".ant-card-head-title", { hasText: /^超时回收$/ }) });
      await 卡.getByRole("spinbutton", { name: "「潜客培育」的处理时长" }).waitFor();
      const r = await 卡.evaluate((el) => {
        const 卡框 = el.getBoundingClientRect();
        const 框们 = [...el.querySelectorAll<HTMLElement>(".set-timeout-pair")];
        const 越界 = 框们.filter((b) => { const x = b.getBoundingClientRect(); return x.left < 卡框.left - 0.5 || x.right > 卡框.right + 0.5; }).length;
        // 一对里「内贸 / 外贸」字和输入框要在同一行（顶部相差不到半个框高）
        const 拆开 = 框们.filter((b) => { const [字, 输] = [b.firstElementChild!.getBoundingClientRect(), b.querySelector(".ant-input-number")!.getBoundingClientRect()]; return Math.abs(字.top + 字.height / 2 - (输.top + 输.height / 2)) > 输.height / 2; }).length;
        return { 溢出: document.documentElement.scrollWidth > document.documentElement.clientWidth, 越界, 拆开, 行数: 框们.length };
      });
      量.push({ w, ...r });
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
  console.log("超时回收卡四档实量", JSON.stringify(量));
  for (const x of 量) {
    expect(x.行数, `${x.w} 档应有各进程的内贸 / 外贸两格`).toBeGreaterThan(0);
    expect(x.溢出, `${x.w} 档横向溢出`).toBe(false);
    expect(x.越界, `${x.w} 档天数格越出卡片`).toBe(0);
    expect(x.拆开, `${x.w} 档「内贸 / 外贸」字与输入框被拆行`).toBe(0);
  }
});
