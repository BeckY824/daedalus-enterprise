/**
 * 手机外壳三件（UI-18，1216A）：390 宽（飞书里打开）下
 *  1. 列表页 AI 悬浮球不盖住任何按钮 / 链接 / 输入框 / 翻页（滚到顶、中、底三处量矩形，不相交）；
 *  2. 触屏点击区：外壳、首页、消息页里可点的 ≥ 44px，相邻两个热区不重叠（量盒子加伪元素扩区合起来的热区）；
 *  3. 消息页正文收起时最多两行、不出屏。
 * 量的是真页面矩形，不看样式表文字。
 * 进 CI 的部分（1216A-75 第 6 条，选「把关键断言搬到会进 CI 的 .ui.test」，不把整份接进排版分片——它要登录后开真页面、一份就几分钟）：
 *   首页输入框那排小钮的 44 热区（elementFromPoint）+ 内距 → tests/ent-phone-hit-44.ui.test.ts；铃铛「展开全文」按真截断才给 → tests/ent-notice-bell.ui.test.ts。
 *   这份留给手工看图 / 本机跑（顶栏球、整页热区重叠、看图）：不进 CI 分片（不进分片.ts 的名单里，见 playwright.layout.config.ts）：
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

/** 顶栏里的 AI 球：不悬浮；22px 左右、热区 44、在搜索左边、不压邻居、整页不横滚、顶栏不换行；屏上没有任何悬浮的球 */
async function 看顶栏球(page: Page) {
  return page.evaluate(() => {
    const 球 = document.querySelector<HTMLElement>(".m-top .ai-fab");
    const 悬浮 = [...document.querySelectorAll<HTMLElement>(".ai-fab")].filter((e) => getComputedStyle(e).position === "fixed").length;
    const 横滚 = document.documentElement.scrollWidth > innerWidth + 1;
    if (!球) return { 有球: false, 悬浮, 横滚, 问: [] as string[], 球: "" };
    const 问: string[] = [];
    const 盒 = (e: HTMLElement) => {
      let r = e.getBoundingClientRect();
      const a = getComputedStyle(e, "::after");
      if (a.content !== "none" && a.position === "absolute" && parseFloat(a.width) > 0) {
        const l = r.left + parseFloat(a.left), t = r.top + parseFloat(a.top), w = parseFloat(a.width), h = parseFloat(a.height);
        r = new DOMRect(Math.min(r.left, l), Math.min(r.top, t), Math.max(r.right, l + w) - Math.min(r.left, l), Math.max(r.bottom, t + h) - Math.min(r.top, t));
      }
      return r;
    };
    const rb = 球.getBoundingClientRect(), hb = 盒(球);
    if (rb.width < 20 || rb.width > 24) 问.push(`球宽 ${rb.width}（要 22 上下）`);
    if (hb.width < 43.5 || hb.height < 43.5) 问.push(`球热区 ${Math.round(hb.width)}×${Math.round(hb.height)}（要 ≥44）`);
    const 顶栏 = 球.closest(".m-top")!.getBoundingClientRect();
    if (rb.left < 0 || rb.right > innerWidth || rb.top < 顶栏.top || rb.bottom > 顶栏.bottom) 问.push("球不在顶栏 / 屏内");
    const 搜 = document.querySelector<HTMLElement>(".m-top button[aria-label='搜索']");
    if (!搜 || 搜.getBoundingClientRect().left < rb.right) 问.push("球不在搜索左边");
    for (const e of document.querySelectorAll<HTMLElement>(".m-top button, .m-top a[href]")) {
      if (e === 球 || getComputedStyle(e).display === "none") continue;
      const o = 盒(e);
      const w = Math.min(hb.right, o.right) - Math.max(hb.left, o.left);
      if (w > 1 && Math.min(hb.bottom, o.bottom) - Math.max(hb.top, o.top) > 1) 问.push(`球热区压到 ${e.getAttribute("aria-label") || e.className}`);
    }
    const 子 = [...球.closest(".m-top")!.children].filter((c) => getComputedStyle(c).display !== "none").map((c) => c.getBoundingClientRect().top);
    if (Math.max(...子) - Math.min(...子) > 20) 问.push("顶栏换行了");
    return { 有球: true, 悬浮, 横滚, 问, 球: `${Math.round(rb.left)},${Math.round(rb.top)} ${Math.round(rb.width)}×${Math.round(rb.height)}` };
  });
}

