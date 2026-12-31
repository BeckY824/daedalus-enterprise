import { test, expect, type Locator, type Page } from "@playwright/test";
import { PrismaClient } from "../src/generated/prisma";
import { ENT_DB, 账号, 读种子, type 种子 } from "./global-setup";

/**
 * 企业版主流程：主套在 CRM_ENTERPRISE=1 下重跑的是桌面端 / 团队版的回归，这里补只有企业版才有的。
 * 人和数据见 global-setup.ts；公海那条会改归属，放最后、整套串行。
 * 不重试：串行套重试是从头再跑一遍，数据却不重置（线索甲已经分出去了），只会在别处再红一次，把真正的错盖住。
 */
test.describe.configure({ mode: "serial", retries: 0 });

let 种: 种子;
let db: PrismaClient;

test.beforeAll(() => {
  种 = 读种子();
  db = new PrismaClient<import("../src/generated/prisma").Prisma.PrismaClientOptions>({ datasources: { db: { url: `file:${ENT_DB}` } } });
});
test.afterAll(async () => {
  await db?.$disconnect();
});

async function 登录(page: Page, 谁: keyof typeof 账号) {
  await page.goto("/login");
  await page.getByPlaceholder("用户名").fill(账号[谁]);
  await page.getByPlaceholder("登录密码").fill(种.密码);
  await page.getByRole("button", { name: /登\s*录/ }).click();
  await page.waitForURL(/\/dashboard/);
}

test("四类账号都能登录：老板、销售管理、销售、市场", async ({ page }) => {
  for (const 谁 of ["老板", "经理", "销售1", "市场"] as const) {
    await page.context().clearCookies();
    await 登录(page, 谁);
    await expect(page.getByRole("main")).toBeVisible();
  }
});

test("企业版没有注册、条款、手机伴侣：/signup /terms 回登录页，/m 回首页", async ({ page }) => {
  await page.goto("/signup");
  await expect(page).toHaveURL(/\/login$/);
  await page.goto("/terms");
  await expect(page).toHaveURL(/\/login$/);
  await 登录(page, "老板");
  await page.goto("/m");
  await expect(page).toHaveURL(/\/dashboard$/);
});

test("导入导出：老板列表上有，销售没有；销售直接调上传接口回 403", async ({ page }) => {
  await 登录(page, "老板");
  await page.goto("/customers");
  const 页头 = page.getByRole("main").locator(".page-head");
  await expect(页头.getByRole("button", { name: /导\s*入/ })).toBeVisible();
  await expect(页头.getByRole("button", { name: /导\s*出/ })).toBeVisible();

  await page.context().clearCookies();
  await 登录(page, "销售1");
  await page.goto("/customers");
  await expect(页头).toBeVisible();
  await expect(页头.getByRole("button", { name: /导\s*入/ })).toHaveCount(0);
  await expect(页头.getByRole("button", { name: /导\s*出/ })).toHaveCount(0);

  const r = await page.request.post("/api/enterprise-import/upload", {
    multipart: { file: { name: "客户.csv", mimeType: "text/csv", buffer: Buffer.from("客户姓名\n张三\n") } },
  });
  expect(r.status()).toBe(403);
  expect((await r.json()).error).toContain("只有总管理能做企业版导入");
});

