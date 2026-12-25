/**
 * 上线冒烟：把一条客户从线索走到签约，中间每一步都要在界面上看得见。
 *
 * 这些用例故意按业务链条前后依赖（串行执行），因为要验的正是「链条通不通」，
 * 而不是单个页面能不能打开。数据用同一个时间戳后缀，跑完能一眼认出来。
 */
import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { 读取完整导出 } from "./export-download";
import { 企业版 } from "./owner-pick";
import { 连库 } from "./mock-data";

const 账号 = { 用户名: "zhangsan", 密码: "admin123" };
const 管理员 = { 用户名: "admin", 密码: "admin123" };
/** 企业版只有老板和总管理员能导入导出（src/lib/enterprise/import-perm.ts），普通销售看不到这个键，换管理员来做 */
const 导出的人 = process.env.CRM_ENTERPRISE === "1" ? 管理员 : 账号;

/** 同一轮跑出来的数据带同样的后缀，避免和别轮撞名 */
const 戳 = String(Date.now()).slice(-6);
const 客户名 = `冒烟王${戳}`;
const 手机号 = `139${戳}0` .slice(0, 11).padEnd(11, "8");

/**
 * 提交一次登录，返回结果。
 *
 * 要重试是因为 dev 模式下页面可能还没水合：那时填进输入框的值只在 DOM 上，
 * React 接管后会被受控组件重置，点击也没有监听器接——表现就是点了没反应。
 * 生产构建下极少出现，但本地跑 E2E 必须扛住，否则每次首条用例都是假红。
 */
async function 提交登录(page: Page, who: { 用户名: string; 密码: string }) {
  await page.goto("/login");
  // antd v6 的 Alert 没有 role="alert"，只能按类名找
  // 登录页 11-15 起：账号 / 密码错写在那一格底下（.auth-field-err，role=alert），网络这类才是表单底下那条 Alert
  const 提示 = page.locator(".ant-alert, .auth-field-err");

  for (let i = 0; i < 3; i++) {
    await page.getByPlaceholder("用户名").fill(who.用户名);
    await page.getByPlaceholder("登录密码").fill(who.密码);
    await page.getByRole("button", { name: /登\s*录/ }).click();

    // 成功会跳转，失败会出提示，两者都轮询，最多等 8 秒
    for (let t = 0; t < 40; t++) {
      if (/\/dashboard/.test(page.url())) return "ok" as const;
      if (await 提示.isVisible().catch(() => false)) return "err" as const;
      await page.waitForTimeout(200);
    }
  }
  throw new Error("登录表单点了没反应，可能是页面没水合");
}

async function 登录(page: Page, who = 账号) {
  const r = await 提交登录(page, who);
  expect(r, "应当登录成功").toBe("ok");
  await expect(page).toHaveURL(/\/dashboard/);
}

test.describe.configure({ mode: "serial" });

test("1. 密码错了要有明确提示，正确才放进来", async ({ page }) => {
  const r = await 提交登录(page, { 用户名: 账号.用户名, 密码: "这不是密码" });
  expect(r).toBe("err");
  // 错在密码格就写在密码格底下，并挂到密码框的读屏说明上（原型 st.login）
  await expect(page.getByRole("alert").filter({ hasText: "密码错误" })).toBeVisible();
  await expect(page.getByPlaceholder("登录密码")).toHaveAccessibleDescription(/密码错误/);
  await expect(page).toHaveURL(/\/login/);

  await 登录(page);
  await expect(page.getByRole("link", { name: "首页", exact: true })).toBeVisible();
});

test("2. 未登录访问内页会被挡回登录页", async ({ page }) => {
  await page.goto("/customers");
  await expect(page).toHaveURL(/\/login/);
});

test("3. 新建线索后能在列表里看到", async ({ page }) => {
  test.skip(企业版, "企业版只用项目：左栏没有老线索页，新线索在项目里");
  await 登录(page);
  await page.getByRole("navigation", { name: "主导航" }).getByRole("link", { name: "线索", exact: true }).click();
  await expect(page).toHaveURL(/\/leads/);

  await page.getByRole("button", { name: /新建线索/ }).click();
  const 弹窗 = page.getByRole("dialog");
  await 弹窗.getByLabel("线索名称").fill(客户名);
  await 弹窗.getByLabel("联系人").fill(客户名);
  await 弹窗.getByLabel("联系电话").fill(手机号);
  await 弹窗.getByRole("button", { name: /确\s*定|保\s*存/ }).click();

  await expect(page.getByRole("cell", { name: 客户名 }).first()).toBeVisible();
});

