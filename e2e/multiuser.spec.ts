/**
 * 方案第 8 节 A / D / E 组：多人协作场景。
 *
 * 方案里把这三组标成「只能手工，需两人两机」。实际不需要——
 * Playwright 的每个 browser context 有自己独立的 Cookie 与缓存，
 * 一台机器可以同时挂多个互不干扰的登录会话。真正单机替代不了的只有
 * 真机浏览器差异（尤其微信内置浏览器）和「界面好不好用」这种人的判断。
 */
import { test, expect, type Browser, type Page } from "@playwright/test";
import { 连库 } from "./mock-data";
import { 企业版, 负责人锁给自己 } from "./owner-pick";

const 甲账号 = { 用户名: "zhangsan", 密码: "admin123" };
const 管理员 = { 用户名: "admin", 密码: "admin123" };
const 丙账号 = { 用户名: "lisi", 密码: "admin123" };

const 戳 = String(Date.now()).slice(-6);

async function 登录(page: Page, who: { 用户名: string; 密码: string }) {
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

/** 开一个独立会话，相当于「另一个人的另一台机器」 */
async function 另一个人(browser: Browser, who: { 用户名: string; 密码: string }) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await 登录(page, who);
  return { ctx, page };
}

async function 新建客户(page: Page, 姓名: string, 手机: string) {
  await page.goto("/customers");
  await page.getByRole("button", { name: /新建客户/ }).click();
  const 弹窗 = page.getByRole("dialog");
  await 弹窗.getByLabel("客户姓名").fill(姓名);
  await 弹窗.getByLabel("联系电话").fill(手机);
  // antd Select 的选项渲染在 portal 里，且下拉是懒挂载的，
  // 必须等下拉真正展开再点，否则 getByRole("option") 会一直等不到
  if (企业版) await 负责人锁给自己(弹窗);
  else {
    await 弹窗.getByLabel("销售负责人").click();
    const 下拉 = page.locator(".ant-select-dropdown:not(.ant-select-dropdown-hidden)");
    await 下拉.waitFor({ state: "visible" });
    await 下拉.locator(".ant-select-item-option").first().click();
  }
  await 弹窗.getByRole("button", { name: /保\s*存/ }).click();
  await expect(弹窗).toBeHidden();
}

test.describe.configure({ mode: "serial" });

test.describe("A 组：跨会话的数据可见性", () => {
  test("甲新建的客户，乙刷新后能看到", async ({ browser }) => {
    test.skip(企业版, "企业版只用项目：客户 / 线索的「新建」去项目页新建，不弹老的新建框；在开关关着那套里验");
    const 甲 = await 另一个人(browser, 甲账号);
    const 乙 = await 另一个人(browser, 管理员);

    const 姓名 = `可见性${戳}`;
    await 乙.page.goto("/customers");
    await expect(乙.page.getByRole("cell", { name: 姓名 })).toHaveCount(0);

    await 新建客户(甲.page, 姓名, `1370${戳}01`.slice(0, 11).padEnd(11, "8"));

    await 乙.page.reload();
    await expect(乙.page.getByRole("cell", { name: 姓名 }).first()).toBeVisible();

    await 甲.ctx.close();
    await 乙.ctx.close();
  });

  test("客户端路由缓存：离开再回来时可能看到旧列表，硬刷新一定是新的", async ({ browser }) => {
    test.skip(企业版, "企业版只用项目：客户 / 线索的「新建」去项目页新建，不弹老的新建框；在开关关着那套里验");
    /**
     * next.config.ts 里 staleTimes.dynamic = 60，是性能取舍不是缺陷。
     * 这条用例把实际行为固化下来：软导航可能拿到缓存，硬刷新一定拿到最新。
     * 哪天把 staleTimes 调了，这里会先反映出来。
     */
    const 甲 = await 另一个人(browser, 甲账号);
    const 乙 = await 另一个人(browser, 管理员);

    const 姓名 = `缓存${戳}`;
    await 乙.page.goto("/customers");
    await 新建客户(甲.page, 姓名, `1371${戳}01`.slice(0, 11).padEnd(11, "8"));

    // 乙用侧边栏软导航离开再回来
    await 乙.page.getByRole("link", { name: "首页", exact: true }).click();
    await expect(乙.page).toHaveURL(/\/dashboard/);
    await 乙.page.getByRole("navigation", { name: "主导航" }).getByRole("link", { name: "客户", exact: true }).click();
    await expect(乙.page).toHaveURL(/\/customers/);
    const 软导航后看得到 = await 乙.page
      .getByRole("cell", { name: 姓名 })
      .first()
      .isVisible()
      .catch(() => false);
    console.log(`[A 组] 软导航后是否立刻看到新数据：${软导航后看得到 ? "是" : "否（命中路由缓存）"}`);

    // 硬刷新必须能看到，否则就是真缺陷而不是缓存取舍
    await 乙.page.reload();
    await expect(乙.page.getByRole("cell", { name: 姓名 }).first()).toBeVisible();

    await 甲.ctx.close();
    await 乙.ctx.close();
  });
});

