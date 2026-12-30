import { test, expect, type Page } from "@playwright/test";
import { PrismaClient } from "../src/generated/prisma";
import { ENT_DB, 账号, 读种子, type 种子 } from "./global-setup";

/**
 * 列表记住位置 + 详情页「返回列表」（员工反馈 1A，components/ListReturn.tsx、lib/list-return.ts）。
 * 员工从客户列表 / 公海 / 项目看板点进详情再回来，筛选、排序、页码、滚动位置都没了：
 *   - 详情页页头上面一行「← 返回客户列表（第 N 页）」，回的是进来前的原地址，滚回原来的位置
 *   - 浏览器后退一样滚回去；从详情页点左栏「客户」「公海」也回记住的那一屏；在列表上点左栏照旧回第 1 页
 *   - Windows 常见的 1024 / 1280 / 1366 宽，超长公司名：那一行不撑横滚、点得到它自己
 * 人用老板（看得到全部）；客户、公海客户、项目在这份里现造（和别的几份共库、串行，名字带后缀互不干扰）。
 */
test.describe.configure({ mode: "serial", retries: 0 });

let 种: 种子;
let db: PrismaClient;
// T-0645：造数用固定名（不随时钟 / 随机变）；开跑前先按前缀清一遍，上次中途挂掉留下的不会撞
const 后缀 = "t0645";
const 客户前缀 = `回列表客户${后缀}`;
const 项目列表前缀 = `回列表项目表${后缀}`;
const 公海前缀 = `回列表公海${后缀}`;
const 长名 = `${客户前缀}华东超长名字展览展示器材制造与进出口贸易集团股份有限公司上海分公司第二事业部国际业务中心`;
let 长名客户 = "";

async function 清前缀() {
  await db.customer.deleteMany({ where: { OR: [{ name: { startsWith: 客户前缀 } }, { name: { startsWith: 公海前缀 } }, { name: { startsWith: 项目列表前缀 } }] } });
}

test.beforeAll(async () => {
  种 = 读种子();
  db = new PrismaClient<import("../src/generated/prisma").Prisma.PrismaClientOptions>({ datasources: { db: { url: `file:${ENT_DB}` } } });
  const 销售甲 = await db.user.findFirstOrThrow({ where: { email: 账号.销售1 } });
  // 企业版客户没有电话（E-260）：号记在主要联系人上，客户电话那格空串（同 global-setup.ts）
  const 主联系人 = (phone: string) => ({ create: { name: "", phone, isPrimary: true } });
  const 号 = (i: number, 段: number) => `13${段}${String(645000 + i).padStart(8, "0")}`;
  await 清前缀();
  for (let i = 1; i <= 45; i++) {
    const c = await db.customer.create({ data: { name: `${客户前缀}-${String(i).padStart(2, "0")}`, phone: "", contacts: 主联系人(号(i, 5)), salesOwnerId: 销售甲.id } });
    // 前三位带项目：看板上有卡
    if (i <= 3) await db.project.create({ data: { name: `回列表项目${后缀}-${i}`, customerId: c.id, ownerId: 销售甲.id, creatorId: 销售甲.id, bizLine: "内贸" } });
  }
  // T-0645：项目列表（列表视图）翻到第 2 页要有 21+ 个项目：挂在专用客户下（名字不带客户前缀，不进「项目看板」那条用例按客户前缀筛出的看板，不改那条的卡）
  const 甲 = await db.customer.create({ data: { name: `${项目列表前缀}客户`, phone: "", contacts: 主联系人(号(98, 5)), salesOwnerId: 销售甲.id } });
  for (let i = 1; i <= 45; i++) await db.project.create({ data: { name: `${项目列表前缀}-${String(i).padStart(2, "0")}`, customerId: 甲.id, ownerId: 销售甲.id, creatorId: 销售甲.id, bizLine: "内贸" } });
  长名客户 = (await db.customer.create({ data: { name: 长名, phone: "", contacts: 主联系人(号(99, 5)), salesOwnerId: 销售甲.id } })).id;
  for (let i = 1; i <= 25; i++) {
    const c = await db.customer.create({ data: { name: `${公海前缀}-${String(i).padStart(2, "0")}`, phone: "", contacts: 主联系人(号(100 + i, 7)), salesOwnerId: 销售甲.id } });
    await db.customerPool.create({ data: { customerId: c.id, userId: 销售甲.id } });
  }
});
// T-1228：这份排在最前，登录、首页、客户列表、客户详情都是开发服务器第一次编译，机器一慢，编译就要 60 多秒，
// 会把第一条用例的 90 秒用完。先把这几页各开一遍，不计进用例时限；用例里的断言和时限都不变
test.beforeAll(async ({ browser }) => {
  test.setTimeout(300_000);
  const page = await browser.newPage();
  await 登录(page, "老板");
  await page.goto("/customers");
  await page.goto(`/customers/${长名客户}`);
  await page.close();
});
// 跑完把自己造的删干净：这份排在 main-flow 前面、共一个库，公海默认按入池时间倒序、每页 20，
// 留着 25 位新入池的会把种子里的「公海客户甲」挤到第 2 页（CI 上 main-flow「可见范围」就这么红的）；
// 45 位客户同理会把「销售甲的客户」挤出老板 / 经理的客户列表第 1 页。项目、入池记录随客户级联删掉
test.afterAll(async () => {
  if (db) {
    await 清前缀();
    await db.$disconnect();
  }
});

