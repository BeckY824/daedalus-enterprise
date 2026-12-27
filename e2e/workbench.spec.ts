/**
 * 批 2「三张母版」和批 3「列表扩展」的验收。
 *
 * 首页只有配了 AI 才是对话面（没配就直接是数据看板），而默认 e2e 是不配的——
 * 配了每条用例都会真的去打模型，慢、花钱、结果还随模型抖动。
 * 所以这一组自己在「设置 → AI 接入」里填一把假 Key 把对话面打开，跑完删掉。
 * 打开的只是**界面**：真去调用会连不上那个假地址，而这组一次模型都不调。
 *
 * 为什么要走界面而不是直接往库里写一行：设置读取有进程内缓存，只有走
 * `setSetting` 的那条路才会让它失效（见 lib/settings.ts 的注释）。
 * 绕过去写进去的那一行，长期跑着的 dev server 根本读不到——
 * 这条用例第一次写完单独跑是绿的、进了整套就挂，就是这么回事。
 */
import { test, expect, type Page } from "@playwright/test";
import { 连库, 清空业务数据, 造模拟数据 } from "./mock-data";
// AI 接入那几步只留一份：ai-dock 和 import 两组也要装同一个假模型
import { 配好AI } from "./fake-llm";
import { 企业版 } from "./owner-pick";
import { 等流式出页落定 } from "./stream-settle";

const 账号 = { 用户名: "zhangsan", 密码: "admin123" };
/** 只有管理员能改 AI 接入 */
const 管理员 = { 用户名: "admin", 密码: "admin123" };

async function 登录(page: Page, who = 账号) {
  await page.goto("/login");
  // 登录页 11-15 起：账号 / 密码错写在那一格底下（.auth-field-err，role=alert），网络这类才是表单底下那条 Alert
  const 提示 = page.locator(".ant-alert, .auth-field-err");
  for (let i = 0; i < 3; i++) {
    await page.getByPlaceholder("用户名").fill(who.用户名);
    await page.getByPlaceholder("登录密码").fill(who.密码);
    await page.getByRole("button", { name: /登\s*录/ }).click();
    for (let t = 0; t < 40; t++) {
      if (/\/dashboard/.test(page.url())) return;
      if (await 提示.isVisible().catch(() => false)) throw new Error("登录失败");
      await page.waitForTimeout(200);
    }
  }
  throw new Error("登录没反应");
}

test.describe.configure({ mode: "serial", timeout: 90_000 });

test.beforeAll(async () => {
  const p = 连库();
  await 清空业务数据(p);
  await p.$disconnect();
});

test("先把 AI 接入填上——首页是对话面还是数据看板，就看这一项", async ({ page }) => {
  await 登录(page, 管理员);
  await 配好AI(page);
});

test.afterAll(async () => {
  // 库里收拾干净就行。dev server 那边的设置缓存不用管：每轮 e2e 都是新库新进程
  const p = 连库();
  await p.setting.deleteMany({ where: { key: "llm" } });
  await 清空业务数据(p);
  await p.$disconnect();
});

/**
 * MCP 那个口子（2026-09-18）。**这是唯一一条别人能从外面连进来的路**，
 * 所以先钉住它关着：没令牌一律 401，GET 不给挂流。
 * 令牌真能用那一条在单测里（tests/mcp.test.ts），那边不用起浏览器。
 */
test("MCP 端点：没令牌进不来", async ({ request, baseURL }) => {
  const 无票 = await request.post(`${baseURL}/api/mcp`, {
    data: { jsonrpc: "2.0", id: 1, method: "initialize", params: {} },
  });
  expect(无票.status()).toBe(401);
  expect(await 无票.text()).toContain("令牌");

  const 乱票 = await request.post(`${baseURL}/api/mcp`, {
    // 纯 ASCII：中文塞进 Authorization 头会在 fetch 那一层就报错，测不到服务端
    headers: { Authorization: "Bearer dcrm_guessed_wrong" },
    data: { jsonrpc: "2.0", id: 1, method: "tools/list" },
  });
  expect(乱票.status()).toBe(401);

  // 客户端会开一条 GET 收服务端主动发的消息；我们没有要说的话，明确回 405 让它别等
  expect((await request.get(`${baseURL}/api/mcp`)).status()).toBe(405);
});

/**
 * 问过的对话（2026-09-18）。
 *
 * 在这之前首页那串问答只活在内存里，刷新即清，也开不出第二个——
 * 「上周问的那条回款是怎么算的」没有任何地方翻得到。
 *
 * 这条不调模型：真去问一句要等模型，而且这套 e2e 的地址是假的。
 * 直接往库里放一条答完的对话，验的是**读回来这条路**——列表、点开、清屏。
 */