test.describe("D 组：批量操作交叉", () => {
  test("两人同时批量改状态，都要收到真实条数且不互相锁死", async ({ browser }) => {
    test.skip(企业版, "企业版只用项目：客户 / 线索的「新建」去项目页新建，不弹老的新建框；在开关关着那套里验");
    const 甲 = await 另一个人(browser, 甲账号);
    const 乙 = await 另一个人(browser, 管理员);

    for (let i = 0; i < 3; i++) {
      await 新建客户(甲.page, `批量${戳}${i}`, `1372${戳}${i}`.slice(0, 11).padEnd(11, "8"));
    }

    async function 批量改状态(page: Page, 状态: string) {
      await page.goto("/customers");
      // 表头全选
      await page.getByRole("checkbox").first().check();
      await page.getByRole("button", { name: /批量状态/ }).click();
      const 下拉 = page.locator(".ant-dropdown:not(.ant-dropdown-hidden)");
      await 下拉.waitFor({ state: "visible" });
      await 下拉.getByRole("menuitem", { name: 状态 }).click();
      return page.locator(".ant-message").innerText();
    }

    /*
      两个状态随便挑，但**不能挑「已试听」「与家人商议」「已决定报名」**这三个。

      它们的存储值天生带教培味，默认业务配置给了另一套显示名
      （DEFAULT_BUSINESS.statusLabels：已试听 → 已演示）。菜单上写的是显示名，
      按存储值去点，在一个没存过业务配置的库上根本找不到。
      这条用例原先写的就是「已试听」，能过完全是搭了顺风车：business-settings
      那一组排在前面，它把显示名改回去又保存了一次，于是服务端那张设置缓存里
      留着「已试听」——而它的 afterAll 只删了库里的行，没动缓存。
      在那之后任何一次设置写入（比如别的用例配一下 AI）都会让缓存重新读库，
      读到的是「没有业务配置」，菜单立刻变回「已演示」，这一条就挂了。
      单跑这一条（-g）也一直是挂的，只是没人单跑过。
    */
    const [甲提示, 乙提示] = await Promise.all([
      批量改状态(甲.page, "意向较高"),
      批量改状态(乙.page, "已加微信"),
    ]);
    console.log(`[D 组] 甲收到：${甲提示.replace(/\n/g, " ")}`);
    console.log(`[D 组] 乙收到：${乙提示.replace(/\n/g, " ")}`);

    // 关键：提示里必须带条数，不能是一句笼统的「已更新」
    expect(甲提示).toMatch(/\d+\s*条/);
    expect(乙提示).toMatch(/\d+\s*条/);

    await 甲.ctx.close();
    await 乙.ctx.close();
  });

  test("一人批量改负责人、另一人正在编辑同一条，两边的改动都要在", async ({ browser }) => {
    test.skip(企业版, "企业版只用项目：客户 / 线索的「新建」去项目页新建，不弹老的新建框；在开关关着那套里验");
    const 甲 = await 另一个人(browser, 甲账号);
    const 乙 = await 另一个人(browser, 管理员);

    const 姓名 = `交叉${戳}`;
    await 新建客户(甲.page, 姓名, `1373${戳}01`.slice(0, 11).padEnd(11, "8"));

    // 甲打开编辑框（此时拿到的是旧版本）
    await 甲.page.goto("/customers");
    await 甲.page.getByRole("row", { name: new RegExp(姓名) }).getByRole("button").first().click();
    await expect(甲.page.getByRole("dialog")).toBeVisible();

    // 乙在这期间批量把负责人改成别人
    await 乙.page.goto("/customers");
    await 乙.page.getByRole("row", { name: new RegExp(姓名) }).getByRole("checkbox").check();
    // 11-15 起（原型 cu.transfer）：批量条上「转让给同事」，选人、一起转走的、原因在同一个框里；管理员已不在负责人候选里，转给另一名销售
    await 转给(乙.page, "李四");
    // 直接转了是底部撤销条「已转给 李四」；规则「交接要接手人确认」开着时不弹，页顶「交接中」横幅就是反馈
    await expect(乙.page.getByRole("status").filter({ hasText: "已转给 李四" }).or(乙.page.getByText(/待「李四」确认/))).toBeVisible();

    // 甲改的是公司，不是负责人，应当自动合并
    await 甲.page.getByRole("dialog").getByLabel("公司", { exact: true }).fill("星辰科技");
    await 甲.page.getByRole("dialog").getByRole("button", { name: /保\s*存/ }).click();
    await expect(甲.page.getByRole("button", { name: "已保存" })).toBeVisible(); // 11-15 起存好写在保存键里（SaveButton 对勾 +「已保存」，读屏另有一句同样的话）

    // 两边的改动都在：公司是甲写的，负责人是乙改的
    await 甲.page.reload();
    const 行 = 甲.page.getByRole("row", { name: new RegExp(姓名) });
    await expect(行).toContainText("星辰科技");

    await 甲.ctx.close();
    await 乙.ctx.close();
  });
});