async function 登录(page: Page, 谁: keyof typeof 账号) {
  await page.goto("/login");
  await page.getByPlaceholder("用户名").fill(账号[谁]);
  await page.getByPlaceholder("登录密码").fill(种.密码);
  await page.getByRole("button", { name: /登\s*录/ }).click();
  await page.waitForURL(/\/dashboard/);
}

// 只在 main 里找：整页打开（page.goto）时 React 流式渲染先把整页放在 body 末尾的 <div hidden id="S:1"> 里、再换进 main，
// 那一下页面上有两个「返回列表」，不限 main 的话严格模式直接报「解析到 2 个」（本地复跑见过）
const 回列表 = (page: Page) => page.getByRole("main").getByTestId("back-to-list");
const 当前地址 = (page: Page) => page.evaluate(() => location.pathname + location.search);
const 滚到 = (page: Page) => page.evaluate(() => Math.round(window.scrollY));

/** 记滚动是节流写进 sessionStorage 的：等存下的位置就是眼前这个 */
async function 等记下滚动位置(page: Page) {
  await expect.poll(() => page.evaluate(() => {
    const y = Math.round(window.scrollY);
    return Object.keys(sessionStorage).filter((k) => k.startsWith("crm:list-return-y:v1")).some((k) =>
      Object.values(JSON.parse(sessionStorage.getItem(k) ?? "{}") as Record<string, { y: number }>).some((v) => Math.abs(v.y - y) <= 1));
  }), { message: "滚动位置要先记下来" }).toBe(true);
}

/** 滚到 y，挑一条整行都在屏幕里、靠下的详情链接（点它不会再把页面滚动），返回它的名字和这时的位置 */
async function 滚下去挑一行(page: Page, y: number, 前缀: string) {
  await page.evaluate((y) => window.scrollTo(0, y), y);
  await 等记下滚动位置(page);
  const 名 = await page.evaluate((前缀) => {
    const 行 = [...document.querySelectorAll<HTMLAnchorElement>('main a[href^="/customers/"]')].filter((a) => (a.textContent ?? "").startsWith(前缀));
    const 看得见 = 行.filter((a) => {
      const r = a.getBoundingClientRect();
      return r.top > 160 && r.bottom < window.innerHeight - 80 && r.width > 0;
    });
    return (看得见[Math.floor(看得见.length / 2)] ?? 看得见[0])?.textContent ?? null;
  }, 前缀);
  expect(名, "滚下去之后屏幕里要有一行").toBeTruthy();
  return { 名: 名!, y: await 滚到(page) };
}

async function 筛选框里有(page: Page, 词: string) {
  await expect.poll(() => page.evaluate((词) => [...document.querySelectorAll("main input")].some((i) => (i as HTMLInputElement).value === 词), 词)).toBe(true);
}