test("对话历史：中栏列着问过的，点一条能把它读回来", async ({ page }) => {
  const p = 连库();
  const me = await p.user.findFirstOrThrow({ where: { email: "admin" } });
  await p.aiConversation.deleteMany({ where: { ownerId: me.id } });
  const c = await p.aiConversation.create({ data: { title: "这个月谁签得最多", ownerId: me.id } });
  await p.aiMessage.create({ data: { conversationId: c.id, role: "user", text: "这个月谁签得最多" } });
  await p.aiMessage.create({
    data: { conversationId: c.id, role: "assistant", text: "这个月张三签得最多，合计 ¥32,600。", model: "e2e-model", ms: 4200 },
  });
  await p.$disconnect();

  await 登录(page, 管理员);
  await 配好AI(page); // 单跑这一条时前面那条不会执行，对话面得自己打开
  await page.goto("/dashboard");

  // 中栏在，标题是「对话」，里面有那一条
  // 只认看得见的那一栏：流式渲染刚落地时，Suspense 补丁段（<div hidden>）里还躺着一份同样的 aside.pane，
  // 严格模式会把两份都数进去，直接报 strict mode violation（不是超时）；等它换进来后只剩一份可见的
  const 中栏 = page.locator("aside.pane:visible");
  await expect(中栏.locator(".pane-t")).toContainText("对话");
  // 12-07 起每一行行尾都带时间（「标题 09:30」是按钮的可读名）；以标题开头 + 时间结尾认，不会同时命中旁边那颗「… 的操作」
  const 这一条 = 中栏.getByRole("button", { name: /^这个月谁签得最多 \d{2}[:-]\d{2}$/ });
  await 这一条.click();

  // 地址跟着走，问和答都读回来了
  await expect(page).toHaveURL(new RegExp(`\\?c=${c.id}`));
  await expect(page.locator(".cli-bubble")).toContainText("这个月谁签得最多");
  await expect(page.locator(".cli-a")).toContainText("32,600");

  // 「新建对话」把这一屏清空，回到问候屏；库里那条不受影响
  await 中栏.getByRole("button", { name: "新建对话" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.locator(".cli-turn")).toHaveCount(0);
  await expect(这一条).toBeVisible();
});

test("空库首页：一张「开始」卡，整页只有一个主按钮，没有指标卡", async ({ page }) => {
  await 登录(page);
  await page.goto("/dashboard");
  await page.waitForSelector(".start");

  // 三步说清它替你做什么
  await expect(page.locator(".start-steps li")).toHaveCount(3);
  // 「每页一个主动作」：空库时整个正文里只能有一个主按钮
  await expect(page.locator("main .ant-btn-primary")).toHaveCount(1);
  // 空库不画任何指标：四个 0 比没有更糟
  await expect(page.locator("main .stat-card")).toHaveCount(0);
  await expect(page.locator("main .signals")).toHaveCount(0);
  // J-223 后半：「开始」卡和下面的输入框一样宽（原来一宽一窄，像两块拼起来的）
  const 卡 = (await page.locator(".start").first().boundingBox())!;
  const 框 = (await page.locator("main .cli-input").first().boundingBox())!;
  expect(Math.abs(卡.width - 框.width), `开始卡 ${卡.width}，输入框 ${框.width}`).toBeLessThanOrEqual(2);
  expect(Math.abs(卡.x - 框.x)).toBeLessThanOrEqual(2);
});

test("有数据的首页：一行三个信号，不是三张卡（企业版：页底一行小字指标）", async ({ page }) => {
  const p = 连库();
  await 造模拟数据(p);
  await p.$disconnect();

  await 登录(page);
  await page.goto("/dashboard");
  if (企业版) {
    // 12-25 首页中间重排（29afb6495a，UI-1225-午）：指标是页底一行小字（HomeCards.tsx），待办挪进问候下那一句；
    // 没开的指标不摆（这套库没开客户回收，「3 天内回公海」不在）
    await page.waitForSelector(".home-cards");
    await expect(page.locator(".signals")).toHaveCount(0);
    await expect(page.locator(".home-cards .home-card-k")).toHaveText(["本月新增", "重点项目", "暂未跟进"]);
    // 每个数点开是一条去项目页同一口径那批的链接；口径在读屏名字和悬停提示里
    for (const 卡 of await page.locator(".home-cards .home-kpi-card").all()) {
      const 头 = 卡.getByRole("button", { name: /展开$/ });
      await expect(头).toHaveAccessibleName(/（按项目数），展开$/);
      await 头.click();
      await expect(卡.getByRole("button", { name: /收起$/ }).first()).toHaveAttribute("aria-expanded", "true");
      expect(await 卡.getByRole("link").getAttribute("href")).toMatch(/^\/projects\?f=/);
    }
    return;
  }
  await page.waitForSelector(".signals");

  await expect(page.locator(".signals .signal")).toHaveCount(3);
  // 指标卡一张都不能有——原来的方案是三张 KPI 卡叠三张「可以直接开始」卡
  await expect(page.locator("main .stat-card")).toHaveCount(0);
  // 每个信号都要能点进一个能把这个数重新数一遍的页面，且都带口径
  for (const 信号 of await page.locator(".signals .signal").all()) {
    expect(await 信号.getAttribute("href")).toBeTruthy();
    expect((await 信号.getAttribute("title")) ?? "").not.toBe("");
  }
});

test("首页：⌘K 把光标放回输入框", async ({ page }) => {
  await 登录(page);
  await page.goto("/dashboard");
  await page.waitForSelector(".cli-input textarea");
  // 流式出页时 React 揭晓前 body 下有一份藏着的同样内容：等它换成真的那一份再按
  await expect(page.locator(".cli-input textarea")).toHaveCount(1);
  await page.locator("body").click();
  await page.keyboard.press("ControlOrMeta+k");
  await expect(page.locator(".cli-input textarea")).toBeFocused();
});

test("客户列表：空库时不摆筛选栏，主动作还在原位", async ({ page }) => {
  const p = 连库();
  await 清空业务数据(p);
  await p.$disconnect();

  await 登录(page);
  await page.goto("/customers");
  await page.waitForSelector(".list");
  await expect(page.getByPlaceholder("姓名 / 电话 / 公司")).toHaveCount(0);
  // 「新建」任何时候都在：空状态里那个是引导，不是它的替代品。企业版项目模式页头是「新建 ▾」（新建客户 / 新建项目，11-12）
  await expect(企业版 ? page.locator(".page-head").getByRole("button", { name: /新建/ }) : page.getByRole("button", { name: /新建客户/ })).toBeVisible();
});

test("客户列表：默认只摆七列（企业版项目模式十一列），其余在「列」里", async ({ page }) => {
  const p = 连库();
  await p.userPref.deleteMany(); // 列跟账号走（T-0289），重跑时上一遍勾过的先清掉
  await 造模拟数据(p);
  await p.$disconnect();

  await 登录(page);
  await page.goto("/customers");
  await page.waitForSelector(".ant-table-row");

  // 七列 + 勾选框 + 操作列；操作列的「操作」只给读屏念（.sr-only），不算看得见的列
  // 只数摆着的那张表：生产构建下 DOM 里偶尔多一份藏着的同页（本机 E2E_PROD 实测数出 16 个表头）
  const 读表头 = async () => (await page.locator(".ant-table-thead:visible th").evaluateAll((ths) =>
    ths.map((th) => { const c = th.cloneNode(true) as HTMLElement; c.querySelectorAll(".sr-only").forEach((e) => e.remove()); return c.textContent ?? ""; }))).map((t) => t.trim()).filter(Boolean);
  // 企业版：不摆「院校·专业」（10-28 去遗留 B2），跟进状态换成客户状态，多一列「级别」（定稿客户字段）；
  // 项目模式客户名后紧跟「当前节点」「项目数」（11-12 客户详情合并第 3 批，定稿 UI 表格）；11-16 员工反馈 1C：「国家」固定显示在级别后；
  // 11-17 客户抬头 PR-1：客户名后默认显示「编号」（抬头可以重名，唯一性只靠编号）；
  // 11-20 #381 实操：「联系电话」默认显示、紧跟编号（客户口径「号码可以全部显示」），默认十一列（三态开着「预计签约」收进「列」，这套没开三态）
  // 12-23 T-0909：框放不下全部列时「最近跟进」挪到编号后面（免得被操作列盖住），放得下时还在最后；两种宽各钉一次
  if (企业版) {
    await expect.poll(读表头, { message: "1280 宽放不下：最近跟进紧跟编号" }).toEqual(["客户", "编号", "最近跟进", "联系电话", "当前节点", "项目数", "客户状态", "预计签约", "级别", "国家", "负责人"]);
    await page.setViewportSize({ width: 2200, height: 900 });
    await expect.poll(读表头, { message: "2200 宽放得下：最近跟进在最后" }).toEqual(["客户", "编号", "联系电话", "当前节点", "项目数", "客户状态", "预计签约", "级别", "国家", "负责人", "最近跟进"]);
    // 编号格：有号写 NO.00012；种子直接插库的客户没号（存量回填前也是这样），写短号 #+ id 末 6 位，不是空的
    const 编号格 = await page.locator(".ant-table-row:visible .cust-no").allTextContents();
    expect(编号格.length).toBeGreaterThan(0);
    for (const t of 编号格) expect(t.trim()).toMatch(/^(NO\.\d{5,}|#[0-9A-Z]{6})$/);
  } else expect((await 读表头()).length).toBe(7);
  // 1024 宽十一列：表格自己能横滑可以，页面不能被撑出横向滚动
  await page.setViewportSize({ width: 1024, height: 700 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), { message: "1024 宽客户列表把页面撑出了横向滚动" }).toBe(true);

  // 收起来的列要能勾出来（「联系电话」11-20 起默认显示，改拿默认收着的「创建时间」）
  await expect(page.locator(".ant-table-thead th", { hasText: "创建时间" })).toHaveCount(0);
  await page.getByRole("button", { name: "列" }).click();
  const 菜单 = page.locator(".ant-dropdown:not(.ant-dropdown-hidden)");
  await 菜单.waitFor({ state: "visible" });
  await 菜单.getByText("创建时间", { exact: true }).click();
  await expect(page.locator(".ant-table-thead th", { hasText: "创建时间" })).toBeVisible();
});

/*
  勾一项不该把单子收掉。选列天然是连着点好几下的事——点一下关一次，
  每改一列都要重新打开一次，改三列就是开三次。
  antd 的菜单项默认点完就收，所以这个 Dropdown 是受控的（DataList.tsx）：
  来源是 menu 的关闭一概不理，只认再点一次按钮和点到外面。
  这条用例钉的就是那个「不理」——它坏了不会报错，只会退回每点一次关一次。
*/
test("列设置：能连着勾好几项，单子不会自己收；再点按钮才收", async ({ page }) => {
  const p = 连库();
  // 这个文件串行共库，上一条已经造过同名渠道——不先清就是唯一键撞车。
  // 单独跑能过、进整套就挂，正是这么回事
  await 清空业务数据(p);
  await 造模拟数据(p);
  await p.$disconnect();

  await 登录(page);
  await page.goto("/customers");
  await page.waitForSelector(".ant-table-row");

  const 列按钮 = page.getByRole("button", { name: "列" });
  const 菜单 = page.locator(".ant-dropdown:not(.ant-dropdown-hidden)");

  await 列按钮.click();
  await 菜单.waitFor({ state: "visible" });

  // 连着点两项，每点一次单子都还得在。
  // 挑这两个是因为它们的名字不跟业务配置走（「职位/年级」那一列会跟着变）。
  // 「联系电话」11-20 起默认显示（#381 实操），第一项改成默认收着的「创建时间」；
  // 企业版不摆决策状态（10-28 去遗留 A1），第二项改成把默认显示的「最近跟进」勾掉
  const 第二项 = 企业版 ? "最近跟进" : "决策状态";
  for (const 列名 of ["创建时间", 第二项]) {
    await 菜单.getByText(列名, { exact: true }).click();
    await expect(菜单, `点了「${列名}」之后单子不该收起来`).toBeVisible();
  }

  // 两次点击都真的生效了（不是只有第一次）
  await expect(page.locator(".ant-table-thead th", { hasText: "创建时间" })).toBeVisible();
  if (企业版) await expect(page.locator(".ant-table-thead th", { hasText: "最近跟进" })).toHaveCount(0);
  else await expect(page.locator(".ant-table-thead th", { hasText: "决策状态" })).toBeVisible();

  // 再点一次按钮才收——这是「自己再点击它就关闭」那一条
  await 列按钮.click();
  await expect(菜单).toBeHidden();
});

/** 客户记录页的中栏名单，不含载入骨架（同 class、带 aria-busy，见 e2e/middle-pane.spec.ts 的说明） */
const 真名单 = 'aside.pane-roster:not([aria-busy="true"])';

test("客户记录：左边有窄名单，切人不回列表", async ({ page }) => {
  // 1960：右边 AI 面板开着时名单要多让出 380 才摆得下（lib/roster.ts 的 DockOpenContext）
  await page.setViewportSize({ width: 1960, height: 900 });
  await 登录(page);
  await page.goto("/customers");
  await page.waitForSelector(".ant-table-row");
  await page.locator(".ant-table-row .link-strong").first().click();
  await expect(page).toHaveURL(/\/customers\/[^/]+$/);

  const 名单 = page.locator(真名单);
  await expect(名单).toBeVisible();
  const 第一位 = page.url();

  // 点名单里的另一位：URL 换人，名单还在——不用退回列表再进去。
  // 挑「不是当前这位」的第一行：名单和表格排序在同一时刻建的客户上可能不一致，固定点第二行会点回自己
  await 名单.locator(".roster-row:not(.on)").first().click();
  await expect(page).not.toHaveURL(第一位);
  await expect(page).toHaveURL(/\/customers\/[^/]+$/);
  await expect(名单).toBeVisible();
});

test("客户记录：窄屏下名单收成抽屉，页头最左边那颗侧栏图标能把它叫出来", async ({ page }) => {
  // 门槛 1214（lib/roster 的 名单门槛：左栏 + 名单 + 记录页两栏放得下）。1180 是窄屏
  await page.setViewportSize({ width: 1180, height: 860 });
  await 登录(page);
  await page.goto("/customers");
  await page.waitForSelector(".ant-table-row");
  await page.locator(".ant-table-row .link-strong").first().click();
  await expect(page).toHaveURL(/\/customers\/[^/]+$/);

  await expect(page.locator(真名单)).toHaveCount(0);
  // 原来是「换一位（⌘K）」文字按钮，2026-10-19 统一成中栏开关（components/PaneToggle.tsx）
  const 按钮 = page.getByRole("button", { name: /^显示.+名单$/ });
  await expect(按钮).toBeVisible();
  await 按钮.click();
  await expect(page.locator(".ant-drawer .roster-row").first()).toBeVisible();
});

test("客户记录：13/15 寸 Mac 的窗口（1280 宽）名单就在中栏，记录页右边那条 AI 栏让出来收成按钮", async ({ page }) => {
  // 2026-10-03 照毛玻璃原型：名单优先于 AI 栏。原来门槛 1440，这么宽的窗口名单永远在抽屉里
  await page.setViewportSize({ width: 1280, height: 860 });
  await 登录(page);
  await page.goto("/customers");
  await page.waitForSelector(".ant-table-row");
  await page.locator(".ant-table-row .link-strong").first().click();
  await expect(page).toHaveURL(/\/customers\/[^/]+$/);
  await expect(page.locator(真名单)).toBeVisible();
  await expect(page.getByRole("button", { name: /^显示.+名单$/ })).toHaveCount(0);
});

/* ---------- 批 3 ---------- */

test("跟进计划：按逾期 / 今天 / 本周分三组，逾期那组是红的", async ({ page }) => {
  // 先清再造：前面几条已经造过一套，直接再造一次会撞渠道名的唯一约束
  const p = 连库();
  await 清空业务数据(p);
  await 造模拟数据(p);
  await p.$disconnect();

  await 登录(page);
  await page.goto("/follow-ups/plans");
  const 主 = page.getByRole("main");
  await expect(主.getByTestId("plans-g-逾期")).toBeVisible();

  // 顶上按时间筛的那排数固定是这几档
  await expect(主.getByRole("list", { name: "按时间筛" }).locator(".kit-metric-k")).toHaveText(["逾期", "今天", "本周", "全部"]);
  // 下面分节：逾期、今天打头。明天有事时单独成节（本周剩下的可能全在明天，那时不摆「本周」），按星期几两种都对
  const 组名 = await 主.locator(".plans-sec h2").allInnerTexts();
  expect(组名.slice(0, 2)).toEqual(["逾期", "今天"]);
  expect(["明天", "本周"]).toContain(组名[2]);

  // 逾期不能只靠排在最前面：颜色得跟上，扫过去才看得见
  const 色 = (名: string) => 主.getByTestId(`plans-g-${名}`).locator("h2").evaluate((el) => getComputedStyle(el).color);
  expect(await 色("逾期"), "逾期那一组的标题没有标红").not.toBe(await 色("今天"));

  // 每一组都要说清自己是什么（收在标题旁的 ⓘ 里），空的那组也要
  const 说明们 = await 主.locator(".plans-sec .sc-info").evaluateAll((els) => els.map((e) => (e.getAttribute("aria-label") ?? "").replace(/^说明：/, "")));
  expect(说明们.length).toBe(组名.length);
  for (const 说明 of 说明们) expect(说明.trim().length).toBeGreaterThan(3);
});

test("完成一条计划之后，它去了「已完成」那一屏（不是人间蒸发）", async ({ page }) => {
  // 自带数据：这条用例单独跑（-g）时前面那条不会执行，库里一条计划都没有
  const p = 连库();
  await 清空业务数据(p);
  await 造模拟数据(p);
  await p.$disconnect();

  await 登录(page);
  await page.goto("/follow-ups/plans");
  await expect(page.getByRole("main").getByTestId("plans-g-逾期")).toBeVisible();
  // antd Segmented 的 radio 是隐藏 input，点不了，点标签本身。
  // 这一页有两个：第一个是「待办 / 已完成」，第二个是「我的 / 全部成员」
  const 视图 = page.locator(".ant-segmented").first();
  const 范围 = page.locator(".ant-segmented").nth(1);
  await 范围.getByText("全部成员", { exact: true }).click();

  // 先确认「已完成」那一屏此刻是空的，等会儿的 1 条才说明得了问题
  await 视图.getByText(/^已完成/).click();
  const 做完的 = page.getByRole("main").getByTestId("plans-done");
  await expect(做完的).toBeVisible();
  await expect(做完的.locator(".kit-row")).toHaveCount(0);

  await 视图.getByText("待办", { exact: true }).click();
  const 行 = page.getByRole("main").locator(".plans-sec .kit-row").filter({ has: page.getByRole("button", { name: /^标完成/ }) }).first();
  const 标题 = (await 行.locator(".kit-row-title").innerText()).trim();
  await 行.getByRole("button", { name: /^标完成/ }).click();
  // 完成的那一行先留在原地 600ms 再消失（见 PlansView），之后这一页会重取
  await expect(page.getByRole("main").locator('.kit-row[data-state="done"], .kit-row[data-state="gone"]')).toHaveCount(0, { timeout: 10_000 });

  /*
    这一条盯的是 2026-09-18 问到的那个缺口：原来点完成之后，那条计划
    在界面上再也找不到——「我上周排的回访到底做没做」没有地方答得上来。
    不去断言它从待办里消失：模拟数据里的标题会重样，那个断言验的是别的事。
  */
  await 视图.getByText(/^已完成/).click();
  await expect(做完的.locator(".kit-row")).toHaveCount(1);
  const 那条 = 做完的.locator(".kit-row").first();
  await expect(那条).toContainText(标题);
  await expect(那条).toContainText("完成");
});

/**
 * 「新建计划」「记录跟进」就地弹框，不再跳去客户列表（2026-09-29 报上来的：按钮写着「新建」却把人带走了）。
 * 造一位有上次跟进、有一条到期计划的客户，两条路各走一遍：挑人 → 框里写出上下文 → 保存后还在原页、新行亮、提示里有去记录页的路。
 */
async function 造一位要跟的() {
  const p = 连库();
  const 我 = await p.user.findUniqueOrThrow({ where: { email: 账号.用户名 } });
  const 名 = `挑人测试${Date.now() % 100000}`;
  const c = await p.customer.create({ data: { name: 名, phone: `1370000${String(Date.now() % 10000).padStart(4, "0")}`, salesOwnerId: 我.id } });
  await p.followUp.create({
    data: { customerId: c.id, ownerId: 我.id, type: "PHONE", title: "报价反馈", content: "嫌贵", status: "已完成", occurredAt: new Date(Date.now() - 3 * 86400_000) },
  });
  const 旧计划 = await p.followPlan.create({
    data: { customerId: c.id, ownerId: 我.id, subject: "发二版报价", method: "电话沟通", plannedAt: new Date(Date.now() - 86400_000) },
  });
  await p.$disconnect();
  return { 名, id: c.id, 旧计划id: 旧计划.id };
}

async function 挑(page: Page, 名: string) {
  const 弹窗 = page.getByRole("dialog");
  // 打开时焦点就在「客户」这一格：直接打字就是在搜
  await expect(弹窗.locator(".ant-select-focused").first()).toBeVisible();
  await page.keyboard.type(名.slice(0, 4));
  /*
    CI 上偶发：点了那位、「上次跟进」那行一直没出来（框里还是「挑好之后…」）——点击落了空：
    打字触发的服务端搜索回来时下拉整列重画，点的那一下正好落在换下去的旧行上 / 收起途中。
    所以点完要看框里真挑中了这一位；没挑中就重开下拉、重新搜、再点。断言（上次跟进）不变
  */
  const 客户格 = 弹窗.locator(".ant-form-item", { has: page.locator(".pick-ctx") }).locator(".ant-select").first();
  const 挑中了 = 客户格.locator(".ant-select-content-has-value", { hasText: 名 });
  const 那位 = page.locator(".ant-select-dropdown:visible .ant-select-item-option").filter({ hasText: 名 }).first();
  await expect(async () => {
    if (!(await 挑中了.count())) {
      if (!(await 那位.isVisible())) {
        await 客户格.click();
        await page.keyboard.type(名.slice(0, 4));
      }
      await expect(那位).toBeVisible({ timeout: 3_000 });
      await 那位.click();
      await expect(挑中了).toBeVisible({ timeout: 2_000 });
    }
    await expect(弹窗.locator(".pick-ctx")).toContainText("上次跟进", { timeout: 5_000 });
  }).toPass({ timeout: 30_000 });
  // 下拉收起的动画走完再往下：收起途中按的 Esc 归下拉，不归弹窗
  await expect(page.locator(".ant-select-dropdown:visible")).toHaveCount(0);
  return 弹窗;
}

test("计划页「新建计划」就地弹框：挑人、说清另加不替换、保存后留在原页并点亮新行", async ({ page }) => {
  const 客 = await 造一位要跟的();
  await 登录(page);
  await page.goto("/follow-ups/plans");
  await page.getByRole("button", { name: "新建计划" }).click();
  const 弹窗 = await 挑(page, 客.名);
  await expect(page).toHaveURL(/\/follow-ups\/plans$/);
  await expect(弹窗.locator(".pick-ctx")).toContainText("报价反馈");
  // savePlan 不带 id 是另加一条：框里必须明说，不能让人以为改了原来那条
  await expect(弹窗.locator(".pick-ctx")).toContainText("「发二版报价」");
  await expect(弹窗.locator(".pick-ctx")).toContainText("不替换");

  await 弹窗.getByLabel("跟进主题").fill("约第三次沟通");
  await 弹窗.getByRole("button", { name: /保\s*存/ }).click();
  await expect(弹窗).toBeHidden();
  await expect(page).toHaveURL(/\/follow-ups\/plans$/);
  await expect(page.getByRole("main").locator('.kit-row[data-state="fresh"]')).toContainText("约第三次沟通");
  // 底部撤销条（原型 g.undo）：撤销 = 删掉刚排的这条，另给一条去他记录页的路
  await expect(page.locator(".undo-bar")).toContainText(`去${客.名}的记录页`);
  // 原来那条还在
  await expect(page.getByRole("main").locator(".kit-row").filter({ hasText: "发二版报价" }).filter({ hasText: 客.名 })).toHaveCount(1);

  // 取消 / Esc 关框不留痕：再打开是空的。挑过客户就算填过，Esc 先问（2026-10-19 客户反馈），点「放弃」
  await page.getByRole("button", { name: "新建计划" }).click();
  await 挑(page, 客.名);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /^放\s*弃$/ }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "新建计划" }).click();
  await expect(page.getByRole("dialog").locator(".pick-ctx")).not.toContainText("上次跟进");
});