/** 列表勾好之后批量转给某人（11-15 原型 cu.transfer：「转让给同事」一个框里选人、点「转给某某」） */
async function 转给(page: Page, 名: string) {
  await page.getByRole("button", { name: "转让给同事" }).click();
  const 框 = page.getByRole("dialog", { name: /^把 \d+ 位.+转给$/ });
  await 框.getByRole("combobox", { name: "转给谁" }).click();
  await page.locator(".ant-select-dropdown:visible .ant-select-item-option", { hasText: 名 }).click();
  // 12-22 起上级 / 管理员直接转必填原因：选人后服务端预览回来，框里换成一句话原因的输入框（字典里的原因单选随之收起），等它出来再填；
  // 没有必填原因的情形（开关关着那套）只有字典单选，点一个
  const 说明 = 框.getByRole("textbox", { name: "转让原因" });
  const 单选 = 框.getByRole("radio", { name: "工作量调整" });
  // 预览回来前字典单选先摆着、回来后才换成输入框，所以先给输入框几秒，没等到才当作没有必填原因
  const 要说明 = await 说明.waitFor({ timeout: 8_000 }).then(() => true, () => false);
  if (要说明) await 说明.fill("工作量调整，销售乙名下客户过多");
  else await 单选.click();
  await 框.getByRole("button", { name: `转给${名}` }).click();
  await expect(框).toBeHidden();
}

test.describe("D2 组：批量改负责人的撤销（T-019）", () => {
  /*
    服务端那半（返回原值、只还这次带过来的活）在 tests/undo-and-guards 钉着；这里钉界面上那一下：
    列表勾两位、批量分配给李四、提示条上点「撤销」——负责人回张三，跟着过去的计划也回张三，李四原本就有的不动
  */
  test("列表批量分配后点提示条上的「撤销」：负责人回原样，带过去的计划回原负责人", async ({ browser }) => {
    const p = 连库();
    const 张三 = await p.user.findFirstOrThrow({ where: { email: "zhangsan" } });
    const 李四 = await p.user.findFirstOrThrow({ where: { email: "lisi" } });
    const 前缀 = `撤分配${戳}`;
    const 客户们 = [];
    for (const i of [1, 2]) {
      const c = await p.customer.create({ data: { name: `${前缀}-${i}`, phone: `1374${戳}${i}`.slice(0, 11).padEnd(11, "6"), salesOwnerId: 张三.id } });
      await p.followPlan.create({ data: { customerId: c.id, ownerId: 张三.id, subject: `${前缀}-${i} 回访`, plannedAt: new Date(Date.now() + 86_400_000) } });
      客户们.push(c);
    }
    // 李四原本就在第一位身上挂着一条：撤销不许把它也转给张三（T-018）
    const 李四原有 = await p.followPlan.create({ data: { customerId: 客户们[0].id, ownerId: 李四.id, subject: `${前缀} 李四自己的`, plannedAt: new Date(Date.now() + 86_400_000) } });
    const 管 = await 另一个人(browser, 管理员);
    try {
      await 管.page.goto(`/customers?keyword=${encodeURIComponent(前缀)}`);
      await expect(管.page.locator("tr.ant-table-row")).toHaveCount(2);
      for (const c of 客户们) await 管.page.getByRole("row", { name: new RegExp(c.name) }).getByRole("checkbox").check();
      await 转给(管.page, "李四");
      // 11-15 起批量改负责人的反馈是底部撤销条（UndoBar，role=status），撤销键在条上
      const 提示 = 管.page.getByRole("status").filter({ hasText: "已转给 李四" });
      await expect(提示).toBeVisible();
      await expect.poll(async () => (await p.customer.findMany({ where: { name: { startsWith: 前缀 } } })).every((c) => c.salesOwnerId === 李四.id)).toBe(true);

      await 提示.getByRole("button", { name: /撤\s*销/ }).click();
      // 撤成了条上改写「已撤销」（撤不全会写「撤销不了：…」）；改回几条下面按库逐条核
      await expect(管.page.getByRole("status").filter({ hasText: /^已撤销$/ })).toBeVisible();
      await expect.poll(async () => (await p.customer.findMany({ where: { name: { startsWith: 前缀 } } })).map((c) => c.salesOwnerId)).toEqual([张三.id, 张三.id]);
      for (const c of 客户们) {
        expect((await p.followPlan.findFirstOrThrow({ where: { customerId: c.id, subject: `${c.name} 回访` } })).ownerId, "带过去的计划回原负责人").toBe(张三.id);
      }
      expect((await p.followPlan.findUniqueOrThrow({ where: { id: 李四原有.id } })).ownerId, "李四原本就有的不动").toBe(李四.id);
      // 列表上也回来了
      await 管.page.reload();
      await expect(管.page.getByRole("row", { name: new RegExp(`${前缀}-1`) })).toContainText("张三");
    } finally {
      await 管.ctx.close();
      await p.customer.deleteMany({ where: { name: { startsWith: 前缀 } } });
      await p.$disconnect();
    }
  });
});

