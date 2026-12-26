/**
 * T-0932 甲 10：按 ?tab= 进设置页（离开一会儿后退回来也是这样），稍后页面被带偏
 * （浏览器还原滚动、内容晚撑开），左目录高亮要跟着地址，不能停在前一栏；人自己滚了才跟着滚动走。
 * 另：换栏后保存，Next 新树到位时滚回顶上（scrollTop = 0），设置页把位置放回去；人动过、换了页就不放。
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { chromium, type Browser, type Page } from "playwright";
import { 打包, 开页 } from "./settings-ui-kit";

let browser: Browser, 页包: string;
beforeAll(async () => {
  页包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import V from '@/app/(app)/settings/SettingsView';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    window.__render=(p)=>{const r=createRoot(document.getElementById('root'));window.__leave=()=>r.unmount();r.render(<App><V business={DEFAULT_BUSINESS} {...p}/></App>)}
  `);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const props = {
  users: [], me: { id: "u1", name: "周宁", email: "u1", role: "SALES", title: "" },
  isAdmin: false, 只读: false, 只个人: true, 身份: "成员", 企业版: true, 我的角色: ["sales_mgr"],
  logs: [], llm: { source: null, baseUrl: "", model: "", keyMasked: null, options: [] }, aiUsage: [], 机器: null,
};

it("进页后被带偏到前一栏：高亮仍是地址那一栏；人滚了再跟着走", async () => {
  const { page } = await 开页(browser, 页包, props, 1280, "?tab=appearance");
  try {
    await page.locator("#appearance").waitFor();
    // 每栏都撑高，够滚；等过头一秒的对齐
    await page.addStyleTag({ content: "[data-set-sec]{min-height:1200px}" });
    await page.waitForTimeout(1300);
    const 高亮 = () => page.locator('[role="tab"][aria-selected="true"]').innerText();
    const 原 = await 高亮();
    expect(原).toContain("外观");
    const 去前栏 = () => page.evaluate(() => document.getElementById("password")!.scrollIntoView({ block: "start", behavior: "instant" }));
    await 去前栏();
    await page.waitForTimeout(300);
    expect(await 高亮()).toContain("外观");
    await page.waitForTimeout(700);
    // 位置也拉回地址那一栏
    expect(await page.evaluate(() => Math.abs(document.getElementById("appearance")!.getBoundingClientRect().top))).toBeLessThan(200);
    await page.mouse.move(900, 400);
    await page.mouse.wheel(0, -1);
    await page.waitForTimeout(300);
    await 去前栏();
    await page.waitForTimeout(300);
    expect(await 高亮()).toContain("登录与密码");
  } finally { await page.close(); }
}, 60_000);

it("进页后被带偏，人只滚一下就停：高亮对上眼前这一栏", async () => {
  const { page } = await 开页(browser, 页包, props, 1280, "?tab=appearance");
  try {
    await page.locator("#appearance").waitFor();
    await page.addStyleTag({ content: "[data-set-sec]{min-height:1200px}" });
    await page.waitForTimeout(1200);
    await page.mouse.move(900, 400);
    // 同一刻：滚轮事件 + 位置到了前一栏，之后再没有别的滚动
    await page.evaluate(() => {
      window.dispatchEvent(new WheelEvent("wheel", { deltaY: -1 }));
      document.getElementById("password")!.scrollIntoView({ block: "start", behavior: "instant" });
    });
    await page.waitForTimeout(400);
    expect(await page.locator('[role="tab"][aria-selected="true"]').innerText()).toContain("登录与密码");
  } finally { await page.close(); }
}, 60_000);

/** 换栏 → 保存（server action 的请求）答回来。回保存那一刻的位置 */
async function 换栏后存(page: Page): Promise<number> {
  await page.locator("#profile").waitFor();
  await page.addStyleTag({ content: "[data-set-sec]{min-height:1200px}" });
  await page.getByRole("tab", { name: /外观/ }).click();
  await page.waitForTimeout(1300);
  return page.evaluate(async () => { await fetch("/settings", { method: "POST", headers: { "next-action": "a" }, body: "" }); return window.scrollY; });
}
/** 新树到位：同 Next layout-router 把页面的 scrollTop 归零（测试页没写 doctype，滚的是 body，所以用 scrollingElement） */
const 跳顶 = async (page: Page) => { await page.evaluate(() => { document.scrollingElement!.scrollTop = 0; }); await page.waitForTimeout(200); };
const 位置 = (page: Page) => page.evaluate(() => window.scrollY);

describe("换栏后保存，新树到位跳回顶上", () => {
  // T-1106 起电脑宽度是正文自己滚、整页不滚；整页会被新树拉回顶上的只剩窄屏，这几条在窄屏量
  const 跑 = (名: string, 做: (page: Page, 原: number) => Promise<void>) => it(名, async () => {
    const { page } = await 开页(browser, 页包, props, 700);
    try {
      const 原 = await 换栏后存(page);
      expect(原).toBeGreaterThan(500);
      await 做(page, 原);
    } finally { await page.close(); }
  }, 60_000);

  it("电脑宽度：正文自己滚，新树到位把整页归零碰不到它", async () => {
    const { page } = await 开页(browser, 页包, props, 1280);
    try {
      await 换栏后存(page);
      const 正文位置 = () => page.evaluate(() => document.querySelector(".set-body")!.scrollTop);
      const 原 = await 正文位置();
      expect(原).toBeGreaterThan(500);
      await 跳顶(page);
      expect(await 正文位置()).toBe(原);
    } finally { await page.close(); }
  }, 60_000);

  跑("没人动过：放回保存时的位置，只放一次", async (page, 原) => {
    await 跳顶(page);
    expect(Math.abs(await 位置(page) - 原)).toBeLessThan(5);
    await 跳顶(page);
    expect(await 位置(page)).toBe(0);
  });
  跑("人先滚了：不放回", async (page) => {
    await page.mouse.move(300, 400);
    await page.mouse.wheel(0, -50);
    await page.waitForTimeout(200);
    await 跳顶(page);
    expect(await 位置(page)).toBe(0);
  });
  跑("换到别的页：不放回", async (page) => {
    await page.evaluate(() => { history.pushState(null, "", "/customers"); });
    await 跳顶(page);
    expect(await 位置(page)).toBe(0);
  });
  跑("设置页卸下后：不放回", async (page) => {
    await page.evaluate(() => { (window as unknown as { __leave: () => void }).__leave(); document.body.style.minHeight = "5000px"; window.scrollTo(0, 900); });
    await page.waitForTimeout(100);
    await 跳顶(page);
    expect(await 位置(page)).toBe(0);
  });
});