// 「沟通记录页「记一条沟通」就地弹框…」那条随沟通记录页（/follow-ups）11-15 删了；到期计划一并完成在客户档案的记沟通里照样有

test("计划页「改」：框开着时这条在另一个窗口被改了，保存被拦下说清楚；关框重开是新的那一版、再存就进（J-105）", async ({ page }) => {
  const 客 = await 造一位要跟的();
  await 登录(page);
  await page.goto("/follow-ups/plans");
  // 前面几条用例也造过「发二版报价」：按客户名认准自己这一行
  const 这一行 = page.getByRole("main").locator(".kit-row").filter({ hasText: 客.名 });
  await 这一行.getByRole("button", { name: "更多操作：发二版报价", exact: true }).click();
  await page.getByRole("menuitem", { name: "改期" }).click();
  const 弹窗 = page.getByRole("dialog");
  await expect(弹窗.getByLabel("跟进主题")).toHaveValue("发二版报价");

  // 另一个窗口把这条的主题改了（走库，等于别处先存了一次）
  const p = 连库();
  await p.followPlan.update({ where: { id: 客.旧计划id }, data: { subject: "发二版报价（含运费）" } });

  await 弹窗.getByLabel("跟进主题").fill("发三版报价");
  await 弹窗.getByRole("button", { name: /保\s*存/ }).click();
  // T-0916 起对不上哪一格的原因写在按钮上方那一行（lib/form-reject 总错行，读屏同时播报），不弹顶部提示
  await expect(弹窗.getByRole("alert").filter({ hasText: "又变过了" })).toBeVisible();
  await expect(page.locator(".ant-message-notice")).toHaveCount(0);
  await expect(弹窗).toBeVisible();
  expect((await p.followPlan.findUniqueOrThrow({ where: { id: 客.旧计划id } })).subject).toBe("发二版报价（含运费）");

  await 弹窗.getByRole("button", { name: /取\s*消/ }).click();
  await page.getByRole("button", { name: /^放\s*弃$/ }).click();
  await expect(弹窗).toBeHidden();
  await 这一行.getByRole("button", { name: "更多操作：发二版报价（含运费）", exact: true }).click();
  await page.getByRole("menuitem", { name: "改期" }).click();
  await expect(page.getByRole("dialog").getByLabel("跟进主题")).toHaveValue("发二版报价（含运费）");
  await page.getByRole("dialog").getByLabel("跟进主题").fill("发三版报价");
  await page.getByRole("dialog").getByRole("button", { name: /保\s*存/ }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  expect((await p.followPlan.findUniqueOrThrow({ where: { id: 客.旧计划id } })).subject).toBe("发三版报价");
  await p.$disconnect();
});

// 商机管道 10-28 删了；项目看板用的是同一套 .pipe 版式（/opportunities 原本就转到这里）
test("项目看板：列头写着这一阶段压着多少钱", async ({ page }) => {
  await 登录(page);
  // 企业版的项目看板在客户页「看板」；/projects 只出列表
  await page.context().addCookies([{ name: "customers-view", value: "board", url: page.url() }]);
  await page.goto(process.env.CRM_ENTERPRISE === "1" ? "/customers" : "/projects");
  // 生产构建下进页后看板偶尔还会再换一次（短暂换回骨架、或多一份藏着的同页；main 的 CI 也撞到过，11-17）：
  // 等摆着的列头合计出来再读，不在 .pipe-col 一出现就读
  const 合计格 = page.locator(".pipe .pipe-sum").filter({ visible: true });
  await expect(合计格.first()).toBeVisible();
  // 看见第一格之后再取一次快照，正赶上看板又换一次就是 0 格（11-17 main CI 首跑和重试都读到 0）：轮询到摆着的格都读得到、都带金额
  await expect.poll(async () => {
    const 合计 = await 合计格.allInnerTexts();
    return 合计.length > 0 && 合计.every((x) => /¥|￥|\d/.test(x)) ? "ok" : JSON.stringify(合计);
  }, { message: "摆着的列头合计没读到或不带金额" }).toBe("ok");
});

// 11-01 起看板列宽固定（一屏约 4 列），放不下在看板框里左右滑；页面本身不横滚（globals.css .pipe）。
// 11-03 起企业版按进程分列（每个进程一列 + 三列出口），空列也摆
test("1024 下项目看板在框里横滑、列不压窄，页面不横滚", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 800 });
  await 登录(page);
  // 企业版的项目看板在客户页「看板」；/projects 只出列表
  await page.context().addCookies([{ name: "customers-view", value: "board", url: page.url() }]);
  await page.goto(process.env.CRM_ENTERPRISE === "1" ? "/customers" : "/projects");

  // 等到摆着的看板框和它的列都在再量，一次量完：生产构建下进页后看板偶尔还会再换一次（短暂换回骨架，.pipe 不在；
  // 或多一份藏着的同页，那份的列宽是 0），原来 .pipe-col 一出现就量，正赶上换的那一下就拿到 null（11-17 CI，main 上同一处也撞到过）
  const r = await (await page.waitForFunction(() => {
    const d = document.documentElement;
    const pipe = [...document.querySelectorAll(".pipe")].find((p) => p.getClientRects().length > 0);
    if (!pipe) return null;
    const 列宽 = [...pipe.querySelectorAll(".pipe-col")].filter((c) => c.getClientRects().length > 0).map((c) => c.getBoundingClientRect().width);
    if (!列宽.length) return null;
    return {
      页面溢出: d.scrollWidth > d.clientWidth + 1,
      管道能横滑: getComputedStyle(pipe).overflowX === "auto",
      列数: 列宽.length,
      最窄列: Math.min(...列宽),
    };
  })).jsonValue();
  if (!r) throw new Error("看板没摆出来");
  expect(r.页面溢出, "整页被看板撑出了横向滚动条").toBe(false);
  expect(r.管道能横滑, "列放不下时应在看板框里左右滑").toBe(true);
  expect(r.列数, "0 个项目的列也照常摆（企业版按进程分列，比五列多）").toBeGreaterThan(5);
  expect(r.最窄列, "列宽固定，不为塞下所有列压窄").toBeGreaterThanOrEqual(239);
});

