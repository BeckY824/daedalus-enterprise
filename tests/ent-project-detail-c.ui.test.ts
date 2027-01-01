/* 项目详情界面用例第 3 份（共 4 份）；桩、打包、打开页面见 helpers/project-detail-page.ts */
import { 进订单要签约日期话 } from "@/lib/project/sign-date";
import { 展开缺项 } from "./helpers/miss-open";
import { describe, expect, it } from "vitest";
import { type Page } from "playwright";
import { 固定钟, 钟日, 装页面, open, 编辑钮, 覆盖, 节点们, 头, 窗变量, 盖 } from "./helpers/project-detail-page";
import { 北京时刻 } from "./helpers/beijing-date";

装页面();

/*
  K5（设计语言 E2，29K⑥）：补填框外框下沿超屏 3–4px——上面那条量的是框里的卡（.ant-popover-container），外面那层 .pd-fill-pop
  （带给手机底部安全区的留白）和卡的阴影要一起在屏里。缺得多、框长到最高，几种手机高度和电脑宽都量
*/
it.each([[375, 623], [375, 667], [390, 844], [360, 640], [1024, 680], [1366, 680]])("K5 %i×%i：补填框外框（含外层留白）下沿不出屏", async (w, h) => {
  const { page, errors } = await open(true, w);
  try {
    await page.setViewportSize({ width: w, height: h });
    const 缺 = ["金额", "预计成交日期", "项目方案", "客户等级", "主联系人", "需求描述", "项目名称", "项目来源", "项目所在地", "项目级别", "项目标签", "合同已生效"];
    await page.evaluate((x) => (window as unknown as { __over: (x: unknown) => void }).__over(x), { phase: "商机", node: "方案敲定", 必填: { 配了: 缺, 还差: 缺 } });
    const 钮 = page.locator(".proj-stage-acts").getByRole("button", { name: "完成节点" });
    await 钮.scrollIntoViewIfNeeded();
    await 钮.click();
    await page.locator(".pd-fill-pop .pd-fill-pop-body").waitFor();
    await page.waitForTimeout(400);
    const m = await page.evaluate(() => {
      const 外 = document.querySelector(".pd-fill-pop")!.getBoundingClientRect();
      const 卡 = document.querySelector(".pd-fill-pop .ant-popover-container, .pd-fill-pop .ant-popover-inner")!.getBoundingClientRect();
      return { 外底: 外.bottom, 外顶: 外.top, 卡底: 卡.bottom, 屏高: window.innerHeight };
    });
    expect(m.外底, JSON.stringify(m)).toBeLessThanOrEqual(m.屏高);
    expect(m.外顶, JSON.stringify(m)).toBeGreaterThanOrEqual(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("dt.pay：删回款是后果框，写明哪一笔和删后的合计；取消不生效；服务端挡了原因留在框里", async () => {
  for (const w of [1024, 1366]) {
    const { page, errors } = await open(true, w);
    try {
      await 盖(page, { 回款们: [{ id: "r1", paidAt: 钟日(-17), currency: "USD", amount: 30000, createdAt: `${钟日(-17)}T00:00:00.000Z`, userName: "张敏" }, { id: "r2", paidAt: 钟日(-31), currency: "USD", amount: 20000, createdAt: `${钟日(-31)}T00:00:00.000Z`, userName: "张敏" }] });
      const 卡 = page.locator("#project-payments-fold, .ant-card").filter({ hasText: /回款（2）/ }).first();
      await 卡.waitFor();
      await 卡.getByRole("button", { name: /^删\s*除$/ }).first().click();
      const 框 = page.getByRole("dialog").filter({ hasText: "删掉这笔回款" });
      await 框.waitFor();
      expect(await 框.innerText()).toContain("30,000");
      expect(await 框.innerText()).toContain("找不回");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `宽 ${w}`).toBe(true);
      await 框.getByRole("button", { name: /^取\s*消$/ }).click();
      await 框.waitFor({ state: "hidden" });
      expect(await 窗变量(page, "__删回款")).toBe("[]");
      await page.evaluate(() => Reflect.set(window, "__删回款回", { ok: false, error: "金额字段锁着，改不了" }));
      await 卡.getByRole("button", { name: /^删\s*除$/ }).first().click();
      await 框.waitFor();
      await 框.getByRole("button", { name: /^删掉这笔回款$/ }).click();
      await expect.poll(() => 框.getByRole("alert").innerText()).toContain("金额字段锁着");
      expect(await 框.isVisible()).toBe(true);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

it("dt.fold：点过收起 / 展开才放高度过渡（首屏不动）；收着卡身不占高度；减弱动态直接到位", async () => {
  const { page, errors } = await open(true, 1280);
  try {
    const 壳 = page.locator(".proj-fold").filter({ has: page.locator(".proj-fold-btn") }).first();
    expect(await 壳.getAttribute("class")).not.toContain("fold-anim");
    await 壳.locator(".proj-fold-btn").click();
    expect(await 壳.getAttribute("class")).toContain("fold-anim");
    expect(await 壳.getAttribute("class")).toContain("is-closed");
    const 过渡 = await 壳.locator(":scope > .ant-card > .ant-card-body").evaluate((el) => getComputedStyle(el).transitionProperty);
    expect(过渡).toContain("height");
    await expect.poll(() => 壳.locator(":scope > .ant-card > .ant-card-body").evaluate((el) => el.getBoundingClientRect().height)).toBe(0);
    await page.emulateMedia({ reducedMotion: "reduce" });
    expect(await 壳.locator(":scope > .ant-card > .ant-card-body").evaluate((el) => getComputedStyle(el).transitionDuration.split(",").every((x) => parseFloat(x) < 0.02))).toBe(true);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("教练主题（11-17）：没关的钉在沟通卡身最上面、在沟通记录前；独立项目页卡头有「发起点评 ▾」（11-21 教练点评改版 PR1，原「发起主题」）；1024 / 1280 / 1366 卡头不横滚、按钮点得中", async () => {
  for (const w of [1024, 1280, 1366]) {
    const { page, errors } = await open(true, w);
    try {
      await page.evaluate(() => (window as unknown as { __主题: () => void }).__主题());
      await page.getByTestId("coach-topics").waitFor();
      // 主题块在沟通卡身里、排在第一条沟通前面
      const 序 = await page.locator("#project-follow-body").evaluate((body) => {
        const 主题 = body.querySelector("[data-testid=coach-topics]");
        const 沟通 = body.querySelector(".proj-follow-row");
        return { 在里面: !!主题, 在前: !!主题 && !!沟通 && !!(主题.compareDocumentPosition(沟通) & Node.DOCUMENT_POSITION_FOLLOWING) };
      });
      expect(序).toEqual({ 在里面: true, 在前: true });
      const 钮 = page.getByTestId("coach-topic-new");
      expect(await 钮.count()).toBe(1);
      expect((await 钮.innerText()).replace(/\s+/g, "")).toBe("发起点评");
      const 卡头 = await 钮.evaluate((el) => {
        const head = el.closest(".ant-card-head") as HTMLElement;
        const r = el.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return { 横滚: head.scrollWidth > head.clientWidth + 1, 点得中: !!hit && (hit === el || el.contains(hit)) };
      });
      expect([w, 卡头]).toEqual([w, { 横滚: false, 点得中: true }]);
      const 条 = await page.locator(".cth-item").evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
      expect([w, 条]).toEqual([w, true]);
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  }
});

/* 11-18 历史沟通分析回填的项目：项目卡多一行「数据来源」标签「历史分析」；正常建的不摆这一行。三种 Windows 宽度不横撑 */
it("数据来源：历史分析的项目摆标签、正常的不摆；1024 / 1280 / 1366 都不横撑", async () => {
  for (const width of [1024, 1280, 1366]) {
    const { page, errors } = await open(true, width, undefined, true);
    try {
      expect(await page.getByTestId("project-data-source-row").count()).toBe(0);
      await page.evaluate(() => (window as unknown as { __shell: (fab: boolean, x: object) => void }).__shell(false, { 数据来源: "历史分析" }));
      const 行 = page.getByTestId("project-data-source-row");
      await 行.waitFor();
      expect((await 行.innerText()).replace(/\s/g, "")).toBe("数据来源历史分析");
      const 量 = await 行.evaluate((el) => ({ 行宽: el.scrollWidth, 框宽: el.clientWidth, 页宽: document.documentElement.scrollWidth, 窗: window.innerWidth }));
      expect(量.行宽).toBeLessThanOrEqual(量.框宽);
      expect(量.页宽).toBeLessThanOrEqual(量.窗);
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  }
});

/* F-017（员工反馈）：销售点「完成节点」推不过线索验证，提示「还要填：需求（需求状态）」却找不到在哪填。
   口径（客户 11-19 第 31a 题）：节点推进关着时只有「线索验证」仍要填需求状态，其余节点不出补填提示 →
   提示只在下一步要越过线索验证时出、写明在「项目画像」选「需求状态」、带「去填」（收起的先展开再滚过去）；
   「前两节点要沟通」开着且线索验证上还没沟通（load.ts 线索验证缺沟通）才写「并在线索验证记一条沟通」 */
describe("F-017 推过线索验证的补填提示", () => {
  type 窗 = { __线索: (x: object, 能改?: boolean) => void; __滚到?: string[] };
  const 只差需求 = { phase: "线索", node: "线索验证", 有效沟通差: ["需求（需求状态）"] };
  const 开 = async (x: object, width = 1366, 能改 = true) => {
    const { page, errors } = await open(true, width);
    await page.evaluate(([x, 能改]) => (window as unknown as 窗).__线索(x as object, 能改 as boolean), [x, 能改] as const);
    await page.locator("#project-profile-fold").waitFor();
    return { page, errors };
  };
  const 提示 = (page: import("playwright").Page) => page.getByTestId("lead-gate-hint");
  const 灰因 = (page: import("playwright").Page) => page.locator(".proj-stage-why");

  it("停在线索验证、只差需求状态：写明在「项目画像」选，灰按钮的话也指位置；「去填」把收起的画像卡展开并滚过去", async () => {
    const { page, errors } = await 开(只差需求);
    try {
      // 设计语言 D4 · M6-a：合成一块「还差 N 项」+ 缺项小块（保留括号别名），点小块直接去填（原来一句话 +「去填」）
      await 展开缺项(page);
      expect(await 提示(page).locator(".proj-miss-t").innerText()).toBe("要推过线索验证还差 1 项");
      expect(await 提示(page).locator(".proj-miss-chip").allInnerTexts()).toEqual(["需求（需求状态）"]);
      expect(await 提示(page).locator(".proj-miss-help").innerText()).toBe("需求状态在「项目画像」里选；点一项直接去填；「暂无」「-」这类占位不算填了");
      expect(await 灰因(page).count()).toBe(0); // T-1127：这件事只在缺项块说一处
      expect(await page.locator(".proj-stage-acts button").first().isDisabled()).toBe(true);
      // 必填拦截记录（11-23）：灰按钮样子不变，点它 = 被拦一次（点击落到外层 span，交项目 id）
      await page.locator(".proj-stage-acts .proj-stage-tip").first().click();
      await expect.poll(() => page.evaluate(() => (window as unknown as { __被拦?: unknown[][] }).__被拦?.length ?? 0)).toBe(1);
      // 两处画像卡同一个落点：独立页右栏这张挂着 id
      expect(await page.locator(".proj-side #project-profile-fold").count()).toBe(1);
      // 先收起画像卡，再点「去填」：展开、滚到它（记下 scrollIntoView 滚的是谁）
      await page.locator("#project-profile-fold > .proj-fold-btn").click();
      await page.locator("#project-profile-fold.is-closed").waitFor();
      await page.evaluate(() => {
        const 原 = Element.prototype.scrollIntoView;
        Element.prototype.scrollIntoView = function (this: Element, o?: boolean | ScrollIntoViewOptions) { ((window as unknown as 窗).__滚到 ||= []).push(this.id); return 原.call(this, o); };
      });
      await 提示(page).getByRole("button", { name: "需求（需求状态）" }).click();
      await page.waitForFunction(() => !document.getElementById("project-profile-fold")!.classList.contains("is-closed"));
      await page.waitForFunction(() => ((window as unknown as 窗).__滚到 ?? []).includes("project-profile-fold"));
      await expect.poll(() => page.getByRole("combobox", { name: "需求状态" }).isVisible()).toBe(true);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });

  it("缺线索验证项：页上这件事只说一处（缺项块），灰按钮下不再重复，在哪填和要记沟通都在说明行里", async () => {
    const { page, errors } = await 开({ ...只差需求, 线索验证缺沟通: true });
    try {
      expect(await 灰因(page).count()).toBe(0);
      expect(await page.getByText("线索验证合格要先填好").count()).toBe(0);
      expect(await 提示(page).count()).toBe(1);
      await 展开缺项(page);
      expect(await 提示(page).locator(".proj-miss-help").innerText()).toBe("需求状态在「项目画像」里选；点一项直接去填；「暂无」「-」这类占位不算填了，并在「线索验证」记一条沟通");
      expect(await page.locator(".proj-stage-acts button").first().isDisabled()).toBe(true);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });

  it.each([1366, 390])("%ipx：下一步没填时间的「—」和其他空值同一个灰", async (w) => {
    const { page, errors } = await 开({ ...只差需求, nextStepText: null, nextStepAt: null, nextStepShow: null, 能改下一步时间: true }, w);
    try {
      const 钮 = page.getByRole("button", { name: "改下一步时间" });
      expect((await 钮.innerText()).trim()).toBe("—");
      const 空色 = await page.evaluate(() => { const s = document.createElement("span"); s.style.color = "var(--empty-fg)"; document.body.append(s); const c = getComputedStyle(s).color; s.remove(); return c; });
      expect(await 钮.evaluate(e => getComputedStyle(e.querySelector("span") ?? e).color)).toBe(空色);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });

  it("潜客培育（往下推到线索验证不拦）：不出补填提示，灰按钮也不提需求", async () => {
    const { page, errors } = await 开({ ...只差需求, node: "潜客培育" });
    try {
      expect(await 提示(page).count()).toBe(0);
      expect(await page.getByText("要推过线索验证").count()).toBe(0);
      expect(await 灰因(page).count()).toBe(0);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });

  it("「前两节点要沟通」开着、线索验证上还没沟通：提示和灰按钮都写「并在线索验证记一条沟通」；开关关着（不给这一项）不写", async () => {
    const 开着 = await 开({ ...只差需求, 线索验证缺沟通: true });
    try {
      await 展开缺项(开着.page);
      expect(await 提示(开着.page).locator(".proj-miss-help").innerText()).toBe("需求状态在「项目画像」里选；点一项直接去填；「暂无」「-」这类占位不算填了，并在「线索验证」记一条沟通");
      expect(await 灰因(开着.page).count()).toBe(0);
      expect(开着.errors).toEqual([]);
    } finally { await 开着.page.close(); }
    const 关着 = await 开(只差需求);
    try {
      expect(await 提示(关着.page).innerText()).not.toContain("沟通");
      expect(await 灰因(关着.page).count()).toBe(0);
    } finally { await 关着.page.close(); }
  });

  it("线索验证配了几项必填（含需求）：照列各项、补一句需求状态在哪选；看得到改不了的人不摆「去填」", async () => {
    const { page, errors } = await 开({ ...只差需求, 有效沟通差: ["所属联系人", "国家", "需求（需求状态）"] }, 1366, false);
    try {
      await 展开缺项(page);
      expect(await 提示(page).locator(".proj-miss-t").innerText()).toBe("要推过线索验证还差 3 项");
      expect(await 提示(page).locator(".proj-miss-chip").allInnerTexts()).toEqual(["所属联系人", "国家", "需求（需求状态）"]);
      expect(await 提示(page).locator(".proj-miss-help").innerText()).toBe("需求状态在「项目画像」里选；「暂无」「-」这类占位不算填了");
      // 改不了的人：小块只是字，不是按钮（框里只剩 12-25 新加的「收起」）
      expect(await 提示(page).locator("button.proj-miss-chip").count()).toBe(0);
      expect(await 提示(page).getByRole("button").allInnerTexts()).toEqual(["收起"]);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });

  it.each([1024, 1280, 1366, 390])("%ipx（Windows 三档 + 手机）超长项目名：提示折行不撑宽，缺项小块点得中", async (w) => {
    const { page, errors } = await 开({ ...只差需求, 线索验证缺沟通: true }, w);
    try {
      await 展开缺项(page);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      expect(await 提示(page).evaluate(e => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
      const 卡 = 提示(page).locator("xpath=ancestor::div[contains(@class,'ant-card')][1]");
      expect(await 卡.evaluate(e => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
      const 钮 = 提示(page).getByRole("button", { name: "需求（需求状态）" });
      await 钮.scrollIntoViewIfNeeded();
      const 框 = (await 钮.boundingBox())!;
      expect(await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest("[data-testid=lead-gate-hint] .proj-miss-chip"), [框.x + 框.width / 2, 框.y + 框.height / 2])).toBe(true);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
});

/*
  11-20：记一条沟通顺带按必填把节点推了一格（画像早就齐了，这次记沟通才推，#370）——原来回执一条盖一条，推到哪那句被盖掉、界面上一个字没有。
  现在：能改节点 → 底部撤销条说推到哪，点撤销 = 改回记之前的节点（P-界面-40 推进节点可撤销）；改不了节点 → 写进回执。375 / 1366 都量
*/
it.each([375, 1366])("记一条沟通顺带自动推了一格（11-20）%ipx：撤销条说推到哪、点撤销改回原节点；撤销条不横溢", async (w) => {
  const { page, errors } = await 覆盖(w, { 能记沟通: true });
  try {
    // 服务端回这次推之前的节点和下一步（推前）：撤销按它回去，不按页面上那份（11-20 审查）
    await page.evaluate(() => Reflect.set(window, "__记沟通回", { ok: true, followUpId: "fx", 自动推到: ["物流运输"], 推前: { phase: "订单", node: "生产备货", 下一步文字: "周五前发货", 下一步时间: null } }));
    await page.getByTestId("follow-card-new").click();
    const 窗 = page.getByRole("dialog");
    await 窗.getByLabel("沟通内容").fill("聊了发货安排");
    await 窗.getByLabel("下一步计划").fill("周五前发货");
    await 窗.getByRole("button", { name: /^保\s*存$/ }).click();
    const 条 = page.locator(".undo-bar");
    await 条.waitFor();
    expect(await 条.innerText()).toContain("必填齐了，自动推进到 物流运输");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const 框 = (await 条.boundingBox())!;
    expect(框.x).toBeGreaterThanOrEqual(0);
    expect(框.x + 框.width).toBeLessThanOrEqual(w + 1);
    await 条.getByRole("button", { name: "撤销" }).click();
    await page.waitForFunction(() => Reflect.get(window, "__改节点"));
    expect(await page.evaluate(() => (Reflect.get(window, "__改节点") as unknown[][])[0])).toEqual(["p1", { phase: "订单", node: "生产备货", result: null }, null, { 是撤销: true, 期望在: { phase: "订单", node: "物流运输", result: null }, 下一步: { 文字: "周五前发货", 时间: null } }]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

/*
  11-26（3703 实操）：项目页「新建沟通」被拦（写太短 / 断网）后，框底那句红字一直挂着，补够字也不收，要再点保存才没。
  现在改了任何一格就收：真键盘逐字敲内容收；再拦一次，改下一步计划也收
*/
it("新建沟通被拦以后改任何一格就收掉框底的旧原因（11-26）：逐字补内容收、改下一步计划收", async () => {
  const { page, errors } = await 覆盖(1366, { 能记沟通: true });
  try {
    const 话 = "这样写会被判为无意义，不能保存：不足 4 个字，还差 1 个字。请写清沟通内容";
    await page.evaluate((x) => Reflect.set(window, "__记沟通回", { ok: false, error: x, 无意义: true }), 话);
    await page.getByTestId("follow-card-new").click();
    const 窗 = page.getByRole("dialog");
    const 错 = 窗.locator(".pd-modal-err");
    await 窗.getByLabel("沟通内容").click();
    await page.keyboard.type("开店了", { delay: 20 });
    await 窗.getByLabel("下一步计划").fill("周五前发货");
    await 窗.getByRole("button", { name: /^保\s*存$/ }).click();
    await expect.poll(() => 错.innerText()).toBe(话);
    // 逐字补到 8 个字：一敲就收
    await 窗.getByLabel("沟通内容").click();
    await page.keyboard.press("End");
    await page.keyboard.type("和客户聊了", { delay: 20 });
    await expect.poll(() => 错.count(), { timeout: 1000 }).toBe(0);
    // 再拦一次（断网那类同样），这回只改下一步计划
    await page.evaluate(() => Reflect.set(window, "__记沟通回", { ok: false, error: "网络连不上，请稍后再试" }));
    await 窗.getByRole("button", { name: /^保\s*存$/ }).click();
    await expect.poll(() => 错.innerText()).toBe("网络连不上，请稍后再试");
    await 窗.getByLabel("下一步计划").click();
    await page.keyboard.press("End");
    await page.keyboard.type("前", { delay: 20 });
    await expect.poll(() => 错.count(), { timeout: 1000 }).toBe(0);
    expect(await 窗.getByLabel("沟通内容").inputValue()).toBe("开店了和客户聊了");
    expect(errors).toEqual([]);
  } finally { await page.evaluate(() => Reflect.deleteProperty(window, "__记沟通回")).catch(() => {}); await page.close(); }
});

it("记一条沟通顺带自动推了一格、我改不了节点（11-20）：不给撤销条，推到哪写进底部回执", async () => {
  const { page, errors } = await 覆盖(1280, { 能记沟通: true, 能改节点: false });
  try {
    await page.evaluate(() => Reflect.set(window, "__记沟通回", { ok: true, followUpId: "fx", 自动推到: ["物流运输"] }));
    await page.getByTestId("follow-card-new").click();
    const 窗 = page.getByRole("dialog");
    await 窗.getByLabel("沟通内容").fill("聊了发货安排");
    await 窗.getByLabel("下一步计划").fill("周五前发货");
    await 窗.getByRole("button", { name: /^保\s*存$/ }).click();
    await page.getByText("已记下这条沟通；必填齐了，自动推进到 物流运输").waitFor();
    expect(await page.locator(".undo-bar").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("项目来源：项目没选、客户有来源但我看不到客户（name 空）：写「随客户来源」，不写待填、不露渠道名（11-20 总控判定：只露有无）", async () => {
  const { page, errors } = await 覆盖(1280, { 项目来源: { name: "", 跟客户: true } });
  try {
    const 卡 = page.locator(".proj-side .ant-card").filter({ hasText: "项目来源" }).first();
    await 卡.getByText("随客户来源").waitFor();
    const 行 = await 卡.getByText("项目来源", { exact: true }).locator("..").innerText();
    expect(行).toContain("随客户来源");
    expect(行).not.toContain("待填");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

/*
  设计语言 D4（规范 M6–M9，11-21）：缺项小块、完成节点浅绿、节点条渐隐、沟通条目一行灰字、⋮ 删除前分隔线 + 原地确认 3 秒自收、
  只读收起钮白底、搜着时卡点空态。四个宽度都量不横滚
*/
describe("设计语言 D4：进程卡、沟通、卡点", () => {
  const 缺两项 = { phase: "线索", node: "潜客培育", 必填: { 配了: ["项目级别", "需求描述"], 还差: ["项目级别", "需求描述"] }, 有效沟通差: ["需求描述（成交需求）"] };

  it.each([1024, 1280, 1366, 390])("%ipx：两段必填提示合成一块「还差 N 项」+ 缺项小块（括号别名、判有效的打 •）；点一块开完成节点框、焦点落在那一格", async (w) => {
    const { page, errors } = await 覆盖(w, 缺两项);
    try {
      const 块 = page.getByTestId("node-required-miss");
      await 块.waitFor();
      await 展开缺项(page);
      expect(await 块.locator(".proj-miss-t").innerText()).toBe("完成这个节点还差 2 项");
      expect(await 块.locator(".proj-miss-chip").allInnerTexts()).toEqual(["项目级别", "需求描述（成交需求）"]);
      // 判有效也要的那一项打 •，说明里写几项
      expect(await 块.locator(".proj-miss-chip").nth(1).locator(".proj-miss-dot").count()).toBe(1);
      expect(await 块.locator(".proj-miss-chip").nth(0).locator(".proj-miss-dot").count()).toBe(0);
      expect(await 块.locator(".proj-miss-help").innerText()).toBe("带 • 的 1 项也是判「有效」要的；点一项直接去填；「暂无」「-」这类占位不算填了");
      // 原来那句「这个节点还差必填：…」不再单出一段
      expect(await page.getByText("这个节点还差必填").count()).toBe(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      expect(await 块.evaluate(e => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
      await 块.getByRole("button", { name: "项目级别" }).click();
      await page.locator(".pd-fill-pop [data-required='项目级别']").waitFor();
      await expect.poll(() => page.evaluate(() => document.activeElement?.closest("[data-required]")?.getAttribute("data-required") ?? null)).toBe("项目级别");
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });

  it("#402 实操：完成节点框里排在后面的窗外项（国家）也落到那一行，不停在第一格「所属联系人」", async () => {
    const { page, errors } = await 覆盖(1366, { phase: "线索", node: "潜客培育", 必填: { 配了: ["主联系人", "国家"], 还差: ["主联系人", "国家"] } });
    try {
      const 块 = page.getByTestId("node-required-miss");
      await 块.waitFor();
      await 展开缺项(page);
      await 块.getByRole("button", { name: /^国家/ }).click();
      await page.locator(".pd-fill-pop [data-required='国家']").waitFor();
      await expect.poll(() => page.evaluate(() => document.activeElement?.closest("[data-required]")?.getAttribute("data-required") ?? null)).toBe("国家");
      // 再等一会儿也不被抢回第一格
      await page.waitForTimeout(300);
      expect(await page.evaluate(() => document.activeElement?.closest("[data-required]")?.getAttribute("data-required") ?? null)).toBe("国家");
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });

  it("完成节点浅绿、只留一颗蓝实心；节点条放不下时那一头渐隐（--edge-fade）；结局钮写全不省略", async () => {
    const { page, errors } = await 覆盖(1024, { 能记沟通: true });
    try {
      const 条 = page.locator(".proj-stage-nodes");
      const 类 = await 条.getAttribute("class");
      const 能滚 = await 条.evaluate(e => ({ 左: e.scrollLeft > 1, 右: e.scrollLeft + e.clientWidth < e.scrollWidth - 1 }));
      expect(类?.includes("fade-r")).toBe(能滚.右);
      expect(类?.includes("fade-l")).toBe(能滚.左);
      if (能滚.左 || 能滚.右) expect(await 条.evaluate(e => getComputedStyle(e).maskImage || getComputedStyle(e).webkitMaskImage)).toContain("linear-gradient");
      const 出口 = page.locator(".proj-stage-exit .proj-stage-name");
      if (await 出口.count()) expect(await 出口.evaluate(e => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
      const 色 = (v: string) => page.evaluate(v => { const s = document.createElement("span"); s.style.color = v; document.body.append(s); const c = getComputedStyle(s).color; s.remove(); return c; }, v);
      expect(await page.locator(".proj-stage-acts .ant-btn-primary").allInnerTexts()).toEqual(["新增沟通"]);
      expect(await page.locator(".proj-stage-acts .proj-done-btn:not(.split-caret)").evaluate(e => getComputedStyle(e).backgroundColor)).toBe(await 色("var(--success-bg)"));
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });

  it("沟通条目：开头方式图标（没写方式的也不是「···」），谁 · 方式 · 发起一行灰字，阶段一块，时间同列表（悬停看完整时刻）", async () => {
    const 今天 = 北京时刻(`${钟日(0)} 09:05`);
    const 旧日 = 钟日(-620), [年, 月, 日] = 旧日.split("-").map(Number);
    const { page, errors } = await 覆盖(1280, { followUps: [
      { id: "f1", type: "PHONE", method: "手机通话", initiator: "我方发起", content: "打了电话", occurredAt: 今天.toISOString(), who: "组长甲", node: "生产备货", code: "FUL0001", 提醒: null, 版本: "v" },
      { id: "f2", type: "OTHER", method: null, initiator: null, content: "没写方式", occurredAt: `${旧日}T02:00:00.000Z`, who: "组长甲", node: "生产备货", code: "FUL0002", 提醒: null, 版本: "v" },
    ] }, 固定钟);
    try {
      const 头 = page.locator(".proj-fu-m");
      expect((await 头.nth(0).innerText()).replace(/\s+/g, " ")).toBe("组长甲 · 手机通话 · 我方发起 生产备货 今天 09:05");
      expect((await 头.nth(1).innerText()).replace(/\s+/g, " ")).toBe(`组长甲 · — 生产备货 ${年} 年 ${月} 月 ${日} 日`);
      expect(await 头.nth(1).locator(".proj-fu-i .anticon-ellipsis").count()).toBe(0);
      expect(await 头.nth(1).locator(".proj-fu-i .anticon").count()).toBe(1);
      expect(await 头.nth(0).locator(".proj-fu-t").getAttribute("title")).toMatch(/\d{4}-\d{2}-\d{2} 09:05/);
      // 阶段只留一块（发起不再是标签）
      expect(await 头.nth(0).locator(".ant-tag").allInnerTexts()).toEqual(["生产备货"]);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });

  /*
    #402 实操：头一行字多时时间和 ⋮ 不折到第二行。11-25（方案-售后回访 第五节）起左边那段也不折：全站一行 + 省略号 + 悬停，
    放不下先省方式（再省发起、谁，最后提醒标），售后回访、阶段两块标不缩；手机（≤767）售后回访标排最前。390 / 768 / 1024 / 1199 / 1200 / 1240 / 1280 / 1440 / 1536 都不横滚（横滚 / 溢出类扫全宽）
  */
  it.each([390, 1280])("沟通条目头一行 %ipx：售后回访、阶段、提醒三个标都在时提醒标完整；手机落到第二行，电脑仍一行", async (w) => {
    const 条 = { id: "f3", type: "PHONE", method: "企业微信视频会议加屏幕共享演示", initiator: "客户主动发起联系", content: "跟进", occurredAt: new Date(1_791_000_000_000).toISOString(), who: "冯某某某", node: "交付结清", code: "FUL0001", 版本: "v", 售后回访: true, 提醒: { 级别: "拿捏", 文字: "下一步 11-24" } };
    const { page, errors } = await 覆盖(w, { followUps: [条] }, 1_796_000_000_000);
    try {
      const 量 = await page.locator("#follow-f3 .proj-fu-l").evaluate((l) => {
        const 盒 = (s: string) => l.querySelector(s)!.getBoundingClientRect();
        const 标 = l.querySelector(".proj-fu-rem")!;
        const r = 标.getBoundingClientRect();
        return { 完整: 标.scrollWidth <= 标.clientWidth + 1 && r.right <= l.getBoundingClientRect().right + 1, 下一行: [".proj-fu-who", ".proj-fu-way", ".proj-fu-stage"].map((s) => r.top >= 盒(s).bottom - 1), 首行差: Math.abs(盒(".proj-fu-who").top - 盒(".proj-fu-way").top) };
      });
      expect(量.完整, "提醒标完整").toBe(true);
      expect(量.下一行).toEqual(Array(3).fill(w === 390));
      expect(量.首行差).toBeLessThanOrEqual(2);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
  // 跨年：日期写全年份、宽约 50，标照样完整（T-1294）
  it.each([[390, false], [390, true], [768, false], [768, true], [1024, false], [1199, false], [1200, false], [1240, false], [1280, false], [1280, true], [1440, false], [1536, false]] as const)("沟通条目头一行 %ipx（跨年 %s）：带售后回访 + 发起 + 阶段（或提醒）字多也只占一行，放不下的「…」、悬停看全；标都完整，时间和 ⋮ 在这一行右边", async (w, 跨年) => {
    const 长方式 = "企业微信视频会议加屏幕共享演示";
    const 条 = (id: string, 加: Record<string, unknown>) => ({ id, type: "PHONE", method: 长方式, initiator: "客户主动发起联系", content: "跟进", occurredAt: new Date(跨年 ? 1_735_380_000_000 : 1_791_000_000_000).toISOString() /* 上一年 12 月 28 日（两位数月日最宽）／ 固定时钟同一年 */, who: "冯某某某", node: "潜客培育", code: "FUL0001", 提醒: null, 版本: "v", ...加 });
    const { page, errors } = await 覆盖(w, { 可改沟通: true, 可删沟通: true, followUps: [条("f1", { 售后回访: true, node: "交付结清" }), 条("f2", { 提醒: { 级别: "拿捏", 文字: "下一步 11-24" } })] }, 1_796_000_000_000); // 注入的固定时钟：样例同一年，跨年那几档才带年份
    try {
      expect((await page.locator("#follow-f1 .proj-fu-t").innerText()).includes("年")).toBe(跨年);
      for (const id of ["f1", "f2"]) {
        const 头 = page.locator(`#follow-${id} .proj-fu-m`);
        const 左 = 头.locator(".proj-fu-l");
        const 量 = await 头.evaluate((h) => {
          const l = h.querySelector(".proj-fu-l")!;
          const 顶 = (e: Element) => e.getBoundingClientRect().top;
          // 量中线：胶囊标比一行字矮，顶边天然差几像素（12-25 标改胶囊），同一行看中线
          const 子中 = [...l.children].map((e) => { const r = e.getBoundingClientRect(); return r.top + r.height / 2; });
          const lr = l.getBoundingClientRect(), hr = h.getBoundingClientRect();
          // 谁 / 发起还没缩到最小宽度（还有余量可让）
          const 有余量 = [".proj-fu-who", ".proj-fu-ini"].some((s) => { const e = l.querySelector(s) as HTMLElement | null; return !!e && e.getBoundingClientRect().width > parseFloat(getComputedStyle(e).minWidth) + 1; });
          return {
            左段高: lr.height,
            子中差: Math.max(...子中) - Math.min(...子中),
            // 售后回访、阶段两块标不缩；提醒标最后才缩：谁、发起还有余量时它必须完整，到底了才「…」（缩了有自己的悬停 title），都不出这一段
            标: [...l.querySelectorAll(".ant-tag")].map((t) => ({ 字: t.textContent, 全: t.classList.contains("proj-fu-rem") ? t.getAttribute("title") === t.textContent && (!有余量 || t.scrollWidth <= t.clientWidth) : t.scrollWidth <= t.clientWidth + 1, 在段内: t.getBoundingClientRect().right <= lr.right + 1 })),
            右: [".proj-fu-t", ".proj-fu-kb"].map((s) => { const r = h.querySelector(s)!.getBoundingClientRect(); return { 同行: Math.abs(r.top - lr.top) <= 4, 不出头: r.right <= hr.right + 1 }; }),
          };
        });
        expect(量.左段高, `${id} 左段一行`).toBeLessThanOrEqual(26);
        expect(量.子中差, `${id} 左段的字和标同一行`).toBeLessThanOrEqual(2);
        for (const t of 量.标) expect(t, `${id} 标「${t.字}」完整`).toEqual({ 字: t.字, 全: true, 在段内: true });
        for (const r of 量.右) expect(r).toEqual({ 同行: true, 不出头: true });
        expect(await 左.getAttribute("title"), `${id} 悬停看全文`).toContain(长方式);
        expect(await 左.getAttribute("title")).toContain("客户主动发起联系");
      }
      const 售后 = page.locator("#follow-f1 .proj-fu-m");
      const x = (sel: string) => 售后.locator(sel).first().evaluate((e) => e.getBoundingClientRect().left);
      const 方式 = 售后.locator(".proj-fu-way");
      if (w === 390) {
        // 放不下：方式「…」，售后回访标排到最前（在谁前面）
        expect(await 方式.evaluate((e) => [getComputedStyle(e).textOverflow, e.scrollWidth > e.clientWidth])).toEqual(["ellipsis", true]);
        expect(await x("[data-testid='follow-after-sale']")).toBeLessThan(await x(".proj-fu-who"));
      } else {
        // 电脑：方式后面带标
        expect(await x("[data-testid='follow-after-sale']")).toBeGreaterThan(await x(".proj-fu-way"));
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });

  it("⋮ 里「删除」前一道分隔线；原地确认 3 秒没动自己收起，鼠标停在条上不收", async () => {
    const { page, errors } = await 覆盖(1280, { 可改沟通: true, 可删沟通: true, followUps: [{ id: "f1", type: "PHONE", content: "沟通内容", occurredAt: `${钟日(-60)}T00:00:00.000Z`, who: "组长甲", node: "生产备货", code: "FUL0001", 提醒: null, 版本: "v" }] });
    try {
      const 开删 = async () => {
        await page.getByRole("button", { name: "这条沟通的更多操作" }).click();
        const 菜单 = page.locator(".ant-dropdown:not(.ant-dropdown-hidden) .ant-dropdown-menu");
        await 菜单.waitFor();
        return 菜单;
      };
      const 菜单 = await 开删();
      expect(await 菜单.evaluate(m => [...m.children].map(c => c.classList.contains("ant-dropdown-menu-item-divider") ? "—" : (c.textContent ?? "").trim()))).toEqual(["新建卡点", "修改", "—", "删除"]);
      await 菜单.getByText("删除").click();
      const 问 = page.getByRole("group", { name: "确认删除这条沟通" });
      await 问.waitFor();
      await page.mouse.move(2, 2);
      await 问.waitFor({ state: "detached", timeout: 4500 });
      // 再开一次，鼠标停在条上：过了 3 秒还在；移开再数 3 秒收起
      await (await 开删()).getByText("删除").click();
      await 问.waitFor();
      await 问.hover();
      await page.waitForTimeout(3400);
      expect(await 问.count()).toBe(1);
      await page.mouse.move(2, 2);
      await 问.waitFor({ state: "detached", timeout: 4500 });
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 30_000);

  it("只读（不能记沟通）：沟通卡头只剩的收起钮白底，不是蓝实心；悬停写「收起 / 展开」", async () => {
    const { page, errors } = await 覆盖(1280, { 能记沟通: false });
    try {
      const 钮 = page.locator("#project-follow .split-solo .split-caret");
      await 钮.waitFor();
      const 色 = (v: string) => page.evaluate(v => { const s = document.createElement("span"); s.style.color = v; document.body.append(s); const c = getComputedStyle(s).color; s.remove(); return c; }, v);
      expect(await 钮.evaluate(e => getComputedStyle(e).backgroundColor)).toBe(await 色("var(--panel)"));
      await 钮.hover();
      await page.locator(".ant-tooltip").filter({ hasText: /^(收起|展开)$/ }).first().waitFor();
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });

  /*
    PR #402 审查：缺项小块点了都要有反应。完成节点框开不了（这里 能改节点 = false）时按 填法表 落：右栏那一格进编辑、画像卡、线索验证框、
    新建沟通框；落不了的（客户资料在别页、附件卡不在这页）资料卡底部就地写「在哪里填」
  */
  const 各路 = { phase: "线索", node: "潜客培育", 能改节点: false, 客户入口: "文字",
    必填: { 配了: ["项目级别", "项目所在地", "需求", "线索验证结果", "国家", "来源", "本节点沟通", "合同附件"], 还差: ["项目级别", "项目所在地", "需求", "线索验证结果", "国家", "来源", "本节点沟通", "合同附件"] },
    线索验证: { 判定: null, 待: null, 无效原因: null, 复核结果: null, 最终结果: null, 终验: null, 初判即终判: false, 叫法: null, 我能: null, 痕: [] } };
  it.each([1366, 390])("%ipx：完成节点框开不了时，每块都有落点——右栏那一格、画像卡、线索验证框、新建沟通框；国家、合同附件写明在哪填", async (w) => {
    const { page, errors } = await open(true, w);
    try {
      await page.evaluate(x => (window as unknown as { __线索: (x: object) => void }).__线索(x), 各路 as object);
      const 块 = page.getByTestId("node-required-miss");
      await 块.waitFor();
      await 展开缺项(page);
      const 点 = (名: string) => 块.getByRole("button", { name: 名, exact: true }).click();
      // 右栏那一格进编辑
      await 点("项目级别");
      await page.locator('[data-inline-field="级别"] .ant-select').waitFor();
      await page.keyboard.press("Escape");
      // 项目所在地 → 右栏「区域」那一格进编辑（#402 复审）
      await 块.getByRole("button", { name: /^项目所在地/ }).click();
      await page.locator('.proj-inline-edit[data-inline-field="区域"]').waitFor();
      await page.keyboard.press("Escape");
      // 画像卡
      await page.locator("#project-profile-fold > .proj-fold-btn").click();
      await page.locator("#project-profile-fold.is-closed").waitFor();
      await 点("需求（需求状态）");
      await page.waitForFunction(() => !document.getElementById("project-profile-fold")!.classList.contains("is-closed"));
      // 线索验证框
      await 点("线索验证结果");
      const 验证框 = page.locator(".ant-modal").filter({ hasText: "线索验证" }).last();
      await 验证框.waitFor();
      await 验证框.locator(".ant-modal-close").click();
      await 验证框.waitFor({ state: "hidden" });
      // 本节点沟通 → 新建沟通框
      await 点("当前进程沟通");
      const 沟通框 = page.locator(".follow-modal .ant-modal");
      await 沟通框.waitFor();
      expect(await 沟通框.locator(".ant-modal-title").innerText()).toBe("新建沟通");
      await 沟通框.locator(".ant-modal-close").click();
      await 沟通框.waitFor({ state: "hidden" });
      // 客户资料在客户页（这里客户名只是字）、附件卡不在这页：就地写在哪填
      await 点("国家");
      await page.getByText("「国家」：国家 / 地区记在客户资料上").waitFor();
      // 企业版客户页没有「来源」那一格：就地说，不跳页（#402 复审）
      await 块.getByRole("button", { name: /^来源/ }).click();
      await page.getByText("客户来源在建客户时选定（渠道或渠道触点），建好后不能改；空着的请联系系统管理员", { exact: false }).waitFor();
      await 点("合同附件");
      await page.getByText("「合同附件」：要传文件，在「项目附件」的合同附件里传").waitFor();
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 30_000);

  it("删除确认条：键盘进来（焦点在条里）等 4 秒还在；Esc 收起后焦点回到这一条的 ⋮；鼠标点开到点自己收，焦点也回 ⋮", async () => {
    const { page, errors } = await 覆盖(1280, { 可改沟通: true, 可删沟通: true, followUps: [{ id: "f1", type: "PHONE", content: "沟通内容", occurredAt: `${钟日(-60)}T00:00:00.000Z`, who: "组长甲", node: "生产备货", code: "FUL0001", 提醒: null, 版本: "v" }] });
    try {
      const 点点 = page.getByRole("button", { name: "这条沟通的更多操作" });
      const 问 = page.getByRole("group", { name: "确认删除这条沟通" });
      const 焦点是点点 = () => page.evaluate(() => document.activeElement?.getAttribute("aria-label"));
      // 开出确认条（焦点先在「取消」），再用键盘 Tab 到条里的「确认删除」（键盘焦点在条里 = 停表）
      const 菜单 = page.locator(".ant-dropdown:not(.ant-dropdown-hidden) .ant-dropdown-menu");
      await 点点.click();
      await 菜单.waitFor();
      await 菜单.getByText("删除").click();
      await 问.waitFor();
      await page.keyboard.press("Tab");
      expect(await 问.evaluate(e => e.contains(document.activeElement) && document.activeElement!.matches(":focus-visible"))).toBe(true);
      expect(await 问.getByRole("button", { name: "确认删除" }).evaluate((b) => b === document.activeElement)).toBe(true);
      await page.waitForTimeout(4000);
      expect(await 问.count()).toBe(1);
      await page.keyboard.press("Escape");
      await 问.waitFor({ state: "detached" });
      await expect.poll(焦点是点点).toBe("这条沟通的更多操作");
      // 鼠标点开：3 秒到点自己收，焦点回 ⋮ 不掉到 body
      await 点点.click();
      await 菜单.waitFor();
      await 菜单.getByText("删除").click();
      await 问.waitFor();
      await page.mouse.move(2, 2);
      await 问.waitFor({ state: "detached", timeout: 4500 });
      await expect.poll(焦点是点点).toBe("这条沟通的更多操作");
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 30_000);

  it("#402 复审：全程键盘 Tab 到 ⋮ → 回车 → 进菜单 → 方向键选「删除」→ 回车，只开出确认条（焦点在「取消」），等 4 秒还在，什么都没删", async () => {
    const { page, errors } = await 覆盖(1280, { 可改沟通: true, 可删沟通: true, followUps: [{ id: "f1", type: "PHONE", content: "沟通内容", occurredAt: `${钟日(-60)}T00:00:00.000Z`, who: "组长甲", node: "生产备货", code: "FUL0001", 提醒: null, 版本: "v" }] });
    try {
      const 点点 = page.getByRole("button", { name: "这条沟通的更多操作" });
      const 问 = page.getByRole("group", { name: "确认删除这条沟通" });
      const 删了几次 = () => page.evaluate(() => (Reflect.get(window, "__删沟通") as unknown[] | undefined)?.length ?? 0);
      // Tab 到 ⋮：先落在它前一个能聚焦的地方，再按一下 Tab
      await 点点.focus();
      await page.keyboard.press("Shift+Tab");
      await page.keyboard.press("Tab");
      expect(await 点点.evaluate((b) => b === document.activeElement && b.matches(":focus-visible"))).toBe(true);
      await page.keyboard.press("Enter");
      const 菜单 = page.locator(".ant-dropdown:not(.ant-dropdown-hidden) .ant-dropdown-menu");
      await 菜单.waitFor();
      // Tab 进菜单，方向键走到「删除」
      await page.keyboard.press("Tab");
      for (let i = 0; i < 6; i++) {
        await page.keyboard.press("ArrowDown");
        // rc-menu 下一帧才把焦点挪到高亮那一项
        await page.waitForTimeout(100);
        if ((await page.evaluate(() => document.activeElement?.textContent ?? "")) === "删除") break;
      }
      expect(await page.evaluate(() => document.activeElement?.closest(".ant-dropdown-menu-item-danger")?.textContent)).toBe("删除");
      await page.keyboard.press("Enter");
      await 问.waitFor();
      expect(await 问.getByRole("button", { name: /取\s*消/ }).evaluate((b) => b === document.activeElement)).toBe(true);
      expect(await 删了几次()).toBe(0);
      await page.waitForTimeout(4000);
      expect(await 问.count()).toBe(1);
      expect(await 删了几次()).toBe(0);
      expect(await page.locator("#follow-f1").count()).toBe(1);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 30_000);

  it("搜着时卡点一条没有也写「没有对得上…的卡点」，不说「还没有卡点」", async () => {
    const { page, errors } = await 覆盖(1280, {});
    try {
      await page.getByRole("textbox", { name: "搜这个项目的沟通、卡点" }).fill("找不到的词");
      await page.getByText("没有对得上「找不到的词」的卡点").waitFor();
      expect(await page.getByText("还没有卡点").count()).toBe(0);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
});

/* 后售培育（P-界面-63，E-290）：停在潜客培育、客户名下有交付结清的（load.ts 带 后售），进程条第一格写「后售培育」，当前格照亮（ProjectStages 按存的节点找当前格）；
   不后售照旧写潜客培育。1280 / 390 都一行、不横滚 */
describe("后售培育：进程条第一格", () => {
  type 窗 = { __线索: (x: object) => void };
  for (const width of [1280, 390]) {
    it(`后售 → 第一格写后售培育、是当前格；不后售照旧（${width}）`, async () => {
      const { page, errors } = await open(true, width);
      try {
        await page.evaluate(() => (window as unknown as 窗).__线索({ phase: "线索", node: "潜客培育", 后售: true }));
        await page.waitForFunction(() => document.querySelector(".proj-stage-node.is-cur .proj-stage-name")?.textContent === "后售培育");
        expect(await 节点们(page)).toEqual(["cur:后售培育", "todo:线索验证", "todo:线索推进"]);
        expect(await page.locator(".proj-stage-node.is-cur .proj-stage-name").getAttribute("title")).toBe("后售培育");
        // 一行：名字不折行，页面不横滚
        const 名 = page.locator(".proj-stage-node.is-cur .proj-stage-name");
        expect(await 名.evaluate((e) => getComputedStyle(e).whiteSpace)).toBe("nowrap");
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
        await page.evaluate(() => (window as unknown as 窗).__线索({ phase: "线索", node: "潜客培育", 后售: undefined }));
        await page.waitForFunction(() => document.querySelector(".proj-stage-node.is-cur .proj-stage-name")?.textContent === "潜客培育");
        expect(await 节点们(page)).toEqual(["cur:潜客培育", "todo:线索验证", "todo:线索推进"]);
        expect(errors).toEqual([]);
      } finally { await page.close(); }
    });
  }
});

/* 12-15 第三批「已开票」：项目资料卡一行（各阶段都摆），勾前写清后果；不能勾 / 不能取消的灰着、悬停写为什么；窄屏一行「…」不横出 */
type 开票窗 = { __over: (x: unknown) => void; __开票?: unknown[][]; __开票回?: unknown };
it("已开票：能勾的点了先弹后果框，确认才调动作；不能勾、不能取消的灰着悬停写原因；没有这一格不摆", async () => {
  const { page, errors } = await open(true, 1280);
  try {
    await page.evaluate(() => (window as unknown as 开票窗).__over({ phase: "线索", node: "初次接触", 已开票: { 勾了: false, 谁: null, 何时: null, 能勾: true, 取消不给: null } }));
    const 行 = page.getByTestId("proj-invoiced");
    await 行.waitFor();
    expect(await 行.getByTestId("proj-invoiced-by").innerText()).toBe("未开票");
    await 行.getByRole("checkbox", { name: "已开票" }).click();
    const 框 = page.locator(".ant-modal-container");
    await 框.waitFor();
    expect(await 框.innerText()).toContain("勾上后这个项目不能做项目合并");
    expect(await 框.innerText()).toContain("30 天内财务和系统管理员都能取消已开票标记，过了 30 天只有系统管理员能取消");
    expect(await page.evaluate(() => (window as unknown as 开票窗).__开票 ?? [])).toEqual([]);
    await 框.getByRole("button", { name: "标为已开票" }).click();
    await 框.waitFor({ state: "hidden" });
    expect(await page.evaluate(() => (window as unknown as 开票窗).__开票)).toEqual([["p1", true]]);
    // 不在名单：灰着，悬停写谁能勾
    await page.evaluate(() => (window as unknown as 开票窗).__over({ 已开票: { 勾了: false, 谁: null, 何时: null, 能勾: false, 取消不给: null } }));
    const 灰 = page.getByTestId("proj-invoiced").getByRole("checkbox", { name: "已开票" });
    expect(await 灰.isDisabled()).toBe(true);
    expect(await page.getByTestId("proj-invoiced-box").getAttribute("data-tip")).toBe("只有系统管理员或被指定「可标已开票」的人能勾");
    // 勾了、不是系统管理员：灰着，悬停写 30 天内只有系统管理员能撤回；后面写谁 · 何时
    await page.evaluate((何时) => (window as unknown as 开票窗).__over({ 已开票: { 勾了: true, 谁: "开票人", 何时, 能勾: true, 取消不给: "勾上 30 天内只有系统管理员能撤回" } }), `${钟日(-1)}T02:00:00.000Z`);
    expect(await page.getByTestId("proj-invoiced").getByRole("checkbox", { name: "已开票" }).isChecked()).toBe(true);
    expect(await page.getByTestId("proj-invoiced").getByRole("checkbox", { name: "已开票" }).isDisabled()).toBe(true);
    expect(await page.getByTestId("proj-invoiced-box").getAttribute("data-tip")).toBe("勾上 30 天内只有系统管理员能撤回");
    expect(await page.getByTestId("proj-invoiced-by").innerText()).toBe(`开票人 · ${钟日(-1)} 10:00`);
    // 系统管理员 30 天内：能撤回，框里写原来谁勾的，确认键「取消已开票标记」
    await page.evaluate((何时) => (window as unknown as 开票窗).__over({ 已开票: { 勾了: true, 谁: "开票人", 何时, 能勾: true, 取消不给: null } }), `${钟日(-1)}T02:00:00.000Z`);
    await page.getByTestId("proj-invoiced").getByRole("checkbox", { name: "已开票" }).click();
    await 框.waitFor();
    expect(await 框.innerText()).toContain("原来 开票人 勾的");
    await 框.getByRole("button", { name: "取消已开票标记" }).click();
    await 框.waitFor({ state: "hidden" });
    expect(await page.evaluate(() => (window as unknown as 开票窗).__开票)).toEqual([["p1", true], ["p1", false]]);
    expect(await page.locator(".pd-note").innerText()).toContain("已取消已开票标记");
    // 别人刚撤过（变了:false）：不说「已撤回」，照实说已经是未开票了
    await page.evaluate(() => { (window as unknown as 开票窗).__开票回 = { ok: true, 变了: false }; });
    await page.getByTestId("proj-invoiced").getByRole("checkbox", { name: "已开票" }).click();
    await 框.waitFor();
    await 框.getByRole("button", { name: "取消已开票标记" }).click();
    await 框.waitFor({ state: "hidden" });
    await page.locator(".pd-note", { hasText: "已经是未开票了" }).waitFor();
    expect(await page.locator(".pd-note").innerText()).not.toContain("已取消已开票标记");
    // 没有勾 / 撤回过：不摆「变更记录」
    expect(await page.getByTestId("proj-invoiced-log").count()).toBe(0);
    // 有记录（E-373 ③）：点「变更记录」列最近几条，写清谁勾的 / 撤回的、负责人是谁（负责人打开自己的项目看得到）
    await page.evaluate(([何时, 早一天, 原来]) => (window as unknown as 开票窗).__over({ 已开票: { 勾了: true, 谁: "开票人", 何时, 能勾: true, 取消不给: "勾上 30 天内只有系统管理员能撤回", 记录: [
      { id: "a2", 何时, 谁: "开票人", 文: "标为已开票", 因: ["负责人 编造负责人"] },
      { id: "a1", 何时: 早一天, 谁: "测试管", 文: "取消已开票标记", 因: ["负责人 编造负责人", 原来] },
    ] } }), [`${钟日(-1)}T02:00:00.000Z`, `${钟日(-2)}T02:00:00.000Z`, `原来 开票人 ${钟日(-3)} 10:00 勾的`]);
    await page.getByTestId("proj-invoiced-log").click();
    const 记 = page.getByTestId("proj-invoiced-log-list");
    await 记.waitFor();
    expect(await 记.innerText()).toContain(`${钟日(-1)} 10:00 开票人 标为已开票（负责人 编造负责人）`);
    expect(await 记.innerText()).toContain(`取消已开票标记（负责人 编造负责人；原来 开票人 ${钟日(-3)} 10:00 勾的）`);
    // 「全部见历史变更」只在客户详情嵌入版摆（点的是客户名下那一行的「历史变更」入口）；这里是独立挂载，不摆
    expect(await 记.getByTestId("proj-invoiced-log-all").count()).toBe(0);
    // 同补填框：焦点进框、Tab 不跑到背后、Esc 收起后焦点回「变更记录」
    await page.waitForFunction(() => !!document.activeElement?.closest(".pd-fill-pop"));
    for (const 键 of ["Tab", "Shift+Tab"]) for (let i = 0; i < 3; i++) { await page.keyboard.press(键); expect(await page.evaluate(() => !!document.activeElement?.closest(".pd-fill-pop")), 键).toBe(true); }
    await page.keyboard.press("Escape");
    await 记.waitFor({ state: "hidden" });
    await page.waitForFunction(() => document.activeElement?.getAttribute("data-testid") === "proj-invoiced-log");
    await page.evaluate((何时) => (window as unknown as 开票窗).__over({ 已开票: { 勾了: true, 谁: "开票人", 何时, 能勾: true, 取消不给: null } }), `${钟日(-1)}T02:00:00.000Z`);
    await page.getByTestId("proj-invoiced").getByRole("checkbox", { name: "已开票" }).waitFor();
    await page.waitForFunction(() => !(document.querySelector("[data-testid=proj-invoiced] input[type=checkbox]") as HTMLInputElement | null)?.disabled);
    // 没成：原因写在框里、框不关
    await page.evaluate(() => { const w = window as unknown as 开票窗; w.__开票回 = { ok: false, error: "勾上已超过 30 天，谁都不能取消" }; });
    await page.getByTestId("proj-invoiced").getByRole("checkbox", { name: "已开票" }).click();
    await 框.waitFor();
    await 框.getByRole("button", { name: "取消已开票标记" }).click();
    await 框.getByText("勾上已超过 30 天，谁都不能取消").waitFor();
    await 框.getByRole("button", { name: "保留标记" }).click();
    // 不是企业版 / 没给这一格：不摆
    await page.evaluate(() => (window as unknown as 开票窗).__over({ 已开票: undefined }));
    await page.getByTestId("proj-invoiced").waitFor({ state: "detached" });
    expect(await page.getByTestId("proj-invoiced").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it.each([390, 768])("已开票 %ipx：超长勾的人名一行「…」、悬停看全文，不横出卡片和页面", async (w) => {
  const { page } = await open(true, w);
  try {
    const 长名 = "开票人" + "超长名字".repeat(20);
    // 带「变更记录」：按钮挤在一行里也不横出（E-373 ③）
    await page.evaluate(([n, 何时]) => (window as unknown as 开票窗).__over({ 已开票: { 勾了: true, 谁: n, 何时, 能勾: true, 取消不给: null, 记录: [{ id: "a1", 何时, 谁: n, 文: "标为已开票", 因: [`负责人 ${n}`] }] } }), [长名, `${钟日(-1)}T02:00:00.000Z`] as const);
    const 字 = page.getByTestId("proj-invoiced-by");
    await 字.waitFor();
    expect((await 字.getAttribute("data-tip"))?.startsWith(`${长名} · `)).toBe(true);
    expect(await 字.evaluate((el) => el.scrollWidth > el.clientWidth && getComputedStyle(el).textOverflow === "ellipsis" && getComputedStyle(el).whiteSpace === "nowrap")).toBe(true);
    const 行 = await page.getByTestId("proj-invoiced").boundingBox();
    expect(Math.round(行!.height)).toBeLessThanOrEqual(44); // 12-29 定稿：字段名在上（18）+ 值一行（22）
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(await page.getByTestId("proj-invoiced").evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    // 点开的记录框在屏里、长名折行不横出
    await page.getByTestId("proj-invoiced-log").click();
    const 记 = page.getByTestId("proj-invoiced-log-list");
    await 记.waitFor();
    const 框 = (await 记.boundingBox())!;
    expect(框.x).toBeGreaterThanOrEqual(0);
    expect(框.x + 框.width).toBeLessThanOrEqual(w);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  } finally { await page.close(); }
});

/* E-560：订单没填底价，头部（项目名旁）常驻「没填底价」标记；看不到提成卡的人（销售教练等）也有，只看不能点；负责人点了去提成卡的底价格 */
it("没填底价标记：看不到提成卡的人头部也有、不可点；负责人可点并聚焦底价格；没给就没有", async () => {
  const { page, errors } = await open(true);
  const 摆 = (x: unknown) => page.evaluate((v) => (window as unknown as { __over: (x: unknown) => void }).__over(v), x);
  try {
    expect(await page.getByTestId("proj-nobase").count()).toBe(0);
    await 摆({ 提成: null, 底价提示: { 能填: false } });
    const 标 = page.locator(".proj-head").getByTestId("proj-nobase");
    await 标.waitFor();
    expect(await 标.innerText()).toBe("没填底价");
    expect(await 标.getAttribute("role")).toBeNull();
    expect(await page.getByText("提成（").count()).toBe(0);
    // 名字很长也和名字同一行、不掉出页头
    const [头, 点] = await Promise.all([page.locator(".proj-head").boundingBox(), 标.boundingBox()]);
    expect(点!.x + 点!.width).toBeLessThanOrEqual(头!.x + 头!.width + 1);
    // 负责人：默认那份提成卡带着（能填底价）；点标记 → 提成卡的底价格拿到焦点
    await 摆({ 底价提示: { 能填: true } });
    const 钮 = page.locator(".proj-head").getByRole("button", { name: "没填底价" });
    await 钮.waitFor();
    await 钮.click();
    await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "项目底价");
    // 提成卡里不再重复一条提示
    expect(await page.getByText("未填底价").count()).toBe(0);
    await 摆({ 底价提示: null });
    expect(await page.getByTestId("proj-nobase").count()).toBe(0);
  } finally { await page.close(); }
  expect(errors).toEqual([]);
});

/* 12-07 3703 实操：销售在补填框点「保存并完成节点」，存完页面刷新后还差为空，按钮从「带补填框」换成普通按钮、框被卸掉，推进没调用（第二次点才推） */
describe("完成节点：补齐必填后点一次就推进", () => {
  const 一次开 = async (初: object, 后: object, 宽 = 1280) => {
    const { page, errors } = await open(true, 宽);
    await page.evaluate(([a, b]) => (window as unknown as { __一次: (a: object, b: object) => void }).__一次(a, b), [初, 后]);
    await page.waitForFunction(() => document.querySelector(".proj-stage-tab.is-on")?.textContent?.startsWith("线索") || document.querySelector(".proj-stage-tab.is-on")?.textContent?.startsWith("商机"));
    return { page, errors };
  };
  const 填并存 = async (page: import("playwright").Page) => {
    await page.locator(".proj-stage-acts").getByRole("button", { name: "完成节点" }).click();
    const 窗 = page.getByRole("dialog").filter({ hasText: "完成节点 · " });
    await 窗.waitFor();
    for (const [名, 项] of [["需求", "方向明晰"], ["需求类型", "常规标品"]]) {
      await 窗.locator(`[data-required="${名}"]`).getByRole("combobox").click();
      await page.locator(".ant-select-dropdown:not(.ant-select-dropdown-hidden)").getByTitle(项, { exact: true }).click();
    }
    // 机器慢时 Playwright 点还在动的选项会重试、顺手把整页滚走（人点不会）：滚回来再找
    await page.evaluate(() => scrollTo(0, 0));
    // 多选下拉选完还开着：像人一样点框里下拉没盖住的地方收起（手机上它朝上弹、盖住标题，就点下面那排钮的空处）。
    // 不能按 Tab：antd 多选开着时 Tab = 勾 / 去掉高亮那一项，刚选的会被去掉、「保存并推进」灰着
    const 找空处 = () => 窗.evaluate((框) => {
      const r = 框.getBoundingClientRect();
      for (let y = r.top + 6; y < Math.min(r.bottom, innerHeight); y += 3) for (let x = r.left + 3; x < r.right; x += 8) {
        const e = document.elementFromPoint(x, y);
        if (e && 框.contains(e) && !e.closest("a, button, input, label, li[tabindex] .ant-select, .ant-select, [role=button]")) return { x, y };
      }
      return null;
    });
    await expect.poll(找空处, { timeout: 10_000 }).not.toBeNull(); // 弹窗和下拉还在动时会找不着，等停稳
    const 空处 = await 找空处();
    await page.mouse.click(空处!.x, 空处!.y);
    await expect.poll(() => page.locator(".ant-select-dropdown:not(.ant-select-dropdown-hidden)").count()).toBe(0);
    await 窗.getByRole("button", { name: "保存并推进" }).click();
    return 窗;
  };
  const 还差 = { 配了: ["需求", "需求类型"], 还差: ["需求", "需求类型"] };
  const 齐了 = { 配了: ["需求", "需求类型"], 还差: [] };
  const 记 = (page: import("playwright").Page, 名: string) => page.evaluate(n => ((window as unknown as Record<string, unknown[]>)[n] ?? []).length, 名);

  it("销售（服务端不自动推）：存完刷新后还差为空，只点一次就推进到下一节点，弹窗关了", async () => {
    const { page, errors } = await 一次开({ phase: "线索", node: "潜客培育", 必填: 还差 }, { phase: "线索", node: "潜客培育", 必填: 齐了 });
    try {
      const 窗 = await 填并存(page);
      await expect.poll(() => 记(page, "__改节点")).toBe(1);
      const 调 = await page.evaluate(() => (window as unknown as { __改节点: [string, { phase: string; node: string }][] }).__改节点[0]);
      expect(调[1]).toMatchObject({ phase: "线索", node: "线索验证" });
      await page.locator("#undo-host, .ant-message, .proj-inline-note").getByText("已推进到 线索验证").first().waitFor();
      await 窗.waitFor({ state: "hidden" });
      expect(await 记(page, "__改节点")).toBe(1);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);

  it("对照：下一格跨阶段（线索推进 → 商机）点一次就弹出「推过去就回不了上一阶段」确认框", async () => {
    const { page, errors } = await 一次开({ phase: "线索", node: "线索推进", 必填: 还差 }, { phase: "线索", node: "线索推进", 必填: 齐了 });
    try {
      await 填并存(page);
      await page.getByText("推过去就回不了上一阶段，确定？").waitFor();
      expect(await 记(page, "__改节点")).toBe(0);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);

  it("销售管理（服务端存完自动推）：存完直接关，不重复推进", async () => {
    const { page, errors } = await 一次开({ phase: "线索", node: "潜客培育", 必填: 还差 }, { phase: "线索", node: "线索验证", 必填: 齐了 });
    try {
      await page.evaluate(() => Reflect.set(window, "__画像回", { ok: true, 自动推到: ["线索验证"] }));
      const 窗 = await 填并存(page);
      await 窗.waitFor({ state: "hidden" });
      await page.waitForTimeout(600);
      expect(await 记(page, "__改节点")).toBe(0);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);

  /* T-0917：存成了、推没成要说清；别人先推走的不再多推一格 */
  const 停 = { phase: "线索", node: "潜客培育" };
  const 条 = (page: import("playwright").Page) => page.locator(".pd-note");
  for (const 宽 of [390, 1440]) {
    it(`${宽}：存成了但服务端没让推，写「已保存，没推进：原因」，不说推进成功`, async () => {
      const { page, errors } = await 一次开({ ...停, 必填: 还差 }, { ...停, 必填: 齐了 }, 宽);
      try {
        await page.evaluate(() => Reflect.set(window, "__改节点回", { ok: false, error: "这个项目刚被别人改过" }));
        await 填并存(page);
        await 条(page).getByText("已保存，没推进：这个项目刚被别人改过").waitFor();
        expect(await page.getByText("已推进到").count()).toBe(0);
        expect(await 记(page, "__改节点")).toBe(1);
        expect(errors).toEqual([]);
      } finally { await page.close(); }
    }, 60_000);

    it(`${宽}：字段没存成就不推，红字在那一格下面，主按钮在屏幕里`, async () => {
      const { page, errors } = await 一次开({ ...停, 必填: 还差 }, { ...停, 必填: 还差 }, 宽);
      try {
        await page.evaluate(() => Reflect.set(window, "__画像回", { ok: false, error: "没有权限改这一项" }));
        const 窗 = await 填并存(page);
        await 窗.locator('[data-required="需求"] [role="alert"]').getByText("没有权限改这一项").waitFor();
        await page.waitForTimeout(400);
        expect(await 记(page, "__改节点")).toBe(0);
        const 钮 = 窗.getByRole("button", { name: "保存并推进" });
        const 量 = async () => { const [框, 钮框] = await Promise.all([窗.boundingBox(), 钮.boundingBox()]); return { 左: 框!.x, 右: 框!.x + 框!.width, 钮底: 钮框!.y + 钮框!.height }; };
        const 平 = await 量();
        expect(平.左).toBeGreaterThanOrEqual(0);
        expect(平.右).toBeLessThanOrEqual(宽);
        expect(平.钮底).toBeLessThanOrEqual(900);
        if (宽 === 390) {
          // 软键盘占掉 340：主按钮还在键盘上面，点得到
          await page.evaluate(() => document.documentElement.style.setProperty("--kb-lift", "340px"));
          await expect.poll(async () => (await 量()).钮底).toBeLessThanOrEqual(900 - 340);
          // 框里那张卡贴到屏幕顶 8px、左右都在屏里、下沿不进键盘
          const 卡 = (await page.locator(".pd-fill-pop .ant-popover-container").boundingBox())!;
          expect(Math.round(卡.y)).toBe(8);
          expect(Math.round(卡.x)).toBe(8);
          expect(卡.x + 卡.width).toBeLessThanOrEqual(宽);
          expect(卡.y + 卡.height).toBeLessThanOrEqual(900 - 340);
          await 钮.click({ trial: true });
        }
        expect(errors).toEqual([]);
      } finally { await page.close(); }
    }, 60_000);
  }

  for (const [名, 后, 话] of [
    ["同阶段往前一格", { phase: "线索", node: "线索验证", 必填: 齐了 }, "已保存，没推进：项目已经到「线索 · 线索验证」了"],
    ["换了阶段", { phase: "商机", node: "方案报价", 必填: 齐了 }, "已保存，没推进：项目已经到「商机 · 方案报价」了"],
    ["有了结局", { ...停, result: "线索流失", 必填: 齐了 }, "已保存，没推进：项目已经是「"],
  ] as const) {
    it(`存的时候别人先动了（${名}）：说清楚，不接着再推一格`, async () => {
      const { page, errors } = await 一次开({ ...停, 必填: 还差 }, 后);
      try {
        await 填并存(page);
        await page.getByText(话).first().waitFor();
        await page.waitForTimeout(400);
        expect(await 记(page, "__改节点")).toBe(0);
        expect(errors).toEqual([]);
      } finally { await page.close(); }
    }, 60_000);
  }

  it("跨阶段确认框点了取消：写已保存、没推进", async () => {
    const { page, errors } = await 一次开({ phase: "线索", node: "线索推进", 必填: 还差 }, { phase: "线索", node: "线索推进", 必填: 齐了 });
    try {
      await 填并存(page);
      const 问 = page.getByRole("dialog").filter({ hasText: "推过去就回不了上一阶段" });
      await 问.getByRole("button", { name: /取\s*消/ }).click();
      await 条(page).getByText("已保存，没推进：你点了取消").waitFor();
      expect(await 记(page, "__改节点")).toBe(0);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);

  /* 去别处补：点「去项目附件」离开，附件那项补上后框自己再打开 */
  const 缺仨 = { 配了: ["需求", "需求类型", "项目方案"], 还差: ["需求", "需求类型", "项目方案"] };
  const 补上附件 = { ...缺仨, 还差: ["需求", "需求类型"] };
  const 项目附件 = { 合同: 0, 方案: 0, 其它: 0, 只读: false };
  const 刷 = (page: import("playwright").Page) => page.evaluate(() => (window as unknown as { __刷新: () => void }).__刷新());
  const 去附件 = async (后: object, 宽 = 1280, 点前?: (page: import("playwright").Page) => Promise<void>, 初: object = {}) => {
    const { page, errors } = await 一次开({ ...停, ...初, 项目附件, 必填: 缺仨 }, { ...停, 项目附件, ...后 }, 宽);
    await 点前?.(page);
    await page.locator(".proj-stage-acts").getByRole("button", { name: "完成节点" }).click();
    const 窗 = page.getByRole("dialog").filter({ hasText: "完成节点 · " });
    await 窗.locator('[data-required="需求"]').getByRole("combobox").click();
    await page.locator(".ant-select-dropdown:not(.ant-select-dropdown-hidden)").getByTitle("方向明晰", { exact: true }).click();
    await 窗.getByText("10 分钟内补上，这个框会自己再打开").waitFor();
    await 窗.getByRole("button", { name: "去项目附件" }).click();
    await 窗.waitFor({ state: "hidden" });
    return { page, errors, 窗 };
  };

  it("附件去别处补：补上后框自己再打开，已填的还在", async () => {
    const { page, errors, 窗 } = await 去附件({ 必填: 补上附件 }, 390);
    try {
      await 刷(page);
      await 窗.waitFor();
      expect(await 窗.locator('[data-required="需求"]').innerText()).toContain("方向明晰");
      expect(await 窗.locator('[data-required="项目方案"]').count()).toBe(0);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);

  it("附件补上时编辑框开着：补填框不叠上去，编辑框关了才打开", async () => {
    const { page, errors, 窗 } = await 去附件({ 必填: 补上附件 });
    try {
      await 编辑钮(page).click();
      const 编辑框 = page.locator(".ant-modal-wrap:visible");
      await 编辑框.waitFor();
      await 刷(page);
      await page.waitForTimeout(800);
      expect(await 窗.count()).toBe(0);
      await 编辑框.locator(".ant-modal-close").click();
      await 窗.waitFor();
      expect(await 编辑框.count()).toBe(0);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);

  it("附件补上时子组件自己的框开着：也等它关了才打开", async () => {
    const { page, errors, 窗 } = await 去附件({ 必填: 补上附件 });
    try {
      // 子组件的框页面这层不知道，只能从页面上看：放一个同样外形的
      await page.evaluate(() => { const d = document.createElement("div"); d.className = "ant-modal-wrap"; d.id = "别的框"; d.style.cssText = "position:fixed;inset:0"; document.body.append(d); });
      await 刷(page);
      await page.waitForTimeout(800);
      expect(await 窗.count()).toBe(0);
      await page.evaluate(() => { document.getElementById("别的框")!.style.display = "none"; });
      await 窗.waitFor();
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);

  const 两格 = { 成交钱: { contractAmount: 1000, contractCurrency: "CNY", depositAmount: null, depositCurrency: null, dealDemand: null, brokerFee: 100, otherFee: 50, 关着可开票: null } };
  const 就地填 = (page: import("playwright").Page, 名: string) => page.locator(`.proj-inline-edit[data-inline-field="${名}"] input`).first();
  it("附件传完时人已在别的格里打字：补填框不弹、字留在原格；连着跳两格也不弹，离开后才弹", async () => {
    const { page, errors, 窗 } = await 去附件({ ...两格, 必填: 补上附件 }, 1280, undefined, 两格);
    try {
      await page.getByRole("button", { name: "改其他费用", exact: true }).click();
      await 就地填(page, "其他费用").fill("");
      await 刷(page);
      await page.waitForTimeout(800);
      expect(await 窗.count()).toBe(0);
      await page.keyboard.type("345");
      expect(await 就地填(page, "其他费用").inputValue()).toBe("345");
      // 跳两格：按下时上一格先失焦，松手才开下一格，中间焦点是空的（往上跳：往下跳时上一格收起会把下一行顶上去，松手点不中）
      for (const 名 of ["居间费", "合同金额"]) {
        await page.getByRole("button", { name: `改${名}`, exact: true }).click({ delay: 150 });
        await 就地填(page, 名).waitFor();
        await page.waitForTimeout(800);
        expect(await 窗.count()).toBe(0);
        expect(await 就地填(page, 名).evaluate((x) => x === document.activeElement)).toBe(true);
      }
      await 就地填(page, "合同金额").blur();
      await 窗.waitFor();
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);

  it("附件补上时开着下拉或气泡：等它收了才打开", async () => {
    const { page, errors, 窗 } = await 去附件({ 必填: 补上附件 });
    try {
      await page.evaluate(() => { for (const 类 of ["ant-dropdown", "ant-popover"]) { const d = document.createElement("div"); d.className = 类; d.style.cssText = "position:fixed;top:0;left:0;width:9px;height:9px"; document.body.append(d); } });
      await 刷(page);
      await page.waitForTimeout(800);
      expect(await 窗.count()).toBe(0);
      await page.evaluate(() => document.querySelector("body > .ant-dropdown")!.classList.add("ant-dropdown-hidden"));
      await page.waitForTimeout(800);
      expect(await 窗.count()).toBe(0);
      await page.evaluate(() => document.querySelector("body > .ant-popover")!.classList.add("ant-popover-hidden"));
      await 窗.waitFor();
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);

  const 起 = 1_900_000_000_000;
  for (const [名, 后, 过, 弹] of [
    ["刚好 10 分钟：还弹", { 必填: 补上附件 }, 600_000, true],
    ["超过 10 分钟：不弹", { 必填: 补上附件 }, 600_001, false],
    ["换了节点：不弹", { node: "线索验证", 必填: 补上附件 }, 0, false],
    ["换了项目：不弹", { id: "另一个项目", 必填: 补上附件 }, 0, false],
    ["那一项从必填里去掉了：不弹", { 必填: { 配了: ["需求", "需求类型"], 还差: ["需求", "需求类型"] } }, 0, false],
  ] as const) {
    it(`附件去别处补，${名}`, async () => {
      const { page, errors, 窗 } = await 去附件(后, 1280, (page) => page.clock.setFixedTime(起));
      try {
        await page.clock.setFixedTime(起 + 过);
        await 刷(page);
        if (弹) await 窗.waitFor();
        else { await page.waitForTimeout(800); expect(await 窗.count()).toBe(0); }
        expect(errors).toEqual([]);
      } finally { await page.close(); }
    }, 60_000);
  }

  it("存过字段后取消签约日期框：「没推进」只写一遍", async () => {
    const { page, errors } = await 一次开({ ...停, 必填: 还差 }, { ...停, 必填: 齐了 });
    try {
      await page.evaluate((缺) => Reflect.set(window, "__改节点回", { ok: false, error: 缺 }), 进订单要签约日期话);
      await 填并存(page);
      await page.locator(".ant-modal-confirm").filter({ hasText: "先填签约日期" }).getByRole("button", { name: "先不推" }).click();
      await 条(page).getByText("已保存，没推进：进订单要先填签约日期").waitFor();
      expect((await 条(page).innerText()).match(/没推进：/g)).toHaveLength(1);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);
});