test("4. 线索转客户：客户库出现，线索标记已转化", async ({ page }) => {
  test.skip(企业版, "企业版只用项目：左栏没有老线索页，线索转客户在项目里走；上一条已跳过");
  await 登录(page);
  await page.goto("/leads");

  const 行 = page.getByRole("row", { name: new RegExp(客户名) });
  // 按钮上的名词跟着业务配置走（默认「客户」），不再写死「客户」
  await 行.getByRole("button", { name: "转客户" }).click();

  // 转化是不可逆的，界面会先要一次确认
  const 确认框 = page.getByRole("dialog");
  await expect(确认框).toContainText("转为客户");
  await 确认框.getByRole("button", { name: /转为客户/ }).click();

  // 转完直接跳到该客户详情
  await expect(page).toHaveURL(/\/customers\//);
  await expect(page.getByRole("heading", { name: 客户名 })).toBeVisible();

  // 线索那边要留下痕迹，不能转完就查无此事
  await page.goto("/leads");
  await expect(行).toContainText("已转化");
  await expect(行.getByRole("link", { name: /查看客户/ })).toBeVisible();
});

test("5. 给客户录一条跟进，时间线上要看得见", async ({ page }) => {
  // 客户本是第 3、4 条从线索建、转出来的；企业版那两条跳过，这里直接在库里给张三建这位，后面几条照常走
  let 企业客户id = "";
  if (企业版) {
    const db = 连库();
    try {
      const 张三 = await db.user.findFirstOrThrow({ where: { email: 账号.用户名 } });
      // 企业版客户没有电话（E-260）：号记在主要联系人上，客户电话那格空串
      企业客户id = (await db.customer.create({ data: { name: 客户名, phone: "", salesOwnerId: 张三.id, channelOwnerId: 张三.id, contacts: { create: { name: "", phone: 手机号, isPrimary: true } } } })).id;
      // 这条的界面部分企业版跳过（见下），第 9 条「跟进记录在第二张表」要这位真有一条跟进，照原来界面记的那条在库里补上
      await db.followUp.create({ data: { type: "PHONE", title: "首次电话沟通", content: "介绍了课程与价格", customerId: 企业客户id, ownerId: 张三.id } });
    } finally {
      await db.$disconnect();
    }
  }
  /*
    企业版原来从沟通记录页（/follow-ups?customer=…&new=1）带着这位记一笔；那页 11-15 删了，企业版记沟通在客户档案里、
    要先有项目（e2e-ent/record-followup.spec.ts 里验）。上面在库里建的这位留给后面几条用，这一条到这儿为止
  */
  test.skip(企业版, "沟通记录页 11-15 删了：企业版记沟通在客户档案里（先有项目），e2e-ent/record-followup.spec.ts 里验");
  await 登录(page);
  await page.goto("/customers");
  await page.locator("main").getByRole("link", { name: 客户名 }).click();
  await page.getByRole("button", { name: /记录跟进/ }).first().click();
  const 弹窗 = page.getByRole("dialog");
  await 弹窗.getByLabel("标题").fill("首次电话沟通");
  await 弹窗.getByLabel("沟通内容").fill("介绍了课程与价格");
  await 弹窗.getByRole("button", { name: /保\s*存|确\s*定/ }).click();
  if (企业版) {
    await expect(弹窗).toBeHidden();
    await page.goto(`/customers/${企业客户id}`);
  }

  /**
   * 断言的是沟通内容而不是标题：时间线上只渲染跟进类型和内容，
   * 标题虽然是必填却不展示在这里（见 docs/测试.md）。
   */
  // 限定在正文里找：中栏那行也会显示这条跟进的「最近一句」，不限定就分不清断言的是哪块
  await expect(page.locator("main").getByText("介绍了课程与价格")).toBeVisible();
  await expect(page.locator("main").getByText("电话沟通").first()).toBeVisible();
  // 刷新后仍在，才说明真的落库了而不只是界面上挂了一条
  await page.reload();
  await expect(page.locator("main").getByText("介绍了课程与价格")).toBeVisible();
});

test("6. 登记签约后，跟进状态变成已签约、金额显示出来", async ({ page }) => {
  test.skip(企业版, "企业版只用项目：客户页不录签约，成交走项目的订单阶段");
  await 登录(page);
  await page.goto("/customers");
  await page.locator("main").getByRole("link", { name: 客户名 }).click();

  // 记录页没有页签：「登记签约」在左栏签约一节
  await page.getByRole("button", { name: /登记签约|新建签约|添加签约/ }).first().click();
  const 弹窗 = page.getByRole("dialog");
  await 弹窗.getByLabel("签约金额", { exact: true }).fill("19800");
  await 弹窗.getByRole("button", { name: /保\s*存/ }).click();

  await expect(page.locator("main").getByText("已签约").first()).toBeVisible();
  await expect(page.getByText(/19,800/).first()).toBeVisible();
});

test("7. 同一天同金额再录一笔，要弹窗确认而不是默默翻倍", async ({ page }) => {
  test.skip(企业版, "企业版只用项目：客户页不录签约，上一条已跳过");
  await 登录(page);
  await page.goto("/customers");
  await page.locator("main").getByRole("link", { name: 客户名 }).click();

  await page.getByRole("button", { name: /登记签约|新建签约|添加签约/ }).first().click();
  const 弹窗 = page.getByRole("dialog").first();
  await 弹窗.getByLabel("签约金额", { exact: true }).fill("19800");
  await 弹窗.getByRole("button", { name: /保\s*存/ }).click();

  const 查重弹窗 = page.getByRole("dialog", { name: "这笔签约可能已经录过了" });
  await expect(查重弹窗).toBeVisible();
  await expect(查重弹窗).toContainText("重复录入会让业绩合计翻倍");
  await expect(查重弹窗).toContainText("19,800");

  // 点取消就不该录进去，累计金额保持一笔
  await 查重弹窗.getByRole("button", { name: /取\s*消/ }).click();
  await page.reload();
  // 左栏签约一节的计数仍是 1，签约金额仍是那一笔
  await expect(page.locator("main aside.rec-card:visible")).toContainText("签约 1");
  await expect(page.locator("main aside.rec-card:visible")).toContainText("19,800");
});

test("8. 两个人同时改同一条客户：改不同字段自动合并，改同一字段才拦", async ({ browser }) => {
  /**
   * 两个独立的 browser context = 两套互不干扰的 Cookie，
   * 一台机器就能模拟两个人同时在线，不需要第二台机器。
   */
  const 甲上下文 = await browser.newContext();
  const 乙上下文 = await browser.newContext();
  const 甲 = await 甲上下文.newPage();
  const 乙 = await 乙上下文.newPage();

  await 登录(甲, 账号);
  // 企业版客户详情只有负责人能改（11-02），总管理只看：「两个人」= 负责人在两台设备上同时开
  await 登录(乙, 企业版 ? 账号 : 管理员);

  async function 打开编辑框(page: Page) {
    await page.goto("/customers");
    await page.getByRole("row", { name: new RegExp(客户名) }).getByRole("button", { name: /^更多操作 / }).click(); // 编辑收进「⋯」（10-30）
    await page.getByRole("menuitem", { name: "编辑", exact: true }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
  }

  /** 企业版列表不摆公司、行业两列（10-28 去遗留），改看编辑框里存下的值 */
  async function 改动都在(page: Page, 期望: Record<string, string>) {
    if (企业版) {
      await 打开编辑框(page);
      for (const [字段, 值] of Object.entries(期望)) await expect(page.getByRole("dialog").getByLabel(字段, { exact: true })).toHaveValue(值);
      await page.keyboard.press("Escape");
      return;
    }
    await page.goto("/customers");
    for (const 值 of Object.values(期望)) await expect(page.getByRole("row", { name: new RegExp(客户名) })).toContainText(值);
  }

  // 两人同时打开同一条
  await 打开编辑框(甲);
  await 打开编辑框(乙);

  // 甲改公司，乙改行业——不是同一项，都该存下。企业版不摆行业（定稿 P5 第 22 条），乙改简称
  const 乙改 = 企业版 ? "简称" : "行业";
  await 甲.getByRole("dialog").getByLabel("公司", { exact: true }).fill("星辰科技");
  await 甲.getByRole("dialog").getByRole("button", { name: /保\s*存/ }).click();
  await expect(甲.getByRole("button", { name: "已保存" })).toBeVisible(); // 11-15 起存好写在保存键里（SaveButton 对勾 +「已保存」，读屏另有一句同样的话）

  await 乙.getByRole("dialog").getByLabel(乙改).fill("软件服务");
  await 乙.getByRole("dialog").getByRole("button", { name: /保\s*存/ }).click();
  await expect(乙.getByRole("button", { name: "已保存" })).toBeVisible(); // 11-15 起存好写在保存键里（SaveButton 对勾 +「已保存」，读屏另有一句同样的话）

  // 两人的改动都在
  await 改动都在(甲, { 公司: "星辰科技", [乙改]: "软件服务" });

  // 这次两人改同一项，后提交的必须被拦下
  await 打开编辑框(甲);
  await 打开编辑框(乙);
  await 甲.getByRole("dialog").getByLabel("公司", { exact: true }).fill("远望信息");
  await 甲.getByRole("dialog").getByRole("button", { name: /保\s*存/ }).click();
  await expect(甲.getByRole("button", { name: "已保存" })).toBeVisible(); // 11-15 起存好写在保存键里（SaveButton 对勾 +「已保存」，读屏另有一句同样的话）

  await 乙.getByRole("dialog").getByLabel("公司", { exact: true }).fill("合德智造");
  await 乙.getByRole("dialog").getByRole("button", { name: /保\s*存/ }).click();
  await expect(乙.getByText("这一项在你编辑期间也被改过，你的改动没有保存")).toBeVisible();
  await expect(乙.getByRole("dialog")).toContainText("公司");

  // 甲的值保住了
  await 改动都在(甲, { 公司: "远望信息" });

  await 甲上下文.close();
  await 乙上下文.close();
});

test("9. 筛选后导出：行数对得上、中文原样、公式不会被带出去、跟进记录在第二张表", async ({ page }) => {
  /**
   * 导出的去向是财务对账，所以这条验的是「导出来的文件能直接用」：
   * 筛选条件有没有被忽略、用户在备注里写的 =1+1 会不会变成公式。
   * 2026-10-05 起导出是 xlsx（外贸客户要带上跟进记录）：中文不再靠 BOM，格子都是文本格（inlineStr），
   * 「=1+1」原样是文字、表里一个公式（<f>）都没有。
   */
  await 登录(page, 导出的人);

  // 在一个「会被导出的」自由文本字段里埋一个公式。
  // 备注不在导出列里，所以这里用行业——载荷必须落在真的会导出的列上，
  // 否则这条断言等于没测（第一版就是这么写的，白跑了一轮）。
  // 企业版客户表单不摆行业（客户页摆法 旧字段），直接在库里埋；行业照样在导出列里
  if (企业版) {
    const db = 连库();
    try {
      await db.customer.updateMany({ where: { name: 客户名 }, data: { major: "=1+1" } });
    } finally {
      await db.$disconnect();
    }
    await page.goto("/customers");
  } else {
    await page.goto("/customers");
    await page.getByRole("row", { name: new RegExp(客户名) }).getByRole("button", { name: /^更多操作 / }).click(); // 编辑收进「⋯」（10-30）
    await page.getByRole("menuitem", { name: "编辑", exact: true }).click();
    const 编辑框 = page.getByRole("dialog");
    await 编辑框.getByLabel("行业").fill("=1+1");
    await 编辑框.getByRole("button", { name: /保\s*存/ }).click();
    await expect(编辑框).toBeHidden();
  }

  // 用姓名筛出唯一一条，导出的行数应当跟着筛选走。
  // 工具栏 2026-09-17 起没有「搜索」按钮了（下拉改了就生效，关键词回车生效）
  // 服务端流式出页时，React 揭晓 Suspense 之前会有一份藏着（hidden）的同样内容在 DOM 里，只认看得见的那份
  const 搜索框 = page.getByPlaceholder("姓名 / 电话 / 公司 / 行业").filter({ visible: true });
  await 搜索框.fill(客户名);
  await 搜索框.press("Enter");
  /**
   * 必须等 URL 真的带上筛选条件再刷新。搜索是 startTransition 里的
   * router.push，异步的；点完就 reload 会抢在它前面，把筛选条件冲掉，
   * 结果导出的是全量数据——第一版就是这么写的，而且当时的断言
   * （按姓名匹配行数 === 1）在 9 行里也成立，等于没测到筛选。
   */
  await page.waitForURL(/keyword=/);
  // 软导航会命中 staleTimes=60 的路由缓存（见 A 组用例），硬刷新一次拿最新
  await page.reload();

  // 表格里确实只剩这一条——这才是「筛选生效」的证据
  await expect(page.locator(".ant-table-row")).toHaveCount(1);
  await expect(page.getByRole("row", { name: new RegExp(客户名) })).toHaveCount(1);

  const [下载] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: /导\s*出/ }).click(),
  ]);
  const 文件 = await 下载.path();
  expect(文件, "没拿到导出的文件").toBeTruthy();
  const 字节 = readFileSync(文件!);
  const 完整包 = 读取完整导出(字节);
  const 行 = 完整包.客户;

  // 1. 中文表头与数据都要能原样读出来
  expect(行[0]).toContain("客户姓名");
  expect(行.flat()).toContain(客户名);

  // 2. 行数 = 表头 1 行 + 筛选出的 1 行
  expect(行, `导出行数与筛选结果对不上：\n${JSON.stringify(行)}`).toHaveLength(2);

  // 3. 用户填的公式原样是文字，表里没有一个公式
  expect(行[1]).toContain("=1+1");
  for (const { 名, 内容 } of 完整包.工作表XML) expect(内容, 名).not.toContain("<f>");

  // 4. 跟进独立分片仍包含跟进工作表及这位客户的实际记录
  expect(完整包.工作簿XML.some(x => x.includes('name="跟进记录"'))).toBe(true);
  expect(完整包.跟进.length).toBeGreaterThan(1);
  expect(完整包.跟进.flat()).toContain(客户名);

  expect(下载.suggestedFilename()).toMatch(/客户完整导出-\d{4}-\d{2}-\d{2}\.zip/);
});