test("设置：老板有企业版导入和组织架构；销售只剩个人几栏（D3-1），看不到成员与部门、项目与公海、业务与 AI、数据与记录这几组", async ({ page }) => {
  await 登录(page, "老板");
  await page.goto("/settings");
  const 目录 = () => page.locator("main .set-nav-i b").allInnerTexts();
  await page.waitForSelector("main .set-nav-i");
  // 12-07 起设置页一组一页：左栏先列「组」（成员与部门 / 项目与公海 / 业务与 AI / 数据与记录…），组内的段只在选中那一组时才列
  const 组们 = ["成员与部门", "项目与公海", "业务与 AI", "数据与记录"];
  expect(await 目录()).toEqual(expect.arrayContaining(组们));
  // 组织架构、企业版导入改分了段（T-1089）：旧地址 ?tab= 照旧能落到正文的新段
  for (const [旧, 段] of [["org", "members"], ["enterprise", "imports"]]) {
    await page.goto(`/settings?tab=${旧}`);
    await expect(page.getByRole("main").locator(`section#${段}`)).toBeVisible();
  }
  await page.goto("/settings");
  await page.waitForSelector("main .set-nav-i");

  await page.context().clearCookies();
  await 登录(page, "销售1");
  await page.goto("/settings");
  await page.waitForSelector("main .set-nav-i");
  const 销售看到 = await 目录();
  expect(销售看到).toContain("个人资料");
  for (const 不该有 of [...组们, "组织架构", "企业版导入", "业务配置", "AI 与录音点评"]) expect(销售看到).not.toContain(不该有);
  // 直开别人的段也不该给：正文里没有这一段
  await page.goto("/settings?tab=org");
  await page.waitForSelector("main .set-nav-i");
  await expect(page.getByRole("main").locator("section#org, section#members, section#visibility")).toHaveCount(0);
});

test("设置 → 组织架构：飞书没填凭据时，「立即同步」灰着，「飞书连接」摆着等填", async ({ page }) => {
  await 登录(page, "老板");
  await page.goto("/settings?tab=feishu");
  const 飞书 = page.getByRole("main").getByTestId("org-sync-feishu");
  // T-1100 起「凭据没填」挂在这一段的段头右侧，带上是哪一家
  await expect(page.getByRole("main").locator('[data-seg-head="feishu"]').getByText("飞书凭据没填", { exact: true })).toBeVisible();
  await expect(飞书.getByRole("button", { name: "立即同步" })).toBeDisabled();
  await expect(飞书.getByText("飞书连接", { exact: true })).toBeVisible();
  await expect(飞书.getByTestId("feishu-test")).toBeEnabled();
});

/** 11-12 客户详情合并第 2 批：项目详情住在客户详情的项目区里，/projects/<id> 跳到 /customers/<客户>?project=<id>、停在这个项目的页签上 */
async function 停在项目页签(page: Page, 客户: string, 项目: string, 名: string) {
  await page.waitForURL((u) => u.pathname === `/customers/${客户}` && u.searchParams.get("project") === 项目);
  // 11-12 第 3 批起项目切换在进程卡卡头：多项目是选中的胶囊（.cd-pj-pill[aria-selected]），只有一个项目也是一颗胶囊
  await expect(page.getByRole("main").locator(`.rec-zone[data-project="${项目}"]`).locator('.cd-pj-pill[aria-selected="true"] .cd-pj-nm').first()).toContainText(名);
}

test("客户详情、项目详情都能打开（项目详情跳到客户详情的项目区）", async ({ page }) => {
  await 登录(page, "老板");
  await page.goto(`/customers/${种.客户}`);
  await expect(page.getByRole("main").getByText("公海客户甲").first()).toBeVisible();
  await page.goto(`/projects/${种.项目2}`);
  await 停在项目页签(page, 种.客户, 种.项目2, "同客户项目二");
});

// 按组织看客户（org_scope）：单测钉的是算范围，这条钉列表页、详情页真的按范围取数。放在会改归属的几条前面
test("可见范围：销售乙看不到销售甲的客户（列表没有、详情找不到），公海照看；经理看得到下属的；老板全看", async ({ page }) => {
  const 正文 = page.getByRole("main");
  await 登录(page, "销售2");
  await page.goto("/customers?pool=1");
  await expect(正文.getByText("公海客户甲").first()).toBeVisible();
  await page.goto("/customers");
  await expect(正文.locator(".page-head")).toBeVisible();
  await expect(正文.getByText("销售甲的客户")).toHaveCount(0);
  await page.goto(`/customers/${种.自己客户}`);
  await expect(正文.getByText("没有找到这条记录")).toBeVisible();
  await expect(正文.getByText("销售甲的客户")).toHaveCount(0);

  for (const 谁 of ["经理", "老板"] as const) {
    await page.context().clearCookies();
    await 登录(page, 谁);
    await page.goto("/customers");
    await expect(正文.getByText("销售甲的客户").first()).toBeVisible();
    if (谁 === "老板") await expect(正文.getByText("市场的客户").first()).toBeVisible();
    await page.goto(`/customers/${种.自己客户}`);
    await expect(正文.getByText("销售甲的客户").first()).toBeVisible();
  }
});