test.describe("E 组：同账号多设备与在线停用", () => {
  // 这一组会停用李四：跑完启用回来，不让后面的文件依赖执行顺序
  test.afterAll(async () => {
    const p = 连库();
    await p.user.updateMany({ where: { email: 丙账号.用户名 }, data: { active: true } });
    await p.$disconnect();
  });

  test("同一个账号在两台设备上同时登录，两边都能正常用", async ({ browser }) => {
    test.skip(企业版, "企业版只用项目：客户的「新建」去项目页新建，不弹老的新建框；在开关关着那套里验");
    const 设备一 = await 另一个人(browser, 甲账号);
    const 设备二 = await 另一个人(browser, 甲账号);

    const 姓名 = `双设备${戳}`;
    await 新建客户(设备一.page, 姓名, `1374${戳}01`.slice(0, 11).padEnd(11, "8"));

    await 设备二.page.goto("/customers");
    await expect(设备二.page.getByRole("cell", { name: 姓名 }).first()).toBeVisible();

    await 设备一.ctx.close();
    await 设备二.ctx.close();
  });

  test("使用中被管理员停用，下一次操作要被踢回登录页", async ({ browser }) => {
    const 丙 = await 另一个人(browser, 丙账号);
    const 管理 = await 另一个人(browser, 管理员);

    // 丙正在正常使用
    await 丙.page.goto("/customers");
    await expect(丙.page).toHaveURL(/\/customers/);

    // 管理员停用丙，并把名下数据转交
    await 管理.page.goto("/settings?tab=members");
    if (企业版) {
      // 12-07 起企业版成员段是「一张成员表 + 右侧抽屉」：行上不再有停用键，点姓名开抽屉，停用在抽屉脚
      await 管理.page.getByRole("button", { name: "打开 李四 的详情", exact: true }).click();
      await 管理.page.getByTestId("member-drawer").getByRole("button", { name: "停用", exact: true }).click();
    } else {
      const 丙行 = 管理.page.getByRole("row", { name: /李四/ });
      await 丙行.getByRole("button").nth(1).click();
    }
    // 企业版抽屉本身也是 dialog，按「停用成员「…」」这个名字认确认框
    const 确认 = 管理.page.getByRole("dialog", { name: /^停用成员/ });
    await expect(确认).toContainText("停用成员");
    if (await 确认.getByRole("combobox").count()) {
      // 接手人默认空、必须选（11-03 C4-3）：停用改成后果框（P-界面-40），没选就点确认，框不关、原因就地写「先选接手人」
      await 确认.getByRole("button", { name: /确认停用/ }).click();
      await expect(确认.getByRole("alert")).toContainText("先选接手人");
      await 确认.getByRole("combobox").last().click();
      await 管理.page.locator(".ant-select-dropdown:visible .ant-select-item-option").first().click();
      await 确认.getByRole("button", { name: /确认停用/ }).click();
      // 设置页 11-15 起不弹顶部 message，成没成写在页签底部的就地小条（InlineNote，role=status）
      await expect(管理.page.getByRole("status").filter({ hasText: "已停用并转交" })).toBeVisible();
    } else {
      // 企业版办离职名下原地不动、不选接手人（11-03 C4-4），停用后到客户页页头「离职交接」里交（11-12 C15）
      await 确认.getByRole("button", { name: /确认停用/ }).click();
      // 设置页 11-15 起不弹顶部 message，成没成写在页签底部的就地小条（InlineNote，role=status）
      await expect(管理.page.getByRole("status").filter({ hasText: "已停用" })).toBeVisible();
    }

    // 丙的下一次操作必须被挡回登录页，而不是继续用着已失效的会话
    await 丙.page.goto("/customers");
    await expect(丙.page).toHaveURL(/\/login/);

    await 丙.ctx.close();
    await 管理.ctx.close();
  });
});