/* ---------- 批 4 ---------- */

test("数据：三处看数并成一页，/reports 这条 URL 还在", async ({ page }) => {
  await 登录(page);
  // 企业版项目模式复盘页默认开「待办」页签（P15），视图切换在「数据」页签里
  await page.goto("/overview?tab=data");
  // 企业版项目模式页头叫「复盘」（定稿 -2 版，原来叫「复盘看板」），别的照旧叫「数据」
  await expect(page.getByRole("heading", { name: /^(数据|复盘)$/ })).toBeVisible();

  // 三个视图，切过去地址跟着变
  // 页头那个视图切换是第一个；面板收着、正文够宽时，下面图表的时间窗也是一个 segmented，也有「本月」
  const 切换 = page.locator(".ant-segmented").first();
  for (const v of ["本月", "本年"]) {
    await 切换.getByText(v, { exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`view=${encodeURIComponent(v)}`));
    // 每一段的数都要写明是按什么口径算的（企业版只用项目：数据页按项目数，overview/page.tsx 项目数据，没有这行口径）
    if (process.env.CRM_ENTERPRISE !== "1") await expect(page.getByRole("main").locator(".stat-delta").first()).toContainText("按签约日期算");
  }

  // 老书签不能死
  await page.goto("/reports");
  await expect(page).toHaveURL(/view=/);
});