/** 点开 aria-label 是 框名 的下拉，选标题是 项 的那一项（antd 的选项带 title） */
// 下拉还在展开动画里时点中的项可能落不上值（CI 上见过：点了「看不到」，框里还是「能改」，保存一直灰着），
// 所以点完要看框里真显示了这一项，没落上就整段重来；多选框已经选上的不再点，免得又点掉
async function 选(page: Page, 框名: string, 项: string) {
  const 框 = page.getByRole("main").getByRole("combobox", { name: 框名 });
  // has 里的定位是相对 .ant-select 往里找的，不能再从 main 起头
  const 选上了 = page.locator(".ant-select", { has: page.getByRole("combobox", { name: 框名 }) })
    .locator(`[title="${项}"]:not(.ant-select-item)`);
  const 那项 = page.locator(`.ant-select-dropdown:visible .ant-select-item-option[title="${项}"]`);
  // 多选框点完、保存回来之前框里的标签可能一闪没了（CI 上见过：重来时又点了一次，把刚选上的点掉）：下拉里这项已选中就只等不点
  const 那项已选 = page.locator(`.ant-select-dropdown:visible .ant-select-item-option-selected[title="${项}"]`);
  await expect(async () => {
    if (await 选上了.count()) return;
    if (await 那项已选.count()) { await expect(选上了.first()).toBeVisible({ timeout: 5_000 }); return; }
    if (!(await 那项.isVisible())) await 框.click();
    await expect(那项).toBeVisible({ timeout: 2_000 });
    await 那项.click();
    await expect(选上了.first()).toBeVisible({ timeout: 5_000 });
  }).toPass();
}
/**
 * 成没成的那句话：11-15 改版后有三种落点——还没改的页照旧顶部 message；设置各页签写在页签底部的就地小条（InlineNote，role=status / 出错 role=alert）；
 * 做了能撤的（领取、退回……）是底部撤销条（UndoBar，role=status）。认的是「这句话出现在给人看的反馈里」，不认它浮在哪
 */
const 提示 = (page: Page, 字: string | RegExp) =>
  page.locator(".ant-message-notice").or(page.getByRole("status")).or(page.getByRole("alert")).filter({ hasText: 字 });

// A7（11-01 权限只认业务角色）：分配线索 = 市场管理、销售管理、总管理
test("线索分配：老板、销售管理、市场管理有「分配」，销售没有；市场把线索甲分给销售乙", async ({ page }) => {
  const 正文 = page.getByRole("main");
  const 分配 = (名: string) => 正文.getByRole("button", { name: `分配 ${名}`, exact: true });
  // 经理只看得到手填了直属上级是他的人的线索（11-03 C10-1），市场建的线索甲他看不到，验他下属销售甲的线索乙
  // 1214A p1：已经分给销售的行，能转让的人（直属上级）去项目详情转让，行上不再摆「分配」；还没分到销售手里的照旧有
  await 登录(page, "老板");
  await page.goto("/leads");
  await expect(分配("线索甲")).toBeVisible();
  await page.context().clearCookies();
  await 登录(page, "经理");
  await page.goto("/leads");
  await expect(正文.getByText("线索乙").first()).toBeVisible();
  await expect(分配("同客户项目二")).toBeVisible();
  await expect(正文.getByRole("button", { name: /^(分配|改派|自动分配) 线索乙$/ })).toHaveCount(0);

  await page.context().clearCookies();
  await 登录(page, "销售1");
  await page.goto("/leads");
  await expect(正文.locator(".page-head")).toBeVisible();
  await expect(正文.getByText("线索乙").first()).toBeVisible();
  await expect(正文.getByRole("button", { name: /^分配 / })).toHaveCount(0);

  await page.context().clearCookies();
  await 登录(page, "市场");
  await page.goto("/leads");
  await 分配("线索甲").click();
  const 弹窗 = page.getByRole("dialog", { name: "分配「线索甲」" });
  // 弹窗开完才重置表单、取候选人，太早点开的下拉会被收回去：没展开就再点
  const 接手人 = 弹窗.getByRole("combobox", { name: /接手人/ });
  const 那项 = page.locator(`.ant-select-dropdown:visible .ant-select-item-option`, { hasText: 种.名字.销售2 });
  await expect(async () => {
    await 接手人.click();
    await expect(那项).toBeVisible({ timeout: 2_000 });
  }).toPass();
  await 那项.click();
  // 11-15 起确认键直接写「分给 某某」（原型 pr.assign），分成了不弹顶部提示：弹窗收起、结果写回那一行「已分给 某某 ✓」
  await 弹窗.getByRole("button", { name: `分给 ${种.名字.销售2}`, exact: true }).click();
  await expect(弹窗).toBeHidden();
  // 结果签里的 ✓ 是图标，不是字
  await expect(正文.locator(".assign-done")).toHaveText(`已分给 ${种.名字.销售2}`);
  await expect(正文.locator(".assign-done svg")).toBeVisible();

  const 销售2 = await db.user.findFirstOrThrow({ where: { email: 账号.销售2 } });
  expect((await db.project.findFirstOrThrow({ where: { name: "线索甲" } })).ownerId).toBe(销售2.id);
});

