/**
 * 12-09 3703 实操补的两条：设置页「有未保存改动时离开」要拦。
 *   - 个人资料里把名字改了不保存，点左目录别的组：吸顶弹离开提示（留下 / 放弃并离开 / 去保存），不直接切走
 *   - 点「留下」：还在原来这一组
 * 认 role、文字和 data-testid，不认 antd 内部类名；不依赖真实日期
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { chromium, type Browser } from "playwright";
import { 打包, 开页 } from "./settings-ui-kit";

let browser: Browser, 页包: string;
beforeAll(async () => {
  页包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import V from '@/app/(app)/settings/SettingsView';import * as LR from '@/lib/list-return';window.__LR=LR;import {默认三态规则} from '@/lib/project/org-rules';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    window.__act=window.__act??((n)=>n==='设系统管理员'||n==='找总管理开通'?{ok:true}:(()=>{throw new Error('不测')})()); // 一页连续后别的段（开关总览、回收站、导入记录…）滚近了也会挂、会去读数据：只放行本文件要测的动作，其余抛错（各段的读取都有 catch → 读不到），别拿 {ok:true} 当列表
    window.__render=(p)=>createRoot(document.getElementById('root')).render(<App><V business={DEFAULT_BUSINESS} {...p} 客户回收={p.客户回收===true?{三态:默认三态规则,挡:p.只读?'只有系统管理员能改':null,占位词:null}:null}/></App>);`);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 人 = (id: string, name: string, extra: Record<string, unknown> = {}) => ({ id, name, email: id, title: "", role: "SALES", active: true, customerCount: 0, oppCount: 0, followCount: 0, ...extra });
const props = (身份: "系统管理员" | "只读管理员" | "成员", extra: Record<string, unknown> = {}) => ({
  users: 身份 !== "系统管理员" ? [] : [人("u1", "周宁", { 业务角色: ["director"] }), 人("u2", "李想", { 业务角色: ["director"], 系统管理员: { on: false, 有线: true } })],
  me: { id: "u1", name: "周宁", email: "u1", role: "SALES", title: "" },
  isAdmin: 身份 === "系统管理员", 只读: 身份 === "只读管理员", 只个人: 身份 !== "系统管理员", 身份, 企业版: true,
  我的角色: 身份 === "系统管理员" ? ["director"] : 身份 === "只读管理员" ? ["admin"] : ["sales_mgr"],
  logs: [], llm: { source: null, baseUrl: "", model: "", keyMasked: null, options: [] }, aiUsage: [], 机器: null,
  ...extra,
});

it("改了名字没保存，点左目录别的组：弹离开提示，留下就还在这一组", async () => {
  const { page, errors } = await 开页(browser, 页包, props("系统管理员"), 1280, "?tab=profile");
  try {
    const 名 = page.locator('[data-set-id="profile.name"]');
    await 名.waitFor();
    await 名.click();
    await 名.press("End");
    await page.keyboard.type("改");
    await page.locator('[data-set-group="people"] .set-nav-grp').click();
    await page.getByTestId("set-leave-stay").waitFor();
    expect(await page.getByText(/处没保存/).count()).toBeGreaterThan(0);
    expect(await page.getByTestId("set-leave-drop").count()).toBe(1);
    await page.getByTestId("set-leave-stay").click();
    expect(await page.getByTestId("set-leave-stay").count()).toBe(0);
    expect(await page.locator('[data-set-group="me"] .set-nav-grp[aria-current="true"]').count()).toBe(1);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

for (const width of [1440, 1280, 390]) {
  it(`离开提示条（${width} 宽）：电脑一行放完；手机钮并排、不超过两行（T-1313）`, async () => {
    const { page, errors } = await 开页(browser, 页包, props("系统管理员"), width, "?tab=profile");
    try {
      const 名 = page.locator('[data-set-id="profile.name"]');
      await 名.waitFor();
      await 名.click();
      await 名.press("End");
      await page.keyboard.type("改");
      await page.locator('[data-set-group="people"] .set-nav-grp').click();
      const 条 = page.getByTestId("set-leave-guard");
      await 条.waitFor();
      const 量 = await 条.evaluate((el) => {
        const 钮 = ["stay", "drop", "back"].map((k) => el.querySelector<HTMLElement>(`[data-testid=set-leave-${k}]`)!.getBoundingClientRect());
        const 框 = el.getBoundingClientRect();
        return { 高: Math.round(框.height), 钮顶: 钮.map((r) => Math.round(r.top)), 钮宽: 钮.map((r) => Math.round(r.width)), 左右: 钮.map((r) => [r.left, r.right]), 在条内: 钮.every((r) => r.left >= 框.left && r.right <= 框.right + 0.5) };
      });
      console.log(`[T-1313 离开条 ${width}] ${JSON.stringify({ 高: 量.高, 钮顶: 量.钮顶, 钮宽: 量.钮宽 })}`);
      expect(new Set(量.钮顶).size).toBe(1);
      expect(量.左右[0][1]).toBeLessThan(量.左右[1][0]);
      expect(量.左右[1][1]).toBeLessThan(量.左右[2][0]);
      expect(量.在条内).toBe(true);
      // 电脑：8+40+8=56 一行；手机：字一段 + 钮一行
      expect(量.高).toBeLessThanOrEqual(width >= 768 ? 60 : 110);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);
}

const 线索分配栏 = { 行: [], 不限额: false, 回收上限: { 超时: 3, 沉睡: null, 能自领公海: false, 能改: true } };

it("线索分配卡里回收上限改了没保存：切组弹离开提示；beforeunload 只在脏时挂、改回来（干净）就摘", async () => {
  const { page, errors } = await 开页(browser, 页包, props("成员", { 我的角色: ["marketing_mgr"], 线索分配栏 }), 1280, "?tab=assign");
  try {
    // 记 beforeunload 当前挂了几个（只数页面打开后新挂的）
    await page.evaluate(() => {
      const w = window as unknown as { __bu: number };
      w.__bu = 0;
      const 加 = window.addEventListener.bind(window), 摘 = window.removeEventListener.bind(window);
      window.addEventListener = ((t: string, ...a: unknown[]) => { if (t === "beforeunload") w.__bu++; return (加 as (...x: unknown[]) => void)(t, ...a); }) as typeof window.addEventListener;
      window.removeEventListener = ((t: string, ...a: unknown[]) => { if (t === "beforeunload") w.__bu--; return (摘 as (...x: unknown[]) => void)(t, ...a); }) as typeof window.removeEventListener;
    });
    const bu = () => page.evaluate(() => (window as unknown as { __bu: number }).__bu);
    const 框 = page.getByTestId("org-recycle-cap-overdue");
    await 框.waitFor();
    expect(await bu()).toBe(0);
    await 框.fill("5");
    await page.waitForFunction(() => (window as unknown as { __bu: number }).__bu === 1);
    expect(await bu()).toBe(1);
    // 改回原值 = 干净：摘掉
    await 框.fill("3");
    await page.waitForFunction(() => (window as unknown as { __bu: number }).__bu === 0);
    expect(await bu()).toBe(0);
    // 再改一次，切组弹提示
    await 框.fill("5");
    await page.locator('[data-set-group="me"] .set-nav-grp').click();
    await page.getByTestId("set-leave-stay").waitFor();
    expect(await page.getByTestId("set-leave-drop").count()).toBe(1);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("没存就点左栏被拦、再「放弃并离开」：照样报给左栏记忆点的是哪一项（T-0903），真去那页", async () => {
  const { page, errors } = await 开页(browser, 页包, props("系统管理员"), 1280, "?tab=profile");
  try {
    const 名 = page.locator('[data-set-id="profile.name"]');
    await 名.click();
    await page.keyboard.type("改");
    await page.evaluate(() => {
      (window as unknown as { __LR: { 记进入: (p: string) => void } }).__LR.记进入("/settings");
      const nav = document.createElement("nav");
      nav.innerHTML = '<a href="/customers/b?project=pb" data-nav-key="/pool" style="position:fixed;top:0;left:0;z-index:9999">公海</a>';
      document.body.append(nav);
    });
    await page.getByRole("link", { name: "公海", exact: true }).click();
    await page.getByTestId("set-leave-drop").click();
    expect(await page.evaluate(() => (window as unknown as { __pushed: string[] }).__pushed)).toEqual(["/customers/b?project=pb"]);
    expect(await page.evaluate(() => {
      const LR = (window as unknown as { __LR: { 归属: (p: string, z: object) => { 左: string }; 左栏回来的根: (p: string) => string | null } }).__LR;
      return [LR.归属("/customers/b", { 左: "/customers", 底: "" }).左, LR.左栏回来的根("/customers/b")];
    })).toEqual(["/pool", "/pool"]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);