/**
 * 数据页正文里那个「问一个数」2026-09-19 撤了。
 *
 * 0.38 之后 AI 面板在每一页常驻，这一页就同屏摆了两个长得一样的框：
 * 正文那个只问数字、出图表，面板那个是完整的 agent。两件事确实不同，
 * 但人分不出来——只会以为坏了一个，或者不知道该用哪个。
 * 少一个框不丢能力：数字类问题面板照样答。
 */
test("数据页只剩面板那一个输入框，正文里不再有第二个", async ({ page }) => {
  await 登录(page);
  await page.goto("/overview");
  await expect(page.getByPlaceholder(/^问一个数/)).toHaveCount(0);

  // 面板那个还在，而且**只有它**——.cli-input 全站只该在面板里出现这一次。
  // 面板默认收着（企业版是浮窗）；12-07 起左栏那颗「打开 AI 面板」没了，用快捷键 ⌘J 打开
  await page.waitForSelector("main");
  await page.locator("body").click();
  await expect(async () => {
    if (!(await page.locator("aside.dock").isVisible())) await page.keyboard.press("ControlOrMeta+j");
    await expect(page.locator("aside.dock")).toBeVisible({ timeout: 1500 });
  }).toPass({ timeout: 15_000 });
  await expect(page.locator("aside.dock .cli-input textarea")).toBeVisible();
  await expect(page.locator(".cli-input textarea")).toHaveCount(1);

  // 首页那个是整页的同一块，不受影响（首页不画面板）
  await page.goto("/dashboard");
  await expect(page.locator("aside.dock")).toHaveCount(0);
  // 只认摆着的那个：生产构建下偶尔多一份藏着的同页（同上面看板那两条）
  const 首页框 = page.getByPlaceholder(/^问一位/).filter({ visible: true });
  await expect(首页框).toBeVisible();
  await expect(首页框.locator("xpath=ancestor::*[contains(@class,'cli-input')]")).toHaveCount(1);
});