test("多角色：老板给销售甲加上市场管理，他就能分配线索；去掉又没了", async ({ page }) => {
  const 正文 = page.getByRole("main");
  const 销售1 = await db.user.findFirstOrThrow({ where: { email: 账号.销售1 } });
  const 角色 = async () => (await db.entMember.findUniqueOrThrow({ where: { userId: 销售1.id } })).bizRole;
  const 看分配 = async (有: boolean) => {
    await page.context().clearCookies();
    await 登录(page, "销售1");
    await page.goto("/leads");
    await expect(正文.getByText("线索乙").first()).toBeVisible();
    // 1214A p1：线索乙是他自己名下的（能转让），行上不摆；看待分配的那条：能分的人才有「分配」「自动分配」
    const 键 = 正文.getByRole("button", { name: "分配 待分配线索丙", exact: true });
    if (有) await expect(键).toBeVisible();
    await expect(正文.getByRole("button", { name: /^(分配|改派|自动分配) / })).toHaveCount(有 ? 2 : 0);
  };

  // 还没分出去的线索（他建的、先占着负责人一格）：只是销售时没有键，加上市场管理就能分
  const 丙客户 = await db.customer.create({ data: { name: "待分配客户丙", phone: "", salesOwnerId: 销售1.id } });
  const 丙 = await db.project.create({ data: { name: "待分配线索丙", customerId: 丙客户.id, ownerId: 销售1.id, creatorId: 销售1.id, awaitAssignAt: 丙客户.createdAt } });

  await 登录(page, "老板");
  // 单 3 起角色在「团队成员」段的右侧抽屉里改：点成员行 → 抽屉 [data-testid=member-drawer] → 角色框 aria-label「{名} 的角色」→ 保存 [data-set-id=member.drawer.save]
  // 抽屉是 antd Drawer，挂在 body 下、不在 main 里，所以不用上面的 选（它只找 main 里的框），直接在抽屉里点
  const 开抽屉 = async () => {
    await page.goto("/settings?tab=members");
    await 正文.locator(".member-table tr.ant-table-row", { hasText: 种.名字.销售1 }).locator("td").nth(2).click();
    return page.getByTestId("member-drawer");
  };
  const 抽屉保存 = async (抽屉: Locator) => {
    await 抽屉.locator('[data-set-id="member.drawer.save"]').click();
    await expect(抽屉).toBeHidden();
  };
  let 抽屉 = await 开抽屉();
  await 抽屉.getByRole("combobox", { name: `${种.名字.销售1} 的角色` }).click();
  await page.locator(".ant-select-dropdown:visible .ant-select-item-option[title=\"市场管理\"]").click();
  await 抽屉保存(抽屉);
  await expect.poll(角色).toBe("sales,marketing_mgr");
  await 看分配(true);

  await page.context().clearCookies();
  await 登录(page, "老板");
  抽屉 = await 开抽屉();
  // 抽屉刚滑出来时点叉可能没落上（光标进了框、标签还在）：没去掉就再点
  const 市场标签 = 抽屉.locator(".ant-select-selection-item", { hasText: "市场管理" });
  await expect(async () => {
    if (await 市场标签.count()) await 市场标签.locator(".ant-select-selection-item-remove").click({ timeout: 2_000 });
    await expect(市场标签).toHaveCount(0, { timeout: 2_000 });
  }).toPass();
  await 抽屉保存(抽屉);
  await expect.poll(角色).toBe("sales");
  await 看分配(false);
  // 后面的用例按「销售甲名下有什么」点，这条用完就收
  await db.project.delete({ where: { id: 丙.id } });
  await db.customer.delete({ where: { id: 丙客户.id } });
});