test("客户列表：筛选 + 排序 + 第 2 页，滚下去点进详情 →「返回客户列表（第 2 页）」回原地址、滚回原位；后退、左栏同样回来", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await 登录(page, "老板");
  const 列表 = `/customers?${new URLSearchParams({ pageSize: "20", keyword: 客户前缀, sort: "created-asc", page: "2" })}`;
  await page.goto(列表);
  await expect(page.getByRole("main").getByRole("link", { name: `${客户前缀}-21`, exact: true })).toBeVisible();
  const 原地址 = await 当前地址(page);
  expect(原地址).toContain("page=2");

  // 1. 页头「返回列表」
  const 挑 = await 滚下去挑一行(page, 420, 客户前缀);
  expect(挑.y).toBeGreaterThan(200);
  await page.getByRole("main").getByRole("link", { name: 挑.名, exact: true }).click();
  await page.waitForURL(/\/customers\/[^/?]+/);
  const 回 = 回列表(page);
  await expect(回).toHaveText("返回客户列表（第 2 页）");
  expect(await 回.getAttribute("href")).toBe(原地址);
  await 回.click();
  await page.waitForURL((u) => u.pathname + u.search === 原地址);
  await 筛选框里有(page, 客户前缀);
  await expect(page.locator("main .ant-pagination-item-active")).toHaveText("2");
  await expect.poll(() => 滚到(page), { timeout: 5000 }).toBeGreaterThan(挑.y - 30);
  expect(Math.abs((await 滚到(page)) - 挑.y)).toBeLessThanOrEqual(30);

  // 2. 浏览器后退
  const 再挑 = await 滚下去挑一行(page, 300, 客户前缀);
  await page.getByRole("main").getByRole("link", { name: 再挑.名, exact: true }).click();
  await page.waitForURL(/\/customers\/[^/?]+/);
  await page.goBack();
  await page.waitForURL((u) => u.pathname + u.search === 原地址);
  await expect(page.locator("main .ant-pagination-item-active")).toHaveText("2");
  await expect.poll(() => 滚到(page), { timeout: 5000 }).toBeGreaterThan(再挑.y - 30);

  // 3. 从详情页点左栏「客户」：回记住的那一屏
  await page.getByRole("main").getByRole("link", { name: 再挑.名, exact: true }).click();
  await page.waitForURL(/\/customers\/[^/?]+/);
  const 左栏客户 = page.locator("a.rail-item", { hasText: "客户" }).first();
  await expect(左栏客户).toHaveAttribute("href", 原地址);
  await 左栏客户.click();
  await page.waitForURL((u) => u.pathname + u.search === 原地址);
  await 筛选框里有(page, 客户前缀);

  // 4. 已经在列表上点左栏「客户」：照旧回第 1 页、清筛选
  await expect(左栏客户).toHaveAttribute("href", "/customers");
});

test("公海：筛选 + 第 2 页点进客户 →「返回公海（第 2 页）」回原地址；没记过的详情页回客户列表第 1 页", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await 登录(page, "老板");
  // 没记过（新标签页直接打开详情）：回客户列表第 1 页
  await page.goto(`/customers/${长名客户}`);
  await expect(回列表(page)).toHaveText("返回客户列表");
  expect(await 回列表(page).getAttribute("href")).toBe("/customers");

  const 列表 = `/pool?${new URLSearchParams({ pageSize: "10", keyword: 公海前缀, page: "2" })}`;
  await page.goto(列表);
  const 行 = page.getByRole("main").getByRole("link", { name: `${公海前缀}-`, exact: false }).first();
  await expect(行).toBeVisible();
  const 原地址 = await 当前地址(page);
  const 名 = (await 行.textContent())!;
  await 行.click();
  await page.waitForURL(/\/customers\/[^/?]+/);
  const 回 = 回列表(page);
  await expect(回).toHaveText("返回公海（第 2 页）");
  // 左栏「公海」也回这一屏
  await expect(page.locator("a.rail-item", { hasText: "公海" }).first()).toHaveAttribute("href", 原地址);
  await 回.click();
  await page.waitForURL((u) => u.pathname + u.search === 原地址);
  await 筛选框里有(page, 公海前缀);
  await expect(page.locator("main .ant-pagination-item-active")).toHaveText("2");
  await expect(page.getByRole("main").getByRole("link", { name: 名, exact: true })).toBeVisible();
});

test("项目看板：筛着点开一张卡 →「返回客户列表」回看板、筛选还在", async ({ page, context }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await 登录(page, "老板");
  await context.addCookies([{ name: "customers-view", value: "board", url: page.url() }]);
  const 列表 = `/customers?${new URLSearchParams({ keyword: 客户前缀 })}`;
  await page.goto(列表);
  const 卡 = page.getByRole("link", { name: new RegExp(`回列表项目${后缀}-1`) }).first();
  await expect(卡).toBeVisible();
  const 原地址 = await 当前地址(page);
  await 卡.click();
  await page.waitForURL(/\/customers\/[^/?]+/);
  const 回 = 回列表(page);
  await expect(回).toHaveText("返回客户列表");
  await 回.click();
  await page.waitForURL((u) => u.pathname + u.search === 原地址);
  await 筛选框里有(page, 客户前缀);
  await expect(page.getByRole("link", { name: new RegExp(`回列表项目${后缀}-1`) }).first()).toBeVisible();
});