for (const 宽 of [390, 360]) {
  test(`${宽} 列表页：AI 球在顶栏、不悬浮、不压邻居、不横滚（顶 / 中 / 底）`, async ({ page }) => {
    test.setTimeout(8 * 60_000);
    await page.setViewportSize({ width: 宽, height: 800 });
    await page.goto("/login");
    await 企业版进门(page);
    const 问题: string[] = [];
    for (const p of 列表页们) {
      await 去(page, p.址, "默认", p.存, p.饼);
      for (const [比例, 段] of [[0, "顶"], [0.5, "中"], [1, "底"]] as const) {
        let r!: Awaited<ReturnType<typeof 看顶栏球>>;
        for (let i = 0; i < 4; i++) {
          try { await 滚到(page, 比例); r = await 看顶栏球(page); break; } catch (e) {
            if (i === 3 || !/context was destroyed|navigation/i.test(String(e))) throw e;
            await page.waitForLoadState("load").catch(() => {}); await page.waitForTimeout(800);
          }
        }
        if (截图目录 && 段 === "顶" && 宽 === 390) { mkdirSync(截图目录, { recursive: true }); await page.screenshot({ path: path.join(截图目录, `${p.名}-顶.png`) }); }
        if (!r.有球) 问题.push(`${p.名}·${段}：顶栏里没有球`);
        if (r.悬浮) 问题.push(`${p.名}·${段}：还有 ${r.悬浮} 颗悬浮的球`);
        if (r.横滚) 问题.push(`${p.名}·${段}：整页横滚`);
        for (const x of r.问) 问题.push(`${p.名}·${段}：${x}（球 ${r.球}）`);
      }
    }
    expect(问题, 问题.join("\n")).toEqual([]);
  });
}

/** 外壳、首页、消息页里可点的：盒子 ≥ 44（伪元素扩的热区量不到，所以热区靠盒子本身或 min-size），相邻两个盒子不重叠 */
async function 量热区(page: Page, 范围: string) {
  return page.evaluate((根选) => {
    const 根 = document.querySelector(根选) ?? document.body;
    const 小: string[] = [], 叠: string[] = [];
    const 全: { r: DOMRect; 名: string }[] = [];
    for (const e of 根.querySelectorAll<HTMLElement>("a[href], button, [role=button], [role=menuitem], input:not([type=hidden]), textarea, select")) {
      const s = getComputedStyle(e);
      if (s.visibility === "hidden" || s.display === "none" || e.closest("[inert], .ai-fab, .ant-tooltip") || e.classList.contains("m-top-logo")) continue;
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
      // 「展开全文」：为了整条不比改前高、也不压邻居热区，盒子 36 高（够不到 44 的唯一一颗，写在交回里）；其余 ≥ 44
      const 下限 = e.classList.contains("notice-more") ? 35.5 : 43.5;
      if (r.width < 下限 || r.height < 下限) 小.push(名);
    }
    for (let i = 0; i < 全.length; i++) for (let j = i + 1; j < 全.length; j++) {
      const a = 全[i].r, b = 全[j].r;
      const w = Math.min(a.right, b.right) - Math.max(a.left, b.left), h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      // 卡片上叠着的口径小钮（.sc-info）在 KPI 卡头（.home-kpi-head 整张可点）的上层：叠放不算抢热区
      const 叠放 = (x: string, y: string) => (x.includes('sc-info') && y.includes('home-kpi-head')) || (y.includes('sc-info') && x.includes('home-kpi-head'));
      if (w > 1 && h > 1 && !叠放(全[i].名, 全[j].名) && !(a.left <= b.left && a.right >= b.right && a.top <= b.top && a.bottom >= b.bottom) && !(b.left <= a.left && b.right >= a.right && b.top <= a.top && b.bottom >= a.bottom)) 叠.push(`${全[i].名} × ${全[j].名}`);
    }
    return { 小, 叠 };
  }, 范围);
}

test("390 外壳 + 首页 + 消息页：可点的 ≥ 44（量出来的）", async ({ page }) => {
  test.setTimeout(4 * 60_000);
  await page.goto("/login");
  await 企业版进门(page);
  await 去(page, "/dashboard", "默认");
  const 报: string[] = [];
  if (截图目录) { mkdirSync(截图目录, { recursive: true }); await page.screenshot({ path: path.join(截图目录, "首页-390.png") }); }
  const 页 = await 量热区(page, "body");
  if (页.小.length) 报.push(`首页 / 外壳 小于 44：\n  ${页.小.join("\n  ")}`);
  if (页.叠.length) 报.push(`首页 / 外壳 热区重叠：\n  ${页.叠.join("\n  ")}`);
  // 首页输入框：「+」和发送离卡片下沿 ≥ 12、左右 ≥ 12（四边内距一致，不贴边、不压卡片下沿）
  const 内距 = await page.evaluate(() => {
    const 卡 = document.querySelector<HTMLElement>(".cli-frame .cli-input, .cli-input");
    if (!卡) return null;
    const c = 卡.getBoundingClientRect();
    const 钮 = [...卡.querySelectorAll<HTMLElement>(".cli-plus, .cli-send, .cli-tool")].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0);
    return { 下: Math.min(...钮.map((r) => c.bottom - r.bottom)), 右: Math.min(...钮.map((r) => c.right - r.right)), 左: Math.min(...钮.map((r) => r.left - c.left)), 高: c.height, 钮数: 钮.length };
  });
  if (!内距 || !内距.钮数) 报.push("找不到首页输入框的按钮");
  else {
    if (内距.下 < 11.5) 报.push(`首页输入框按钮离卡片下沿 ${内距.下}px（要 ≥12）`);
    if (内距.右 < 11.5 || 内距.左 < 11.5) 报.push(`首页输入框按钮离左右边 ${内距.左} / ${内距.右}px（要 ≥12）`);
    if (内距.高 > 100) 报.push(`首页输入框高 ${内距.高}（改前约 80，不该高出太多）`);
  }
  const 铃 = page.locator(".m-top button[aria-label^='消息']");
  if (await 铃.count()) {
    // 手机上铃铛不开抽屉，直接去「消息」页
    await 铃.click();
    await page.waitForURL((u) => u.pathname === "/messages");
    await expect(page.locator(".msg-page")).toBeVisible();
    await page.waitForTimeout(600);
    if (截图目录) await page.screenshot({ path: path.join(截图目录, "消息-390.png") });
    // 消息页正文收起时最多两行（.msg-body）、不出屏；一条正文都没量到算没过，免得空过
    const 正文们 = await page.evaluate(() => {
      const 全 = [...document.querySelectorAll<HTMLElement>(".msg-row .msg-body:not(.full)")];
      return { 量了: 全.length, 超: 全.filter((e) => e.clientHeight > parseFloat(getComputedStyle(e).lineHeight) * 2.5 || e.scrollWidth > e.clientWidth + 1 || e.getBoundingClientRect().right > innerWidth + 1).length };
    });
    if (!正文们.量了) 报.push("消息页一条正文都没量到");
    if (正文们.超) 报.push(`消息页 有 ${正文们.超} 条正文超过两行 / 出屏`);
    const 层 = await 量热区(page, ".msg-page");
    if (层.小.length) 报.push(`消息页 小于 44：\n  ${层.小.join("\n  ")}`);
    if (层.叠.length) 报.push(`消息页 热区重叠：\n  ${层.叠.join("\n  ")}`);
  } else 报.push("找不到铃铛");
  expect(报, 报.join("\n")).toEqual([]);
});