test("字段权限：销售的备注只能看就改不了；电话看不到就打码，改别的照样能存；老板不受限", async ({ page }) => {
  const 正文 = page.getByRole("main");
  const 存表 = async () => {
    await page.getByTestId("set-savebar-save").click();
    // 原型 g.save：成没成显示在保存键里（SaveButton ✓ 已保存），不再弹一句「字段权限已保存」
    await expect(page.getByTestId("set-savebar-save")).toHaveAttribute("data-state", "成了");
  };
  const 编辑 = async () => {
    await page.goto("/customers");
    // 行上的编辑、删除收进「⋯」（交互规则 D，10-30）
    const 更多 = 正文.getByRole("button", { name: "更多操作 销售甲的客户", exact: true });
    // 服务端出的 HTML 里按钮就在；React 接管（挂上 onClick）之前点下去会落空、菜单不出来（PR #273 CI：客户页这一包变大后 dev 下接管变慢）。
    // 等按钮身上有了 React 的属性再点，同 e2e/shell-pane.spec.ts
    await expect.poll(() => 更多.evaluate((el) => Object.keys(el).some((k) => k.startsWith("__reactProps"))), { message: "「⋯」一直没被 React 接管" }).toBe(true);
    await 更多.click();
    await page.getByRole("menuitem", { name: "编辑", exact: true }).click();
    return page.getByRole("dialog", { name: "编辑客户" });
  };
  const 换人 = async (谁: keyof typeof 账号) => {
    await page.context().clearCookies();
    await 登录(page, 谁);
  };

  await 登录(page, "老板");
  await page.goto("/settings?tab=visibility");
  await 选(page, "销售成员 对「备注」", "只能看");
  await 存表();

  await 换人("销售1");
  let 框 = await 编辑();
  await 框.getByLabel("备注").fill("销售改的备注");
  await 框.getByRole("button", { name: /保\s*存/ }).click();
  await expect(提示(page, "你的角色不能改「备注」")).toBeVisible();
  expect((await db.customer.findUniqueOrThrow({ where: { id: 种.自己客户 } })).remark).toBe("原备注");

  await 换人("老板");
  await page.goto("/settings?tab=visibility");
  await 选(page, "销售成员 对「电话 / WhatsApp」", "看不到");
  await 存表();
  await page.goto(`/customers/${种.自己客户}`);
  await expect(正文.getByText("13900000002").first()).toBeVisible();

  await 换人("销售1");
  await page.goto(`/customers/${种.自己客户}`);
  await expect(正文.getByText("139****0002").first()).toBeVisible();
  await expect(正文.getByText("13900000002")).toHaveCount(0);
  // 只改姓名也得存得下，号码不能被打码串覆盖（E-260 编辑框里没有客户电话这格了）
  框 = await 编辑();
  await 框.getByLabel("客户全称").fill("销售甲的客户改名"); // 企业版客户是单位，这格叫「客户全称」
  await 框.getByRole("button", { name: /保\s*存/ }).click();
  await expect(框).toBeHidden();
  const 改后 = await db.customer.findUniqueOrThrow({ where: { id: 种.自己客户 } });
  expect(改后.name).toBe("销售甲的客户改名");
  // E-260 号在主要联系人上：客户电话那格仍空，主联系人的号没被打码串覆盖
  expect(改后.phone).toBe("");
  expect((await db.contact.findFirstOrThrow({ where: { customerId: 种.自己客户, isPrimary: true } })).phone).toBe("13900000002");
});