/*
  2026-10-04 回归核对 J-193 / J-218：
    打错的地址原来落到 Next 自带的英文「404 | This page could not be found」（托管版那条只看了状态码）
    旧书签 /reports 原来在页面里 redirect()，碰上流式输出的布局退成客户端跳——先闪一页空壳再跳
*/
test("10. 打错的地址是中文那张 404；旧书签 /reports 是服务端干净的 307", async ({ page }) => {
  await 登录(page);
  const r = await page.goto("/students-not-a-page");
  expect(r?.status()).toBe(404);
  await expect(page.getByText("没有找到这个页面")).toBeVisible();
  await expect(page.locator("body")).not.toContainText("This page could not be found");

  const 跳 = await page.request.get("/reports", { maxRedirects: 0 });
  expect(跳.status()).toBe(307);
  expect(跳.headers()["location"]).toMatch(/\/overview\?view=/);
});

/* J-182：找回密码页原来叫人去「设置管理 → 用户管理」，那地方早就叫「设置 → 成员与部门」了——忘了密码的人照着找不到 */
test("11. 找回密码页（自部署）指的路是「设置 → 成员与部门」", async ({ page }) => {
  await page.goto("/forgot");
  // 企业版忘记密码页改为请系统管理员重置（T-1110），不再指菜单路径
  await expect(page.locator("body")).toContainText(企业版 ? "请系统管理员重置" : "设置 → 成员与部门");
  await expect(page.locator("body")).not.toContainText("用户管理");
  await expect(page.locator("body")).not.toContainText("设置管理");
});