/** 看图用（只在设了 PHONE_SHOT_DIR 时跑）：360 / 390 × 浅色 / 暗色，首页、铃铛、列表页顶栏 AI 入口三种样子（空闲 / 在跑 / 有小点）各一张。
 *  暗色走 app 自己的外观设置（localStorage daedalus.appearance，同用户在设置里选暗色；emulateMedia 不起作用、中途改 data-mode 又会让 antd 抽屉没跟着变暗，之前两张图 md5 一样就是前者），
 *  每张都核暗色和浅色 md5 不同。 */
const 明暗存 = (色: "light" | "dark") => ({ "daedalus.appearance": JSON.stringify({ mode: 色 }) });
for (const 宽 of [360, 390]) for (const 色 of ["light", "dark"] as const) {
  test(`看图 ${宽} ${色}`, async ({ page }) => {
    test.skip(!截图目录, "只在要截图时跑");
    mkdirSync(截图目录, { recursive: true });
    await page.setViewportSize({ width: 宽, height: 800 });
    await page.goto("/login");
    await 企业版进门(page);
    await 去(page, "/dashboard", "默认", 明暗存(色));
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(截图目录, `首页-${宽}-${色}.png`) });
    const 铃 = page.locator(".m-top button[aria-label^='消息']");
    await 铃.click();
    await page.waitForURL((u) => u.pathname === "/messages");
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(截图目录, `消息-${宽}-${色}.png`) });
    // 客户页（列表）顶栏 AI 入口三种样子：空闲、在跑（挂 is-working + 外圈）、有小点
    await 去(page, "/customers", "默认", 明暗存(色), { "customers-view": "list" });
    for (const 样 of ["空闲", "在跑", "有小点"]) {
      await page.evaluate((x) => {
        const b = document.querySelector<HTMLElement>(".m-top .ai-fab")!;
        b.classList.toggle("is-working", x === "在跑");
        b.querySelectorAll(".ai-fab-ring, .ai-fab-dot").forEach((e) => e.remove());
        if (x === "在跑") { const r = document.createElement("span"); r.className = "ai-fab-ring"; b.appendChild(r); }
        if (x === "有小点") { const d = document.createElement("span"); d.className = "ai-fab-dot"; b.appendChild(d); }
      }, 样);
      await page.waitForTimeout(200);
      await page.locator(".m-top").screenshot({ path: path.join(截图目录, `客户页AI入口-${宽}-${色}-${样}.png`) });
    }
  });
}

/** 桌面 1280 / 1440 各一张（PHONE_SHOT_TAG = 改前 / 改后），两次跑完逐像素对比应 0 差异 */
test.describe("桌面看图", () => {
  test.use({ isMobile: false, hasTouch: false, deviceScaleFactor: 1, userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36" });
for (const 宽 of [1280, 1440]) {
  test(`桌面 ${宽}`, async ({ page }) => {
    test.skip(!截图目录, "只在要截图时跑");
    await page.setViewportSize({ width: 宽, height: 900 });
    await page.goto("/login");
    await 企业版进门(page);
    await 去(page, "/dashboard", "默认");
    await page.waitForTimeout(800);
    await page.screenshot({ path: path.join(截图目录, `桌面-${宽}-${process.env.PHONE_SHOT_TAG || "图"}.png`) });
  });
}
});