// 负责人本人转自己的客户 = 申请移交（P-转-16，不看「交接要确认」开关；系统管理员、上级转的直接转）：先挂起，接手人接受了才换人，项目跟着走。放在字段权限后面（那条要销售甲还管着这位客户）
test("申请移交：销售甲把自己的客户转给销售乙，先由直属上级审核；接受前还归销售甲、销售乙看不到；销售乙接受后客户和项目都归他", async ({ page }) => {
  const 正文 = page.getByRole("main");
  const 归谁 = async () => (await db.customer.findUniqueOrThrow({ where: { id: 种.自己客户 } })).salesOwnerId;
  const [销售1, 销售2] = await Promise.all([账号.销售1, 账号.销售2].map((email) => db.user.findFirstOrThrow({ where: { email } })));

  await 登录(page, "销售1");
  await page.goto("/customers");
  await 正文.getByRole("row", { name: /销售甲的客户/ }).getByRole("checkbox").check();
  /*
    11-15 起（原型 cu.transfer）：批量条上的键写全「转让给同事」；选人、会一起转走的项目、什么时候生效、转让原因合成一个框，
    不再「下拉选人 → 一起转框 → 原因框」三层。负责人本人转自己的 = 申请移交：框里写明要对方接受才生效，
    发出后不弹提示，页顶「移交申请中」横幅就是反馈（可在那撤回）
  */
  await 正文.getByRole("button", { name: "转让给同事" }).click();
  const 转框 = page.getByRole("dialog", { name: "把 1 位客户转给" });
  await 转框.getByRole("combobox", { name: "转给谁" }).click();
  await page.locator(".ant-select-dropdown:visible .ant-select-item-option", { hasText: 种.名字.销售2 }).click();
  // 名下有项目（线索乙）：框里列出会一起转走的
  await expect(转框).toContainText("线索乙");
  await expect(转框).toContainText(`要「${种.名字.销售2}」点接受`);
  await 转框.getByRole("button", { name: `转给${种.名字.销售2}` }).click();
  await expect(转框).toBeHidden();
  // 12-07 起横幅只写一句摘要，明细收在「查看并处理」里：先展开，再认「移交申请中」标签和「待「xx」确认」（包 5 起「等」改「待」）
  await expect(正文.getByTestId("cu-handover-bar")).toBeVisible();
  await 正文.getByTestId("cu-handover-toggle").click();
  const 待对方行 = 正文.getByTestId("cu-handover-panel").getByTestId(/^cu-ho-row-/);
  await expect(待对方行.getByText("移交申请中", { exact: true })).toBeVisible();
  // 12-30 起（E-1747）销售转自己的先过直属上级：条上写等谁审核，通过之前接手人收不到
  await expect(待对方行.getByText(new RegExp(`等 ${种.名字.经理} 审核`))).toBeVisible();
  expect(await 归谁()).toBe(销售1.id);

  await page.context().clearCookies();
  await 登录(page, "销售2");
  await page.goto("/customers");
  await expect(正文.locator(".page-head")).toBeVisible();
  await expect(正文.getByTestId("cu-handover-bar")).toHaveCount(0);

  await page.context().clearCookies();
  await 登录(page, "经理");
  // 点消息进来的地址：交接条自己展开
  await page.goto("/customers?handover=review");
  const 待审行 = 正文.getByTestId("cu-handover-panel").getByTestId(/^cu-ho-row-/);
  await expect(待审行.getByText("等你审核", { exact: true })).toBeVisible();
  await 待审行.getByRole("button", { name: "通过" }).click();
  await expect.poll(async () => (await db.entHandover.findFirstOrThrow({ where: { fromUserId: 销售1.id }, orderBy: { createdAt: "desc" } })).status).toBe("待确认");
  expect(await 归谁()).toBe(销售1.id);

  await page.context().clearCookies();
  await 登录(page, "销售2");
  await page.goto("/customers");
  // 12-07 起横幅只写一句摘要，要处理的行收在「查看并处理」里；客户名折叠在「N 位客户」后面，点开才平铺
  await 正文.getByTestId("cu-handover-toggle").click();
  const 待确认 = 正文.getByTestId("cu-handover-panel").getByTestId(/^cu-ho-row-/);
  await expect(待确认.getByText("等你确认", { exact: true })).toBeVisible();
  // 包 5 起逐笔一行：「发起人」→ 你 + 「N 位客户」胶囊 + 「申请移交，你接受后才生效」（申请人、数量、移交三要素仍在）
  await expect(待确认).toContainText(new RegExp(`「${种.名字.销售1}」→ 你\\s*1 位客户[\\s\\S]*申请移交`));
  // 接手人确认前看得到接的是谁（客户名；前面的用例可能改过名，只认开头）
  await 待确认.getByTestId(/^cu-ho-names-/).click();
  await expect(待确认.getByTestId(/^cu-ho-namelist-/)).toContainText(/销售甲的客户/);
  await expect(正文.getByRole("row", { name: /销售甲的客户/ })).toHaveCount(0);
  // 11-15 起接受不再弹确认框（原型 cu.handover：确认后转过来什么写在横幅里先看清）；12-07 起接受完这一行留着写「已接受」、不再要点，这位进了自己的列表
  await 待确认.getByRole("button", { name: "接受" }).click();
  await expect(待确认.getByRole("status").filter({ hasText: "已接受" })).toBeVisible();
  await expect(待确认.getByRole("button", { name: "接受" })).toHaveCount(0);
  await expect(正文.getByRole("row", { name: /销售甲的客户/ })).toBeVisible();
  expect(await 归谁()).toBe(销售2.id);
  expect((await db.project.findFirstOrThrow({ where: { name: "线索乙" } })).ownerId).toBe(销售2.id);
});

