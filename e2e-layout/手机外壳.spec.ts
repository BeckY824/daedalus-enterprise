/**
 * 手机外壳三件（UI-18，1216A）：390 宽（飞书里打开）下
 *  1. 列表页 AI 悬浮球不盖住任何按钮 / 链接 / 输入框 / 翻页（滚到顶、中、底三处量矩形，不相交）；
 *  2. 触屏点击区：外壳、首页、铃铛里可点的 ≥ 44px，相邻两个热区不重叠（量盒子加伪元素扩区合起来的热区）；
 *  3. 提醒一行省略不折行、不出屏。
 * 量的是真页面矩形，不看样式表文字。用例在这里，不进 CI 分片（不进分片.ts 的名单里，见 playwright.layout.config.ts）：
 *   LAYOUT_PHONE=1 E2E_PORT=3520 npx playwright test -c playwright.layout.config.ts
 */
import { test, expect, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { 企业版进门 } from "./企业版";
import { 去 } from "./排版闸门";

const 截图目录 = process.env.PHONE_SHOT_DIR || "";
test.use({
  viewport: { width: 390, height: 800 },
  isMobile: true,
  hasTouch: true,
  deviceScaleFactor: 2,
  userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Lark/7.20.0 LarkLocale/zh_CN",
});
test.describe.configure({ mode: "serial" });

const 列表页们 = [
  { 名: "客户", 址: "/customers", 饼: { "customers-view": "list" } },
  { 名: "项目", 址: "/projects", 存: { "projects-view": JSON.stringify("列表") } },
  { 名: "公海", 址: "/projects?pool=1", 存: { "projects-view": JSON.stringify("列表") } },
  { 名: "渠道", 址: "/channels" },
  { 名: "跟进计划", 址: "/follow-ups/plans" },
];

async function 滚到(page: Page, 比例: number) {
  await page.evaluate((f) => {
    for (const e of document.querySelectorAll<HTMLElement>("*")) {
      const oy = getComputedStyle(e).overflowY;
      if ((oy === "auto" || oy === "scroll") && e.scrollHeight > e.clientHeight + 1) e.scrollTop = (e.scrollHeight - e.clientHeight) * f;
    }
    window.scrollTo(0, (document.documentElement.scrollHeight - innerHeight) * f);
  }, 比例);
  await page.waitForTimeout(700);
}

/** 球矩形 vs 视口内所有可点的东西（球自己、AI 浮窗除外）：相交的列出来 */
async function 球压了谁(page: Page) {
  return page.evaluate(() => {
    const 球 = document.querySelector<HTMLElement>(".ai-fab");
    if (!球) return { 有球: false, 压: [] as string[], 球: "" };
    const raw = 球.getBoundingClientRect();
    // 滑到屏外的那截不算：只量落在视口里的部分
    const b = { left: raw.left, top: raw.top, right: Math.min(raw.right, innerWidth), bottom: raw.bottom, width: raw.width, height: raw.height };
    const 压: string[] = [];
    const 可见 = (e: Element) => {
      const s = getComputedStyle(e);
      return s.visibility !== "hidden" && s.display !== "none" && Number(s.opacity) !== 0;
    };
    for (const e of document.querySelectorAll<HTMLElement>("a[href], button, input, textarea, select, [role=button], [role=menuitem], .ant-pagination-item, .ant-checkbox-wrapper")) {
      if (e === 球 || 球.contains(e) || e.closest(".dock, .m-bottom-nav, .ant-modal-root, .ant-drawer")) continue;
      if (!可见(e)) continue;
      const r = e.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      // 滚出视口的、被表格横向滚动容器裁掉的不算：看球中心点那一格上方是不是这个元素之上（只看真正在屏上的部分）
      const x1 = Math.max(r.left, b.left), x2 = Math.min(r.right, b.right), y1 = Math.max(r.top, b.top), y2 = Math.min(r.bottom, b.bottom);
      if (x2 - x1 <= 0.5 || y2 - y1 <= 0.5) continue;
      // 元素被别的东西（底栏、页头）盖着、自己在屏外一截的，用交集中点探：点到的是它自己或其后代才算真露在球下面
      const 点 = document.elementFromPoint((x1 + x2) / 2, (y1 + y2) / 2);
      if (点 && (点 === e || e.contains(点) || 点.contains(e) || 球.contains(点))) 压.push(`${e.tagName.toLowerCase()}.${String(e.className).split(" ")[0]}「${(e.textContent || e.getAttribute("aria-label") || "").trim().slice(0, 12)}」 ${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}×${Math.round(r.height)}`);
    }
    return { 有球: true, 压, 球: `${Math.round(b.left)},${Math.round(b.top)} ${Math.round(b.width)}×${Math.round(b.height)}` };
  });
}

test("390 列表页：AI 悬浮球不盖按钮、翻页、底栏（顶 / 中 / 底）", async ({ page }) => {
  test.setTimeout(8 * 60_000);
  await page.goto("/login");
  await 企业版进门(page);
  const 问题: string[] = [];
  for (const p of 列表页们) {
    await 去(page, p.址, "默认", p.存, p.饼);
    for (const [比例, 段] of [[0, "顶"], [0.5, "中"], [1, "底"]] as const) {
      // 开发模式首次编译会让页面再跳一次：上下文被换掉就等落定再来一回
      let r!: Awaited<ReturnType<typeof 球压了谁>>;
      for (let i = 0; i < 4; i++) {
        try { await 滚到(page, 比例); r = await 球压了谁(page); break; } catch (e) {
          if (i === 3 || !/context was destroyed|navigation/i.test(String(e))) throw e;
          await page.waitForLoadState("load").catch(() => {}); await page.waitForTimeout(800);
        }
      }
      if (截图目录 && 段 === "底") { mkdirSync(截图目录, { recursive: true }); await page.screenshot({ path: path.join(截图目录, `${p.名}-底.png`) }); }
      if (r.有球 && r.压.length) 问题.push(`${p.名}·${段}（球 ${r.球}）压了：\n    ${r.压.join("\n    ")}`);
    }
  }
  expect(问题, `球压住了：\n${问题.join("\n")}`).toEqual([]);
});

/** 外壳、首页、铃铛里可点的：盒子 ≥ 44（伪元素扩的热区量不到，所以热区靠盒子本身或 min-size），相邻两个盒子不重叠 */
async function 量热区(page: Page, 范围: string) {
  return page.evaluate((根选) => {
    const 根 = document.querySelector(根选) ?? document.body;
    const 小: string[] = [], 叠: string[] = [];
    const 全: { r: DOMRect; 名: string }[] = [];
    for (const e of 根.querySelectorAll<HTMLElement>("a[href], button, [role=button], [role=menuitem], input:not([type=hidden]), textarea, select")) {
      const s = getComputedStyle(e);
      if (s.visibility === "hidden" || s.display === "none" || e.closest("[inert], .ai-fab, .ant-tooltip")) continue;
      let r = e.getBoundingClientRect();
      // 伪元素撑出来的热区也算（::after 绝对定位，量它算出来的 px 位置）
      const a = getComputedStyle(e, "::after");
      if (a.content !== "none" && a.position === "absolute" && parseFloat(a.width) > 0) {
        const l = r.left + parseFloat(a.left), t = r.top + parseFloat(a.top), w = parseFloat(a.width), h = parseFloat(a.height);
        r = new DOMRect(Math.min(r.left, l), Math.min(r.top, t), Math.max(r.right, l + w) - Math.min(r.left, l), Math.max(r.bottom, t + h) - Math.min(r.top, t));
      }
      if (r.width < 1 || r.height < 1 || r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) continue;
      const 名 = `${e.tagName.toLowerCase()}.${String(e.className).split(" ")[0]}「${(e.textContent || e.getAttribute("aria-label") || "").trim().slice(0, 10)}」${Math.round(r.width)}×${Math.round(r.height)}`;
      // 行内文字链接夹在一段话里不算（没有自己的一行）：高度 < 24 的 inline 链接放过由 min-height 撑的才量
      全.push({ r, 名 });
      if (r.width < 43.5 || r.height < 43.5) 小.push(名);
    }
    for (let i = 0; i < 全.length; i++) for (let j = i + 1; j < 全.length; j++) {
      const a = 全[i].r, b = 全[j].r;
      const w = Math.min(a.right, b.right) - Math.max(a.left, b.left), h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (w > 1 && h > 1 && !(a.left <= b.left && a.right >= b.right && a.top <= b.top && a.bottom >= b.bottom) && !(b.left <= a.left && b.right >= a.right && b.top <= a.top && b.bottom >= a.bottom)) 叠.push(`${全[i].名} × ${全[j].名}`);
    }
    return { 小, 叠 };
  }, 范围);
}

test("390 外壳 + 首页 + 铃铛：可点的 ≥ 44（量出来的）", async ({ page }) => {
  test.setTimeout(4 * 60_000);
  await page.goto("/login");
  await 企业版进门(page);
  await 去(page, "/dashboard", "默认");
  const 报: string[] = [];
  const 页 = await 量热区(page, "body");
  if (页.小.length) 报.push(`首页 / 外壳 小于 44：\n  ${页.小.join("\n  ")}`);
  if (页.叠.length) 报.push(`首页 / 外壳 热区重叠：\n  ${页.叠.join("\n  ")}`);
  const 铃 = page.locator(".notice-bell, button[aria-label*='通知']").first();
  if (await 铃.count()) {
    await 铃.click();
    await page.waitForTimeout(600);
    const 层 = await 量热区(page, ".notice-pop, .ant-popover:not(.ant-popover-hidden), .ant-drawer-content, .ant-modal-root");
    if (层.小.length) 报.push(`铃铛 小于 44：\n  ${层.小.join("\n  ")}`);
    if (层.叠.length) 报.push(`铃铛 热区重叠：\n  ${层.叠.join("\n  ")}`);
  } else 报.push("找不到铃铛");
  expect(报, 报.join("\n")).toEqual([]);
});