for (const 宽 of [1024, 1280, 1366]) {
  test(`排版 ${宽}：超长公司名的详情页，「返回列表」不撑横滚、点得到它自己；列表页也不横滚`, async ({ page }) => {
    await page.setViewportSize({ width: 宽, height: 768 });
    await 登录(page, "老板");
    await page.goto(`/customers?${new URLSearchParams({ keyword: 长名, page: "1" })}`);
    await expect(page.getByRole("main").getByRole("link", { name: 长名 }).first()).toBeVisible();
    const 列表横滚 = await page.evaluate(() => document.scrollingElement!.scrollWidth - document.scrollingElement!.clientWidth);
    expect(列表横滚, "列表页不横滚").toBeLessThanOrEqual(0);
    await page.getByRole("main").getByRole("link", { name: 长名 }).first().click();
    await page.waitForURL(/\/customers\/[^/?]+/);
    const 回 = 回列表(page);
    await expect(回).toBeVisible();
    const 量 = await page.evaluate(() => {
      const a = document.querySelector<HTMLElement>('main [data-testid="back-to-list"]')!;
      const r = a.getBoundingClientRect();
      const 中 = document.elementFromPoint(r.left + Math.min(r.width / 2, 40), r.top + r.height / 2);
      const 名 = document.querySelector<HTMLElement>(".rec-head-name")!;
      const 名框 = 名.getBoundingClientRect();
      const 中名 = document.elementFromPoint(名框.left + 10, 名框.top + 名框.height / 2);
      return {
        页横滚: document.scrollingElement!.scrollWidth - document.scrollingElement!.clientWidth,
        链接在屏内: r.left >= 0 && r.right <= window.innerWidth && r.height > 0,
        点得到: !!中 && a.contains(中),
        链接溢出: a.scrollWidth - a.clientWidth,
        名点得到: !!中名 && 名.contains(中名),
        名右边: Math.round(名框.right),
        main右边: Math.round(document.querySelector("main")!.getBoundingClientRect().right),
        行高: Math.round(r.height),
      };
    });
    console.log(`[排版 ${宽}]`, JSON.stringify(量));
    expect(量.页横滚, "详情页不横滚").toBeLessThanOrEqual(0);
    expect(量.链接在屏内).toBe(true);
    expect(量.点得到, "「返回列表」点得到它自己").toBe(true);
    expect(量.链接溢出, "「返回列表」自己不溢出").toBeLessThanOrEqual(0);
    expect(量.名点得到, "超长名字那一格点得到它自己").toBe(true);
    expect(量.名右边).toBeLessThanOrEqual(量.main右边);
    await page.screenshot({ path: `test-results/list-return-${宽}.png` });
  });
}

test("项目列表（列表视图）：筛选 + 第 2 页，滚下去点进项目详情 → 回来地址、页码、滚动位置都在（T-0645）", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await 登录(page, "老板");
  // T-1214：项目列表并进客户页的「项目」视图（只有列表），/projects 由 proxy 转到这里
  const 原地址 = `/customers?${new URLSearchParams({ pageSize: "20", keyword: 项目列表前缀, page: "2", view: "projects" })}`;
  await page.goto(原地址);
  // 列表视图的行是 <tr>、点行走 onClick（行里没有 <a>）：只认表格行
  const 表格行 = page.locator("main tr.ant-table-row").filter({ hasText: 项目列表前缀 });
  await expect(表格行.first()).toBeVisible();
  await expect(page.locator("main .pipe-card")).toHaveCount(0);
  // 第一行刚露出来时页面还没撑高，滚一下会停在 0：滚到位了再往下走
  await expect.poll(async () => { await page.evaluate(() => window.scrollTo(0, 420)); return 滚到(page); }).toBeGreaterThan(200);
  await 等记下滚动位置(page);
  const y = await 滚到(page);
  expect(y, "项目列表第 2 页要能往下滚").toBeGreaterThan(200);
  const 键 = await page.evaluate(() => {
    const 看得见 = [...document.querySelectorAll<HTMLElement>("main tr.ant-table-row")].filter((tr) => { const r = tr.getBoundingClientRect(); return r.top > 160 && r.bottom < window.innerHeight - 80 && r.width > 0; });
    return 看得见[0]?.getAttribute("data-row-key") ?? null;
  });
  expect(键, "滚下去之后屏幕里要有一行项目").toBeTruthy();
  await page.locator(`main tr.ant-table-row[data-row-key="${键}"] .fulltext`).first().click();
  // 企业版老板点项目行直接落到客户详情的项目区（/customers/<客户>?project=<项目>，CI trace 里 navigated to 的就是这个），
  // 不是 /projects/<id>——上两次红都是在这里等一个永远不来的地址、90 秒超时；这里认「离开列表、进了详情」
  await page.waitForURL((u) => /^\/(projects|customers)\/[^/]+$/.test(u.pathname));
  await 回列表(page).click();
  await page.waitForURL((u) => u.pathname + u.search === 原地址);
  await expect.poll(() => 滚到(page), { timeout: 8000 }).toBeGreaterThan(y - 30);
});