test("手机（飞书里打开）：登录回到要去的页，首页有拍名片入口带相机，「+」里能选；认名片接口要登录", async ({ browser, baseURL }) => {
  const 手机 = await browser.newContext({
    baseURL,
    locale: "zh-CN",
    timezoneId: "Asia/Shanghai",
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Lark/7.20.0 LarkLocale/zh_CN",
  });
  try {
    expect((await 手机.request.get("/api/mobile/scan")).status()).toBe(401);
    const page = await 手机.newPage();
    const 报错: string[] = [];
    page.on("pageerror", (e) => 报错.push(e.message));
    await page.goto("/login?next=/projects");
    await page.getByPlaceholder("用户名").fill(账号.销售1);
    await page.getByPlaceholder("登录密码").fill(种.密码);
    await page.getByRole("button", { name: /登\s*录/ }).click();
    // 看路径，不看整串：登录页自己的网址 /login?next=/projects 也含 /projects
    // T-1214：/projects 并进客户页的「项目」视图
    await page.waitForURL((u) => u.pathname === "/customers" && u.searchParams.get("view") === "projects");
    await page.goto("/dashboard");
    await expect(page.locator('input[type="file"][capture="environment"]').first()).toBeAttached();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await page.getByRole("button", { name: "更多入口" }).click();
    // 背调总开关默认关（12-02 Z12）：关着菜单里不摆「背调」，只钉拍名片、查重
    for (const 项 of ["拍名片", "查重"]) await expect(page.getByText(项, { exact: true }).first()).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "背调" })).toHaveCount(0);
    expect((await page.request.get("/api/mobile/scan")).status()).toBe(200);
    expect(报错).toEqual([]);
  } finally {
    await 手机.close();
  }
});