test("输入框：字多了就长高，长到头才在框内滚——不是永远一行", async ({ page }) => {
  await 登录(page);
  await page.goto("/dashboard");
  const ta = page.locator(".cli-input textarea");
  // 流式出页时 body 下有一份藏着的同样内容：先等看得见的那份，再等只剩它一份再量（只等数到 1 不够：
  // 先到的可能正是藏着的那份，随后客户端重画出看得见的一份，两份同在约 300ms，见 stream-settle.ts）
  await 等流式出页落定(ta);
  await expect(ta).toBeVisible();
  const 一行 = (await ta.boundingBox())!.height;

  // 首页这个框里有回形针和模型那一条，所以它是 column flex。
  // .cli-input textarea 上的 flex:1 在 column 下作用在高度上，会把自适应高度顶掉——
  // 那正是「打了一大段字只看得见一行」的成因，这条就是钉住它别再回来
  await ta.fill("这是一句很长的问题".repeat(12));
  const 多行 = (await ta.boundingBox())!.height;
  expect(多行).toBeGreaterThan(一行 * 2);
  // 长到这个程度应该整段都看得见，不该在框里滚
  expect(await ta.evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true);

  // 再长就顶到上限，框自己滚，不无限撑页面
  await ta.fill("这是一句很长的问题".repeat(200));
  const 到顶 = (await ta.boundingBox())!.height;
  expect(到顶).toBeLessThanOrEqual(page.viewportSize()!.height * 0.45);
  expect(await ta.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);

  // 删回去要缩回来：发完一问框还占着半屏的话，下一问没法看
  await ta.fill("短");
  expect((await ta.boundingBox())!.height).toBeCloseTo(一行, 0);
});

test("⌘K：有输入框的页面回到输入框，没有的弹跳转单", async ({ page }) => {
  await 登录(page);

  // 首页有框：⌘K 是把光标放回去，不弹浮层
  await page.goto("/dashboard");
  await page.waitForSelector(".cli-input textarea");
  // 流式出页时 React 揭晓前 body 下有一份藏着的同样内容：等它换成真的那一份再按
  await expect(page.locator(".cli-input textarea")).toHaveCount(1);
  await page.locator("body").click();
  await page.keyboard.press("ControlOrMeta+k");
  await expect(page.locator(".cli-input textarea")).toBeFocused();
  await expect(page.locator(".cmdk")).toHaveCount(0);

  // 列表页没框：弹单子，打字筛页面，回车跳过去
  await page.goto("/customers");
  await page.keyboard.press("ControlOrMeta+k");
  await expect(page.locator(".cmdk")).toBeVisible();
  await page.keyboard.type("渠道");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/channels$/);

  /*
    数据页 2026-09-19 撤掉正文那个框之后也归入「没框」那一类——
    ⌘K 找的是面板**以外**的 .cli-input，这一页现在一个都没有。
    撤框是产品决定，⌘K 跟着变是连带后果，得钉住。
  */
  await page.goto("/overview");
  await page.keyboard.press("ControlOrMeta+k");
  await expect(page.locator(".cmdk")).toBeVisible();
});

test("⌘K：一个页面都没匹配上时，第一条变成「问一句」", async ({ page }) => {
  await 登录(page);
  await page.goto("/customers");
  await page.keyboard.press("ControlOrMeta+k");
  await page.keyboard.type("这个月谁签得最多");
  await expect(page.locator(".cmdk-row").first()).toContainText("问一句");
  await page.keyboard.press("Enter");
  // 带着问题落到首页——答案、过程、建议卡都在那儿
  await expect(page).toHaveURL(/\/dashboard/);
  await expect(page.locator(".cli-bubble")).toContainText("这个月谁签得最多");
});

/*
  2026-10-04（J-158）：别人发来的 /dashboard?q=… 一打开就发问、扣一次次数。
  现在只有本应用 ⌘K 交过来的才自动发（上一条钉着）；外面来的链接只填进输入框，等人自己按回车
*/
/* J-156：斜杠命令打错，原来回车就把整行清空——打了一大段话的人什么都没了 */
test("首页斜杠命令打错：回车后原文还在，下面说「没有这个命令」，也不发问", async ({ page }) => {
  await 登录(page);
  await page.goto("/dashboard");
  const 框 = page.locator(".cli-input textarea").filter({ visible: true }).first();
  await 框.fill("/xyz");
  await expect(page.getByText("没有这个命令")).toBeVisible();
  await 框.press("Enter");
  await page.waitForTimeout(500);
  await expect(框).toHaveValue("/xyz");
  await expect(page.getByText("没有这个命令")).toBeVisible();
  // 命令后面接着打了一大段：回车也不许把它清掉
  await 框.fill("/xyz 帮我看看这个月的数");
  await 框.press("Enter");
  await page.waitForTimeout(500);
  await expect(框).toHaveValue("/xyz 帮我看看这个月的数");
  await expect(page.locator(".cli-bubble")).toHaveCount(0);
});

