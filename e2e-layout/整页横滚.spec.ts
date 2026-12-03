/**
 * 阶段 1 整页横滚闸门（P2 1.3）。只断言整页 document.documentElement.scrollWidth <= clientWidth。
 * 页面清单是下面的数组，以后加页往数组里加一项。
 * 数据在起服务前灌好（e2e-layout/企业版.ts）：60 字客户名 gate-c60、超长项目名、20 个联系方式、超长备注。
 * 宽度两档：390、1280。这一阶段不修页面，红了就把页面 × 宽度 × 超出像素记进交回。
 *
 *   LAYOUT_PAGE=1 E2E_PORT=3620 npx playwright test -c playwright.layout.config.ts
 *
 * 不进 CI 分片（playwright.layout.config.ts 的 不进分片）。总控定了再排进某一片。
 */
import { test, expect, type Page } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { 企业版进门, 企业版种子, 企业版目录 } from "./企业版";
import { 关掉弹窗 } from "./排版闸门";

type 页面 = { 名: string; 址: string; 存?: Record<string, string>; 饼?: Record<string, string>; 页签?: string };

/** 设置里系统管理员看得到的页签。某栏这次没摆出来会记「页签没开」，不当成这一栏的横滚 */
const 设置页签: [名: string, key: string][] = [
  ["个人资料", "profile"],
  ["登录与密码", "password"],
  ["快捷键", "keymap"],
  ["外观", "appearance"],
  ["我能做什么", "perm"],
  ["开关总览", "switches"],
  ["团队成员", "members"],
  ["组织架构", "org"],
  ["客户回收", "recycle"],
  ["项目模式", "project"],
  ["业务配置", "business"],
  ["AI接入", "ai"],
  ["导入记录", "imports"],
  ["企业版导入", "enterprise"],
  ["导出记录", "exports"],
  ["合并台账", "merges"],
  ["回收站", "trash"],
  ["操作日志", "audit"],
];

/** 常用页面。项目看板、总览是为了对照 D-25 的管道和 D-28 的总览，加页就往这个数组加 */
export function 页面清单(种子 = 企业版种子()): 页面[] {
  return [
    { 名: "首页", 址: "/" },
    { 名: "客户列表", 址: "/customers", 饼: { "customers-view": "list" } },
    { 名: "客户详情", 址: "/customers/gate-c60" },
    { 名: "项目列表", 址: "/projects", 存: { "projects-view": JSON.stringify("列表") } },
    { 名: "项目看板", 址: "/projects", 存: { "projects-view": JSON.stringify("看板") } },
    { 名: "项目详情", 址: `/customers/gate-c60?project=${种子.六十项目}` },
    { 名: "公海", 址: "/projects?pool=1", 存: { "projects-view": JSON.stringify("看板") } },
    { 名: "总览", 址: "/overview" },
    ...设置页签.map(([名, key]) => ({ 名: `设置-${名}`, 址: `/settings?tab=${key}`, 页签: key })),
  ];
}

const 宽度们 = [
  { 宽: 390, 高: 844 },
  { 宽: 1280, 高: 800 },
] as const;

type 量 = { scrollWidth: number; clientWidth: number; bodyScrollWidth: number };
type 一行 = { 页面: string; 宽度: number; 超出: number; 位置: string; 注: string };

async function 打开(page: Page, p: 页面) {
  if (p.饼) {
    const url = new URL(page.url()).origin;
    await page.context().addCookies(Object.entries(p.饼).map(([name, value]) => ({ name, value, url })));
  }
  if (p.存) {
    await page.evaluate((kv) => {
      for (const [k, v] of Object.entries(kv)) localStorage.setItem(k, v);
    }, p.存);
  }
  await page.goto(p.址);
  await page.waitForLoadState("networkidle", { timeout: 5_000 }).catch(() => {});
  await 关掉弹窗(page);
  await page.waitForTimeout(400);
}

async function 量整页(page: Page): Promise<量> {
  return page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    bodyScrollWidth: document.body?.scrollWidth ?? 0,
  }));
}

async function 滚到底(page: Page) {
  await page.evaluate(() => {
    for (const e of document.querySelectorAll<HTMLElement>("*")) {
      const oy = getComputedStyle(e).overflowY;
      if ((oy === "auto" || oy === "scroll") && e.scrollHeight > e.clientHeight + 1) e.scrollTop = e.scrollHeight;
    }
    window.scrollTo(0, document.documentElement.scrollHeight);
  });
  await page.waitForTimeout(200);
}

test.describe.configure({ mode: "serial" });

test("390 和 1280：常用页面整页 scrollWidth 不超过 clientWidth", async ({ page }) => {
  test.setTimeout(10 * 60_000);
  const 结果: 一行[] = [];
  const 没开: string[] = [];
  await page.setViewportSize({ width: 1280, height: 800 });
  await 企业版进门(page);
  await 关掉弹窗(page, 1500);

  for (const { 宽, 高 } of 宽度们) {
    await page.setViewportSize({ width: 宽, height: 高 });
    for (const p of 页面清单()) {
      try {
        await 打开(page, p);
      } catch (e) {
        结果.push({ 页面: p.名, 宽度: 宽, 超出: -1, 位置: "打开", 注: e instanceof Error ? e.message : String(e) });
        continue;
      }
      if (p.页签) {
        const tab = page.locator(`#set-tab-${p.页签}`);
        const 开了 = (await tab.count()) > 0 && (await tab.getAttribute("aria-selected")) === "true";
        if (!开了) {
          没开.push(`${p.名}@${宽}`);
          continue;
        }
      }
      const 顶 = await 量整页(page);
      await 滚到底(page);
      const 底 = await 量整页(page);
      const 用 = 顶.scrollWidth - 顶.clientWidth >= 底.scrollWidth - 底.clientWidth ? { ...顶, 位置: "顶" } : { ...底, 位置: "底" };
      const 超出 = 用.scrollWidth - 用.clientWidth;
      const 体超出 = Math.max(顶.bodyScrollWidth, 底.bodyScrollWidth) - 用.clientWidth;
      const 注 = 体超出 > 超出 ? `body 还多 ${体超出 - 超出}px` : "";
      if (超出 > 0 || 注) 结果.push({ 页面: p.名, 宽度: 宽, 超出, 位置: 用.位置, 注 });
    }
  }

  const 报告 = { 结果, 没开 };
  mkdirSync(企业版目录, { recursive: true });
  writeFileSync(path.join(企业版目录, "整页横滚.json"), JSON.stringify(报告, null, 2));
  console.log(`LAYOUT_REPORT ${JSON.stringify(报告)}`);

  const 不过 = 结果.filter((r) => r.超出 !== 0);
  expect(不过, 不过.map((r) => `${r.页面} × ${r.宽度} × 超出 ${r.超出}px（${r.位置}）${r.注}`).join("\n")).toEqual([]);
});