test("项目公海：原负责人看不到公海里的项目；客户在公海里时别的销售不能单领项目（灰着），在公海领客户，项目、客户、同客户的另一个项目一起归他", async ({ page }) => {
  await 登录(page, "销售1");
  // 11-01 C-01：项目进了公海，历史负责人没有任何权限，详情找不到（pool-owner.ts 原负责人回避）
  await page.goto(`/projects/${种.项目1}`);
  const 正文 = page.getByRole("main");
  await expect(正文.getByText("没有找到这条记录")).toBeVisible();
  await expect(正文.getByText("公海项目一")).toHaveCount(0);

  await page.context().clearCookies();
  await 登录(page, "销售2");
  // 11-09 起线索公海的项目能单独领（M-公海-06）；但这位客户本身在客户公海里，项目不能单独领，要先去客户公海领客户（pool-rules.ts 拦客户公海里的项目）
  // 客户在公海、谁都看得到：项目详情跳到客户详情的项目区（11-12 第 2 批），项目的领取按钮在项目区第一行（页头那颗「领取」是领客户的）
  await page.goto(`/projects/${种.项目1}`);
  await 停在项目页签(page, 种.客户, 种.项目1, "公海项目一");
  await expect(正文.getByText("这个项目在线索公海里", { exact: true })).toBeVisible();
  await expect(正文.getByText("这位客户在客户公海里，项目不能单独领、分或转：请先到客户公海领取或分配这位客户", { exact: true })).toBeVisible();
  await expect(正文.getByText(/你是原负责人/)).toHaveCount(0);
  // 11-12 起项目的「领取」收进页头「项目操作 ▾」（11-21 教练点评改版 PR1 合进「更多操作 ▾」）：领不了时那一项灰着（aria-disabled）
  // 页上还有联系人、项目行自己的「…更多操作」钮，只认页头这颗
  await 正文.getByTestId("rec-more-ops").click();
  await expect(page.getByRole("menuitem", { name: /领\s*取/ })).toHaveAttribute("aria-disabled", "true");
  await page.keyboard.press("Escape");

  // 去公海领客户：客户在公海里，项目不另列一行；领客户即领项目
  await page.goto("/pool");
  await expect(正文.getByRole("button", { name: "领取 公海客户甲" })).toBeEnabled();
  // 客户行的「项目名称」里列着公海项目一，但没有单独的项目行（项目行才链到项目详情）
  await expect(正文.locator(`a[href="/projects/${种.项目1}"]`)).toHaveCount(0);
  await 正文.getByRole("button", { name: "领取 公海客户甲" }).click();
  // 「已领取」在底部撤销条里只停 6 秒就收（UndoBar），CI 上整页被 dev 编译 / 刷新卡住几秒时，等的那一下可能正好错过它（11-27 首跑红、rerun 绿）。
  // 所以点之前先在页面里挂个观察器，把撤销条出现过的文字记下来；断言等「行没了」这个落定信号，再查记下来的话（刷新不重载页面，观察器还在）
  await page.evaluate(() => {
    const w = window as unknown as { __撤销条见过?: string[] };
    w.__撤销条见过 = [];
    const 记 = () => document.querySelectorAll(".undo-bar .undo-t").forEach((el) => {
      const 字 = el.textContent ?? "";
      if (字 && !w.__撤销条见过!.includes(字)) w.__撤销条见过!.push(字);
    });
    new MutationObserver(记).observe(document.body, { childList: true, subtree: true, characterData: true });
  });
  // 11-15 起领取在行上原地确认（InlineConfirm），点「确认领取」才领
  await 正文.getByRole("button", { name: "确认领取" }).click();
  await expect(正文.getByRole("button", { name: "领取 公海客户甲" })).toHaveCount(0);
  await expect
    .poll(() => page.evaluate(() => ((window as unknown as { __撤销条见过?: string[] }).__撤销条见过 ?? []).join("|")))
    .toContain("已领取「公海客户甲」");
  await page.goto(`/projects/${种.项目1}`);
  await 停在项目页签(page, 种.客户, 种.项目1, "公海项目一");
  await expect(正文.getByText("这个项目在线索公海里")).toHaveCount(0);

  const 销售2 = await db.user.findFirstOrThrow({ where: { email: 账号.销售2 } });
  const [项目1, 项目2, 客户] = await Promise.all([
    db.project.findUniqueOrThrow({ where: { id: 种.项目1 } }),
    db.project.findUniqueOrThrow({ where: { id: 种.项目2 } }),
    db.customer.findUniqueOrThrow({ where: { id: 种.客户 } }),
  ]);
  expect(项目1.ownerId).toBe(销售2.id);
  expect(项目1.pooledAt).toBeNull();
  expect(项目2.ownerId).toBe(销售2.id);
  expect(客户.salesOwnerId).toBe(销售2.id);
});