test("直接打开 /dashboard?q=…：不自动发问，问题填在输入框里等回车", async ({ page }) => {
  await 登录(page);
  await page.goto(`/dashboard?q=${encodeURIComponent("别人链接里的问题")}`);
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.locator(".cli-input textarea, .cli-input input").first()).toHaveValue("别人链接里的问题");
  await page.waitForTimeout(800);
  await expect(page.locator(".cli-bubble")).toHaveCount(0);
});

test("设置：左目录分组（一组一页）、带搜索，一页上只有一列目录", async ({ page }) => {
  test.skip(process.env.CRM_ENTERPRISE !== "1", "这个仓库只发企业版，设置页的组表按企业版写");
  await 登录(page, 管理员);
  await page.goto("/settings");
  await page.waitForSelector(".set-nav");
  // 12-07 起设置页「一组一页」：左栏先列「组」按钮，当前组底下才列它的段。T-1106 起多了「功能开关」组、「我的」排最后，
  // 有后台权限的人默认落「成员与部门」。限定在正文里：流式渲染时 Next 会先把新内容放进 body 下一块隐藏的容器再挪过来，
  // allInnerTexts 连隐藏的也读，赶上那一瞬间就是两份
  expect(await page.locator("main .set-nav-grp b").allInnerTexts()).toEqual(["成员与部门", "功能开关", "线索分配", "项目与公海", "业务与 AI", "数据与记录", "我的"]);
  await expect(page.locator('main .set-nav-grp[aria-current="true"] b')).toHaveText("成员与部门");
  await page.goto("/settings?tab=profile");
  await page.waitForSelector(".set-nav");
  expect(await page.locator("main .set-nav-i b").allInnerTexts()).toEqual([
    "成员与部门", "功能开关", "线索分配", "项目与公海", "业务与 AI", "数据与记录", "我的", "个人资料", "登录与密码", "外观与快捷键", "我能做什么", "授权信息",
  ]);
  // 中栏撤了：一页上摆两列目录，人得先弄清它们有什么区别
  await expect(page.locator("aside.pane")).toHaveCount(0);
  // 搜索：项数多了之后，「知道它叫什么、不知道在哪一栏」才是最常见的来访
  // 限定在正文：流式出页时 body 下有一份藏着的同样内容
  await page.getByRole("main").getByLabel("搜索设置").fill("密码");
  // 12-07 起搜索是项级的：命中的具体设置项（原密码、新密码…）和整栏「登录与密码」一起列出来，目录收成一份短名单
  const 命中 = await page.locator("main .set-nav-i b").allInnerTexts();
  expect(命中).toContain("登录与密码");
  // 每一项都得说清自己管什么（T-1106 起目录平时不带灰字，说明在搜索结果里）
  const 说明们 = await page.locator("main .set-nav-i > span").allInnerTexts();
  expect(说明们.length).toBe(命中.length);
  for (const 说明 of 说明们) expect(说明.trim().length).toBeGreaterThan(3);
  expect(命中.length).toBeLessThan(10);
  // 搜的时候不摆组按钮：那时要的是一份短名单，不是结构
  await expect(page.locator("main .set-nav-grp")).toHaveCount(0);
  await page.getByRole("main").getByLabel("搜索设置").fill("这个设置不存在");
  await expect(page.locator(".set-nav-empty")).toBeVisible();
});

test("个人资料：不是管理员也能改自己的名字，改完整站跟着变", async ({ page }) => {
  // 用销售登录——这条要钉的正是「不用求管理员」
  await 登录(page);
  await page.goto("/settings?tab=profile");
  await page.getByRole("main").getByLabel("名字", { exact: true }).fill("张三改过的名字");
  // 个人资料走页底的未保存浮条，不再自带保存键
  await page.getByTestId("set-savebar-save").click();
  // 11-15 起保存结果显示在按钮里（SaveButton：对勾 +「已保存」，同时读屏播报），不弹顶部提示
  await expect(page.getByRole("status").filter({ hasText: "已保存" })).toBeAttached();
  // 左下角那一行是同一个名字的另一处出口，revalidate 没生效的话它还是旧的
  await expect(page.locator(".rail-user b")).toHaveText("张三改过的名字");
  await page.getByRole("main").getByLabel("名字", { exact: true }).fill("张三");
  await page.getByTestId("set-savebar-save").click();
  await expect(page.locator(".rail-user b")).toHaveText("张三");
});

test("AI 接入：没测过连接就保存会先拦一下", async ({ page }) => {
  await 登录(page, 管理员);
  await page.goto("/settings?tab=ai");
  /* 上一条用例已经存过自己的 Key，所以这一页进来就停在「用你自己的」那一屏 */
  // 限定在正文：流式出页时 body 下有一份藏着的同样内容
  await page.getByRole("main").locator("#model").fill("e2e-model-2");
  // 一组一页：同页还有公司天数、能力权重等段落各自的「保存」，认 AI 接入那一颗
  await page.getByRole("main").locator('[data-set-id="ai.act.aisettingstab1"]').click();
  await expect(page.getByRole("dialog")).toContainText("还没测试过连接");
  // 11-15 起拦的是后果框（ConsequenceDialog）：写明会影响全团队、Key 不对要等用的时候才发现，键是「取消 / 仍然保存」，不再有「先测一下」。点取消 = 不存，回去测
  await expect(page.getByRole("dialog")).toContainText("全团队");
  await page.getByRole("dialog").getByRole("button", { name: "取消" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  // 拦下来之后没有保存，提示也不该出现
  await expect(page.locator(".ant-message")).toHaveCount(0);
  // 11-15 起保存结果也可能出在按钮里 / 就地提示（role=status）：那边同样不该说「已保存」
  await expect(page.getByRole("status").filter({ hasText: "已保存" })).toHaveCount(0);
});

/* ---------- 收尾：指标落地、图表落地、联系人入口（2026-09-17 逐页核对后补的三件） ---------- */

test("数据「现在」那四张卡，每一张都点得进一个能把这个数重新数一遍的页面", async ({ page }) => {
  test.skip(process.env.CRM_ENTERPRISE === "1", "企业版只用项目：数据页四张卡是新线索 / 商机 / 订单 / 异常状态，按项目数（overview/page.tsx 项目数据）");
  await 登录(page);
  await page.goto("/overview");

  /**
   * 设计稿 08/DATA·NOW 的页面规则：关键指标可跳到明细。
   * 四张卡换成了本月签约 / 新增客户 / 进行中商机 / 逾期跟进——
   * 四个「今天要关心什么」，而不是四个「库里有多少」。
   * 这条钉的是**每一张都真的落得了地**：一个点不进去的数只能让人干着急。
   */
  const 卡 = ["本月签约", "新增客户", "进行中商机", "逾期跟进"];
  await expect(page.getByRole("main").locator(".stat-label > span:first-child")).toHaveText(卡);

  const 去处: Record<string, RegExp> = {
    本月签约: /\/overview\?view=/,
    新增客户: /\/customers\?createdWithin=/,
    进行中商机: /\/opportunities\?status=OPEN/,
    // 数据页的逾期是全团队口径，点进去要落在「全部成员」，不是计划页默认的「我的」（L-040 / T-023 后半）
    逾期跟进: /\/follow-ups\/plans\?scope=all/,
  };
  for (const 名 of 卡) {
    await page.goto("/overview");
    await page.getByRole("main").locator(".stat-card-go", { hasText: 名 }).click();
    await expect(page, `${名} 这张卡点了没去处`).toHaveURL(去处[名]);
  }
});

test("「逾期跟进」点进计划页：先看全部成员，同事那条逾期的也在（T-023）", async ({ page }) => {
  test.skip(process.env.CRM_ENTERPRISE === "1", "企业版只用项目：数据页四张卡是新线索 / 商机 / 订单 / 异常状态，没有逾期跟进卡");
  // 自己备一条李四名下的逾期计划：只有我自己的计划时「我的 / 全部成员」那一层不摆，测不出来
  const p = 连库();
  const 李四 = await p.user.findFirstOrThrow({ where: { email: "lisi" } });
  const 客户 = await p.customer.create({ data: { name: "T023 逾期客户", phone: "13700002301", salesOwnerId: 李四.id } });
  const 计划 = await p.followPlan.create({ data: { customerId: 客户.id, ownerId: 李四.id, subject: "T023 李四逾期回访", plannedAt: new Date(Date.now() - 3 * 86_400_000) } });
  try {
    await 登录(page);
    await page.goto("/overview");
    await page.getByRole("main").locator(".stat-card-go", { hasText: "逾期跟进" }).click();
    await expect(page).toHaveURL(/\/follow-ups\/plans\?scope=all/);
    await expect(page.locator(".ant-segmented-item-selected", { hasText: /^(我的|全部成员)$/ })).toHaveText("全部成员");
    await expect(page.getByText("T023 李四逾期回访")).toBeVisible();
  } finally {
    await p.followPlan.delete({ where: { id: 计划.id } }).catch(() => {});
    await p.customer.delete({ where: { id: 客户.id } }).catch(() => {});
    await p.$disconnect();
  }
});

test("从「新增客户」点进来时，列表要说清自己只是一个子集", async ({ page }) => {
  await 登录(page);
  await page.goto("/customers?createdWithin=本月");
  // 不说的话，人会把这一屏当成全部
  // Next 流式导航会保留隐藏的预渲染副本，只核对用户当前可操作的 main。
  await expect(page.getByRole("main").getByText("只看：本月新增")).toBeVisible();
  // 而且要给一条回到全部的路
  await page.getByRole("main").locator(".ant-tag-close-icon").first().click();
  await expect(page).toHaveURL(url => url.pathname === "/customers" && !url.searchParams.has("createdWithin"));
  expect(new URL(page.url()).searchParams.get("pageSize")).toBe("20");
});

test("趋势图点一根柱子，看得到这一段是哪几笔凑出来的", async ({ page }) => {
  test.skip(process.env.CRM_ENTERPRISE === "1", "企业版只用项目：数据页没有签约金额趋势图");
  await 登录(page);
  await page.goto("/overview?view=" + encodeURIComponent("本年"));
  /*
    右边那块 AI 面板得是收着的：这条用例按**像素**在画布上扫着点，面板一开正文就窄 380，
    柱子全挪了位。e2e 的窗口是 1280，不到 1600 面板默认就收着，这里只确认一下。
  */
  await expect(page.locator("aside.dock")).toHaveCount(0);
  const 图 = page.locator(".ant-card", { hasText: "签约金额趋势" });
  await expect(图).toContainText("点柱子或下面的日期");

  /*
    echarts 画在 canvas 上，没有可点的 DOM 节点，只能按像素点；
    而柱子落在哪个像素取决于这一年有几个月有签约、每根多高——在测试里不是定数。
    所以在图形区里扫一遍：**只要有一处点得开，这张图就是能点的**，
    这正是这条用例要钉的东西。扫不开才算红。
  */
  const 框 = await 图.locator("canvas").first().boundingBox();
  if (!框) throw new Error("趋势图没渲染出来");
  const 抽屉 = page.locator(".ant-drawer");
  let 点开了 = false;
  for (const fy of [0.55, 0.75, 0.9, 0.97]) {
    for (const fx of [0.5, 0.35, 0.65, 0.2, 0.8]) {
      await page.mouse.click(框.x + 框.width * fx, 框.y + 框.height * fy);
      if (await 抽屉.isVisible().catch(() => false)) {
        点开了 = true;
        break;
      }
    }
    if (点开了) break;
  }
  expect(点开了, "在趋势图上怎么点都打不开明细").toBe(true);

  await expect(抽屉).toContainText("签约明细");
  // 抽屉里那句合计必须和表里的行对得上——这是「明细」两个字的全部意义
  await expect(抽屉).toContainText(/共\s*\d+\s*笔/);
  const 合计 = Number((await 抽屉.textContent())!.match(/共\s*(\d+)\s*笔/)![1]);
  await expect(抽屉.locator(".ant-table-tbody tr.ant-table-row")).toHaveCount(合计);
});

test("联系人页能直接加一位，但第一格必须先选归属", async ({ page }) => {
  await 登录(page);
  await page.goto("/contacts");
  await page.getByRole("button", { name: /添加联系人/ }).click();

  const 弹窗 = page.getByRole("dialog");
  await expect(弹窗).toBeVisible();
  // 只填姓名就保存：得被拦住。没有归属的联系人没有意义
  await 弹窗.getByPlaceholder("张伟").fill("走查的家长");
  await 弹窗.getByRole("button", { name: /保\s*存/ }).click();
  await expect(弹窗.getByText(/请选择所属/)).toBeVisible();
  await expect(弹窗).toBeVisible();
});

/*
  J-180 / J-220：来源、行业这几格「能选也能填」（2026-10-02 用户定）。服务端收列表外的来源有单测；
  界面这一层没有——而那个输入框第一版没接表单 id，标签和输入框的关联断了（getByLabel 找不到、读屏念不出来）
*/
test("新建线索：来源一格能直接填列表里没有的说法，按标签找得到输入框，存完列表里看得见", async ({ page }) => {
  test.skip(process.env.CRM_ENTERPRISE === "1", "企业版只用项目：新线索走项目向导（新线索页就地弹建档框），不弹老的新建线索框");
  const 名 = `朋友圈线索${Date.now().toString().slice(-5)}`;
  await 登录(page);
  await page.goto("/leads");
  await page.getByRole("button", { name: /新建线索/ }).click();
  const 框 = page.getByRole("dialog", { name: "新建线索" });
  await expect(框).toBeVisible();
  await 框.getByLabel("线索名称").fill(名);
  // 按标签找得到 = 输入框接上了表单 id
  await expect(框.getByLabel("所属行业")).toBeVisible();
  const 来源 = 框.getByLabel("线索来源");
  await 来源.fill("老板朋友圈");
  // 收起候选单（别按 Esc：那会把整个弹框关掉）
  await 框.getByLabel("线索名称").click();
  await expect(来源).toHaveValue("老板朋友圈");
  await 框.getByRole("button", { name: /保\s*存/ }).click();
  await expect(框).toBeHidden();
  const 行 = page.locator("main .ant-table-row", { hasText: 名 });
  await expect(行).toContainText("老板朋友圈");
  const p = 连库();
  try {
    expect((await p.lead.findFirstOrThrow({ where: { name: 名 } })).source).toBe("老板朋友圈");
  } finally {
    await p.lead.deleteMany({ where: { name: 名 } });
    await p.$disconnect();
  }
});
