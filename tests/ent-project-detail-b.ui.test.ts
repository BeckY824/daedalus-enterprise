/* 项目详情界面用例第 2 份（共 4 份）；桩、打包、打开页面见 helpers/project-detail-page.ts */
import { 选到 } from "./helpers/pick-option";
import { 展开缺项 } from "./helpers/miss-open";
import { 读全局样式 } from "./css-read";
import { describe, expect, it } from "vitest";
import { type Page } from "playwright";
import { 本人改公海话, 本人改沟通项目话, 本人改沟通过时话 } from "@/lib/enterprise/follow-edit-text";
import path from "node:path";
import { 装页面, browser, bundle, open, 卡标题, 不伸出, 覆盖, 本人行, 钟日, 页头钮, 节点们, 改节点记录, 头, 窗变量, 盖, 点空处 } from "./helpers/project-detail-page";

装页面();

/*
  11-26 审查：服务端拒回来的话被「改一格就清」收掉，保存键又能点、点了再报一次。
  客户进了公海、挂的项目记不了沟通：改一格不收、保存灰掉（这条再也改不成，点了只会再被拒）；
  服务端说过了 30 分钟（本地钟还没到点）：和本地计时到点一样——换本人改过时那句、草稿清掉、保存灰掉
*/
it("修改这条沟通被服务端拒：公海 / 项目那两句改一格不收、保存灰掉；「超过 30 分钟」当成到点，保存灰掉、草稿清掉", async () => {
  const { page, errors } = await 覆盖(1280, { 可改沟通: false, 可删沟通: false, followUps: [本人行("f1", Date.now() + 10 * 60_000, { content: "原来的内容" })] });
  try {
    await page.waitForFunction(() => !!document.querySelector("[aria-label=这条沟通的更多操作]"));
    const 窗 = page.getByRole("dialog").filter({ hasText: "修改这条沟通" });
    const 错 = 窗.locator(".pd-modal-err");
    const 存 = 窗.getByRole("button", { name: /保\s*存/ });
    const 开 = async () => {
      await page.getByRole("button", { name: "这条沟通的更多操作" }).first().click();
      await page.locator(".ant-dropdown:not(.ant-dropdown-hidden) .ant-dropdown-menu").getByText(/^修改（/).click();
      await 窗.waitFor();
    };
    for (const 话 of [本人改公海话, 本人改沟通项目话]) {
      await 开();
      await page.evaluate((x) => Reflect.set(window, "__改沟通回", { ok: false, error: x }), 话);
      await 存.click();
      await expect.poll(() => 错.innerText()).toBe(话);
      // 这条再也改不成：保存灰掉，悬停说为什么
      await expect.poll(() => 存.isDisabled()).toBe(true);
      expect(await 存.getAttribute("title")).toBe(话);
      await 窗.getByLabel("沟通内容").click();
      await page.keyboard.press("End");
      await page.keyboard.type("改", { delay: 20 });
      await page.waitForTimeout(300);
      expect(await 错.innerText()).toBe(话);
      expect(await 存.isDisabled()).toBe(true);
      // 关了再开（新的一个框）：从头来，保存又能点
      await 窗.getByRole("button", { name: /取\s*消/ }).click();
      await expect.poll(() => 窗.count()).toBe(0);
    }
    // 别的原因照旧一改就收，保存不灰
    await 开();
    expect(await 存.isDisabled()).toBe(false);
    await page.evaluate(() => Reflect.set(window, "__改沟通回", { ok: false, error: "网络连不上，请稍后再试" }));
    await 存.click();
    await expect.poll(() => 错.innerText()).toBe("网络连不上，请稍后再试");
    expect(await 存.isDisabled()).toBe(false);
    await 窗.getByLabel("沟通内容").click();
    await page.keyboard.type("再", { delay: 20 });
    await expect.poll(() => 错.count(), { timeout: 1000 }).toBe(0);
    await expect.poll(() => page.evaluate(() => Object.keys(localStorage).filter(k => k.includes("改项目沟通:f1")).length)).toBeGreaterThan(0);
    // 服务端说过了 30 分钟：换成本人改过时那句，保存灰掉，草稿清掉；再改一格也不收
    await page.evaluate((x) => Reflect.set(window, "__改沟通回", { ok: false, error: x }), 本人改沟通过时话);
    await 存.click();
    await expect.poll(() => 错.innerText()).toBe("已经超过提交后 30 分钟，这条不能再改了；没保存的改动已清掉");
    expect(await 存.isDisabled()).toBe(true);
    await expect.poll(() => page.evaluate(() => Object.keys(localStorage).filter(k => k.includes("改项目沟通:f1")).length)).toBe(0);
    await 窗.getByLabel("沟通内容").click();
    await page.keyboard.type("又", { delay: 20 });
    await page.waitForTimeout(300);
    expect(await 错.innerText()).toContain("已经超过提交后 30 分钟");
    // 灰掉以后没再交：公海、项目、网络、过时各一次
    expect(await page.evaluate(() => (Reflect.get(window, "__改沟通") as unknown[]).length)).toBe(4);
    expect(errors).toEqual([]);
  } finally { await page.evaluate(() => Reflect.deleteProperty(window, "__改沟通回")).catch(() => {}); await page.close(); }
});

it("没有改沟通的权限：「…」里只剩新建卡点（10-30 从行上收进来，11-12 由发卡点改名）", async () => {
  const { page, errors } = await 覆盖(1280, { 可改沟通: false });
  try {
    await page.getByRole("button", { name: "这条沟通的更多操作" }).first().click();
    const 菜单 = page.locator(".ant-dropdown:not(.ant-dropdown-hidden) .ant-dropdown-menu");
    await 菜单.waitFor();
    expect(new Set((await 菜单.locator(".ant-dropdown-menu-item").allInnerTexts()).map(t => t.trim()))).toEqual(new Set(["新建卡点"]));
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("下一步：有文字写文字、有时间跟在后面；老数据只有时间就只摆时间；记一条沟通要写下一步计划", async () => {
  const { page, errors } = await 覆盖(1280, { nextStepText: "周五前发报价单给对方采购", nextStepAt: 钟日(-31) });
  try {
    const 行 = page.locator(".proj-side").getByText("下一步", { exact: true }).locator("..");
    expect((await 行.innerText()).replace(/\s+/g, " ")).toContain(`周五前发报价单给对方采购 · ${钟日(-31)}`);
    await page.evaluate((nextStepAt) => (window as unknown as { __over: (x: unknown) => void }).__over({ nextStepText: null, nextStepAt }), 钟日(-31));
    await page.waitForFunction(() => !document.body.innerText.includes("周五前发报价单"));
    expect((await 行.innerText()).replace(/\s+/g, " ")).toContain(`下一步 ${钟日(-31)}`);
    await page.evaluate(() => (window as unknown as { __over: (x: unknown) => void }).__over({ nextStepText: "只写了一句", nextStepAt: null }));
    await page.getByText("只写了一句").waitFor();
    await page.getByTestId("follow-card-new").click();
    const 窗 = page.getByRole("dialog");
    await 窗.getByLabel("下一步计划").waitFor();
    expect(await 窗.getByLabel("下一步计划").getAttribute("maxlength")).toBe("100");
    // dt.follow（P-界面-34）：下一步时间默认 3 天后，「3 天后」快捷亮着，可改
    const 三天后 = await page.evaluate(() => { const d = new Date(); d.setDate(d.getDate() + 3); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; });
    expect(await 窗.getByLabel("下一步时间").inputValue()).toBe(`${三天后} 08:30`); // F-062：默认 3 天后 08:30
    expect(await 窗.getByRole("button", { name: "3 天后" }).getAttribute("aria-pressed")).toBe("true");
    const 明天 = 窗.getByRole("button", { name: /^明\s*天$/ });
    await 明天.click();
    expect(await 明天.getAttribute("aria-pressed")).toBe("true");
    expect(await 窗.getByRole("button", { name: "3 天后" }).getAttribute("aria-pressed")).toBe("false");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("组员记沟通（11-19 客户答复）：记一条沟通框不摆下一步计划、下一步时间，不写也能交；1024 / 1280 / 1366 框不横溢", async () => {
  for (const w of [1024, 1280, 1366]) {
    const { page, errors } = await 覆盖(w, { 能记沟通: true, 组员记沟通: true, 要下一步: true, nextStepText: "负责人定的" });
    try {
      await page.getByTestId("follow-card-new").click();
      const 窗 = page.getByRole("dialog");
      await 窗.getByText("沟通内容").first().waitFor();
      expect(await 窗.getByLabel("下一步计划").count()).toBe(0);
      expect(await 窗.getByLabel("下一步时间").count()).toBe(0);
      const 宽 = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
      expect(宽[0]).toBeLessThanOrEqual(宽[1]);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

it.each([375, 1024, 1280, 1366])("新建沟通的卡点（11-19）%ipx：默认「暂无卡点」只摆类型一格；选了类型出影响和阻碍原因、没有标题和卡在哪儿；没选原因点「保存」在原因格下写「请选阻碍原因」、不交；能打字新增；框不横溢", async (w) => {
  const { page, errors } = await 覆盖(w, { 能记沟通: true });
  try {
    await page.getByTestId("follow-card-new").click();
    const 窗 = page.getByRole("dialog");
    const 类型 = 窗.getByRole("combobox", { name: "卡点类型" });
    await 类型.waitFor();
    expect(await 窗.locator(".follow-blocker").innerText()).toContain("暂无卡点");
    // 暂无卡点：不带出影响、原因（不留卡点标识）；标题、卡在哪儿任何时候都没有
    expect(await 窗.getByRole("combobox", { name: "卡点影响" }).count()).toBe(0);
    expect(await 窗.getByRole("combobox", { name: "阻碍原因" }).count()).toBe(0);
    for (const l of ["卡点标题", "卡点描述"]) expect(await 窗.getByLabel(l).count()).toBe(0);
    await 窗.getByLabel("沟通内容").fill("聊了报价");
    await 窗.getByLabel("下一步计划").fill("周五前发报价单");
    const 记下 = 窗.getByRole("button", { name: /^保\s*存$/ });
    expect(await 记下.isDisabled()).toBe(false);
    await 选到(page, 类型, "中度卡点");
    const 影响 = 窗.getByRole("combobox", { name: "卡点影响" });
    const 原因 = 窗.getByRole("combobox", { name: "阻碍原因" });
    await 原因.waitFor();
    expect(await 影响.count()).toBe(1);
    // 影响照旧默认（占位写默认值）
    expect(await 窗.locator(".follow-blocker").innerText()).toContain("默认短期不影响");
    for (const l of ["卡点标题", "卡点描述"]) expect(await 窗.getByLabel(l).count()).toBe(0);
    // 没选原因：D4 起「保存」照样能点；点了在原因格下写「请选阻碍原因」、原因格标红、焦点落过去，不交
    expect(await 记下.isDisabled()).toBe(false);
    expect(await 窗.locator(".ant-modal-footer").innerText()).not.toContain("请选阻碍原因");
    await 记下.click();
    await 窗.locator('[data-fk="卡点原因"] .fm-err').waitFor();
    expect(await 窗.locator('[data-fk="卡点原因"] .fm-err').innerText()).toBe("请选阻碍原因");
    expect(await 窗.locator('[data-fk="卡点原因"] .ant-select-status-error').count()).toBe(1);
    await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('[data-fk="卡点原因"]'))).toBe(true);
    expect(await page.evaluate(() => Reflect.get(window, "__记沟通"))).toBeFalsy();
    // 框不横溢、卡点那几格不出框
    const 宽 = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
    expect(宽[0]).toBeLessThanOrEqual(宽[1]);
    const 框 = (await 窗.boundingBox())!;
    const 格们 = await 窗.locator(".follow-blocker").evaluate((el) => [...el.querySelectorAll(":scope > div > .ant-select, :scope .follow-blocker-row > .ant-select, :scope > div > div > .ant-select")].map((e) => { const r = e.getBoundingClientRect(); return [r.left, r.right]; }));
    expect(格们.length).toBe(3);
    for (const [左, 右] of 格们) {
      expect(左).toBeGreaterThanOrEqual(框.x - 1);
      expect(右).toBeLessThanOrEqual(框.x + 框.width + 1);
    }
    expect(await 窗.locator(".follow-blocker").evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
    // 选一个 + 打字新增一个（纯空格不算）
    await 选到(page, 原因, "价格");
    await page.keyboard.type("   ");
    await page.keyboard.press("Enter");
    await page.keyboard.type("自填一条原因");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Escape");
    // 选上了红字当场消失
    expect(await 窗.locator(".fm-err").count()).toBe(0);
    await 记下.click();
    await page.waitForFunction(() => Reflect.get(window, "__记沟通"));
    const 交 = await page.evaluate(() => (Reflect.get(window, "__记沟通") as unknown[][])[0][2]);
    expect(交).toEqual({ type: "中度卡点", impact: null, reasons: ["价格", "自填一条原因"] });
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("记一条沟通的卡点（11-19）：选了类型、挑了原因再换回「暂无卡点」，影响、原因收起并清空，记下时交的是暂无（不生成）", async () => {
  const { page, errors } = await 覆盖(1280, { 能记沟通: true });
  try {
    await page.getByTestId("follow-card-new").click();
    const 窗 = page.getByRole("dialog");
    const 类型 = 窗.getByRole("combobox", { name: "卡点类型" });
    await 类型.waitFor();
    await 选到(page, 类型, "重要卡点");
    const 原因 = 窗.getByRole("combobox", { name: "阻碍原因" });
    await 选到(page, 原因, "价格");
    await page.keyboard.press("Escape");
    await 选到(page, 类型, "暂无卡点");
    expect(await 原因.count()).toBe(0);
    expect(await 窗.getByRole("combobox", { name: "卡点影响" }).count()).toBe(0);
    // 换回暂无时原因一起清掉：再选类型，原因是空的、「记下」又灰着
    await 选到(page, 类型, "轻度卡点");
    await 原因.waitFor();
    expect(await 窗.locator(".follow-blocker .ant-select-selection-item").filter({ hasText: "价格" }).count()).toBe(0);
    await 选到(page, 类型, "暂无卡点");
    await 窗.getByLabel("沟通内容").fill("聊了报价");
    await 窗.getByLabel("下一步计划").fill("周五前发报价单");
    await 窗.getByRole("button", { name: /^保\s*存$/ }).click();
    await page.waitForFunction(() => Reflect.get(window, "__记沟通"));
    expect(await page.evaluate(() => (Reflect.get(window, "__记沟通") as unknown[][])[0][2])).toMatchObject({ type: "暂无卡点" });
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("R6 页头：只留项目转让 / 项目退回公海（11-12 改名），没有「更多」；⌘N 落到节点卡的「新增沟通」；企业版没有删除项目", async () => {
  const { page, errors } = await 覆盖(1280, { 可改沟通: true });
  try {
    // 11-01 用户：「和客户页一样，仅留转让项目，退回公海。其余的放回各模块。」；
    // 编辑项目在项目卡上（U-项目-05），企业版项目不能删（服务端早就拦，这里入口也去掉）
    const 钮 = await 页头钮(page);
    expect(钮[0]).toBe("项目转让");
    expect(钮.every(t => t === "项目转让" || t === "项目退回公海")).toBe(true);
    expect(await page.getByRole("button", { name: "项目的更多操作" }).count()).toBe(0);
    expect(await page.locator(".page-head-a .ant-btn-primary").count()).toBe(0);
    expect(await page.evaluate(() => (document.querySelector(".page-head-a button.ant-btn-primary:not([disabled])") ?? document.querySelector("button[data-cmd-new]:not([disabled])"))?.textContent?.replace(/\s/g, ""))).toBe("新增沟通");
    expect(await page.getByRole("button", { name: "删除项目" }).count()).toBe(0);
    expect(await page.getByText("删除这个项目？").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("[合并客户第二批 2a] 项目详情页「⋯」：服务端给了 并进 才摆「并进另一个项目」，点了经 merge-bridge 开框（种 并项目）；灰着的下面一行写原因；没给 合并口 不摆、也不出「⋯」", async () => {
  for (const 宽 of [1280, 390]) {
    const { page, errors } = await open(true, 宽);
    try {
      const 画 = (x: object, 口 = true) => page.evaluate(([v, k]) => (window as unknown as { __并: (x: unknown, k: boolean) => void }).__并(v, k as boolean), [x, 口] as const);
      await 画({ 并进: {} });
      const 更多 = page.getByRole("button", { name: "项目的更多操作" });
      await 更多.click();
      const 项 = page.locator(".ant-dropdown:not(.ant-dropdown-hidden) li.ant-dropdown-menu-item").filter({ hasText: "并进另一个项目" });
      expect(await 项.getAttribute("aria-disabled")).not.toBe("true");
      await 项.click();
      expect(await page.getByTestId("pm-probe").innerText()).toMatch(/^并项目\|p1/);
      await page.getByTestId("pm-probe").getByRole("button").click();
      await 画({ 并进: { 灰: "项目已经结束（成交），不能再并" } });
      await 更多.click();
      expect(await 项.getAttribute("aria-disabled")).toBe("true");
      expect(await 项.innerText()).toContain("项目已经结束（成交），不能再并");
      await page.keyboard.press("Escape");
      await 画({ 并进: {} }, false);
      await expect.poll(() => 更多.count()).toBe(0);
      await 画({ 并进: {} });
      await expect.poll(() => 更多.count()).toBe(1);
      await 画({ 并进: null });
      await expect.poll(() => 更多.count()).toBe(0);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
}, 60_000);

it("只摆「把同事的项目并进来」、不摆「并进另一个项目」时，点了也要开框（12-25：弹框原来只跟着另一项挂，点了没反应）", async () => {
  const { page, errors } = await open(true, 1280);
  try {
    await page.evaluate(() => (window as unknown as { __并: (x: unknown, k: boolean) => void }).__并({ 并进: null, 跨并: {} }, true));
    await page.getByRole("button", { name: "项目的更多操作" }).click();
    await page.locator(".ant-dropdown:not(.ant-dropdown-hidden) li.ant-dropdown-menu-item").filter({ hasText: "把同事的项目并进来" }).click();
    expect(await page.getByTestId("pm-probe").innerText()).toMatch(/^跨并项目\|p1/);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("项目退回公海（11-12 改名）：确认框叫「把项目退回公海？」，写明只退这个项目、客户不动", async () => {
  const { page, errors } = await 覆盖(1280, { 能放公海: true });
  try {
    await page.locator(".page-head-a").getByRole("button", { name: "项目退回公海" }).click();
    const 窗 = page.getByRole("dialog").filter({ hasText: "把项目退回公海？" });
    await 窗.waitFor();
    expect(await 窗.innerText()).toMatch(/只退这个项目/);
    expect(await 窗.innerText()).toContain("客户和客户负责人不动");
    expect(await 窗.getByRole("button", { name: /项目退回公海/ }).count()).toBe(1);
    expect(await 窗.innerText()).not.toContain("放回");
    expect(await page.getByText(/[放退]回线索公海？/).count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("T-0895 单条线索退回公海先选判断：没开开关不多一问；开着不选退不了，选了带判断；选「无效」转到判无效、不放回；判不了无效的说原因", async () => {
  const { page, errors } = await 覆盖(1280, { 能放公海: true, phase: "线索", node: "线索推进", 原因选项: { 回收: [], 无效: ["需求不存在", "其他"] } });
  try {
    const 开 = async () => {
      await page.locator(".page-head-a").getByRole("button", { name: "项目退回公海" }).click();
      const 窗 = page.getByRole("dialog").filter({ hasText: "把项目退回公海？" });
      await 窗.waitFor();
      return 窗;
    };
    const 关窗 = await 开();
    expect(await 关窗.getByRole("radiogroup").count()).toBe(0);
    await 关窗.getByRole("button", { name: /^取\s*消$/ }).click();
    await 关窗.waitFor({ state: "hidden" });
    await page.evaluate(() => { (window as unknown as { __放回预告: unknown }).__放回预告 = { 会挂起: 0, 已用: 0, 审批人: null, 线索判断: ["有效但不想跟", "无效", "需培育"] }; });
    const 窗 = await 开();
    await 窗.getByRole("radio", { name: "无效", exact: true }).waitFor();
    expect(await 窗.getByRole("button", { name: "项目退回公海" }).isDisabled()).toBe(true);
    await 窗.getByRole("radio", { name: "无效", exact: true }).click();
    await 窗.getByRole("button", { name: "去判无效" }).click();
    const 判 = page.getByRole("dialog").filter({ hasText: /判「.*」无效/ });
    await 判.waitFor();
    await 窗.waitFor({ state: "hidden" });
    expect(await 窗变量(page, "__放回")).toBe("[]");
    await 判.getByRole("button", { name: /^取\s*消$/ }).click();
    await 判.waitFor({ state: "hidden" });
    // 只能退、改不了进程的（上级代退）：选「无效」去不了，写明原因
    await page.evaluate(() => (window as unknown as { __over: (x: unknown) => void }).__over({ 能放公海: true, phase: "线索", node: "线索推进", 能改节点: false, 原因选项: { 回收: [], 无效: ["需求不存在", "其他"] } }));
    const 窗2 = await 开();
    await 窗2.getByRole("radio", { name: "无效", exact: true }).click();
    expect(await 窗2.getByRole("button", { name: "去判无效" }).isDisabled()).toBe(true);
    expect(await 窗2.innerText()).toContain("你判不了无效");
    await 窗2.getByRole("radio", { name: "需培育" }).click();
    await 窗2.getByRole("button", { name: "项目退回公海" }).click();
    await 窗2.waitFor({ state: "hidden" });
    const 放回 = JSON.parse(await 窗变量(page, "__放回")) as unknown[][];
    expect(放回).toHaveLength(1);
    expect(放回[0][2]).toBe("需培育");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("判无效和线索验证是同一个框：换标题换内容、不叠第二层；取消回到面板，叉掉整个框关掉、下次打开从面板起", async () => {
  const { page, errors } = await 覆盖(1280, { 提成: null });
  try {
    await page.evaluate(() => (window as unknown as { __over: (x: unknown) => void }).__over({ 提成: null, 线索验证: { 判定: "暂未判定", 待: null, 无效原因: null, 复核结果: null, 最终结果: null, 终验: null, 初判即终判: true, 叫法: "暂未验证", 我能: "初判", 痕: [] } }));
    const 开的 = page.locator(".ant-modal:visible");
    const 题 = () => 开的.locator(".ant-modal-title").allInnerTexts();
    await page.getByTestId("lead-verify-row").click();
    await page.getByTestId("lead-verify-invalid").click();
    await page.getByTestId("lead-verify-invalid-hint").waitFor();
    expect(await 题()).toEqual(["判为无效线索"]);
    expect(await page.locator(".ant-modal").count()).toBe(1);
    expect(await 开的.locator(".ant-btn-primary").isDisabled()).toBe(true);
    await 开的.getByRole("button", { name: /取\s*消/ }).click();
    await page.getByTestId("lead-verify-invalid").waitFor();
    expect(await 题()).toEqual(["线索验证"]);
    await page.getByTestId("lead-verify-invalid").click();
    await 开的.locator(".ant-modal-close").click();
    await page.waitForFunction(() => ![...document.querySelectorAll(".ant-modal-wrap")].some((e) => (e as HTMLElement).offsetParent !== null || getComputedStyle(e).display !== "none"));
    await page.getByTestId("lead-verify-row").click();
    await page.getByTestId("lead-verify-invalid").waitFor();
    expect(await 题()).toEqual(["线索验证"]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("R6 页头跟着权限：公海里能领的只剩「领取」；退回公海等复核时灰着说原因", async () => {
  const { page, errors } = await 覆盖(1280, { pooled: true, 能领取: true, 能放公海: false, 提成: null });
  try {
    expect(await 页头钮(page, ".ant-btn-primary")).toEqual(["领取"]);
    // 公海里的项目谁都改不了（可改 = 能改 && !pooled）：转让、退回都不摆；记沟通那几样在卡上
    expect(await 页头钮(page)).toEqual(["领取"]);
    await page.evaluate(() => (window as unknown as { __over: (x: unknown) => void }).__over({ 能放公海: true, 提成: null, 线索验证: { 判定: "初验无效", 待: "市场复核", 无效原因: null, 复核结果: null, 最终结果: null, 终验: null, 初判即终判: false, 叫法: "初验无效", 我能: null, 痕: [] } }));
    await page.waitForFunction(() => document.querySelector(".page-head-a")?.textContent?.includes("项目退回公海"));
    expect(await page.locator(".page-head-a").getByRole("button", { name: "项目退回公海" }).isDisabled()).toBe(true);
    // 11-01：项目卡上「线索验证」一行带当前结果，点开弹窗就是整个验证操作
    expect(await page.getByTestId("lead-verify-result").innerText()).toBe("初验无效");
    // 11-01 会议 §6：结果是纯字，不套 Tag 框
    expect(await page.getByTestId("lead-verify-row").locator(".ant-tag").count()).toBe(0);
    expect(await page.getByTestId("lead-verify-result").evaluate(e => e.tagName)).toBe("SPAN");
    expect(await page.getByTestId("lead-verify-nudge").count()).toBe(0);
    await page.getByTestId("lead-verify-row").click();
    const 窗 = page.getByRole("dialog").filter({ hasText: "线索验证" });
    await 窗.waitFor();
    expect(await 窗.getByTestId("lead-verify-pending").innerText()).toBe("等管理员复核");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

for (const 有约 of [true, false]) it(`T-1315 完成节点：${有约 ? "清掉了没到期的约，小条后面接一句" : "本来没约，不提"}`, async () => {
  const { page, errors } = await 覆盖(1280, {});
  try {
    await page.clock.setFixedTime(new Date(700 * 30 * 86_400_000));
    const 时间 = 有约 ? new Date(700 * 30 * 86_400_000 + 7 * 86_400_000).toISOString() : null;
    await page.evaluate((时间) => Reflect.set(window, "__改节点回", { ok: true, 变了: true, 原: { phase: "订单", node: "生产备货", result: null, 下一步文字: null, 下一步时间: 时间 } }), 时间);
    await page.locator(".proj-stage-acts").getByRole("button", { name: "完成节点" }).click();
    await page.getByText(/已推进到/).first().waitFor();
    expect(await page.getByText(/原来约的 .+ 已清掉，记得再约/).count()).toBe(有约 ? 1 : 0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("R6 弹窗：完成节点、改进程、改分配都能打开，标题带项目名；项目组卡上有「邀请」；「管理沟通」入口去掉了（M-权限-09）", async () => {
  const { page, errors } = await 覆盖(1280, { 可改沟通: true });
  try {
    const 头 = page.locator(".page-head-a");
    const 开 = async (按钮: string, 标题: string) => {
      await page.locator(".proj-side").getByRole("button", { name: 按钮 }).click();
      const 窗 = page.getByRole("dialog").filter({ hasText: 标题 });
      await 窗.waitFor();
      return 窗;
    };
    // 完成节点在阶段页签那一行；dt.stage（PR7b）起必填齐了一步推、不开框（框里的内容见 R5 线索那条）
    await page.locator(".proj-stage-acts").getByRole("button", { name: "完成节点" }).click();
    await expect.poll(() => 改节点记录(page)).toContain("物流运输");
    expect(await page.getByRole("dialog").filter({ hasText: "完成节点 · " }).count()).toBe(0);
    // 11-01 会议 §13：▼ 里删掉「改到别的进程」，只剩终止
    await page.getByRole("button", { name: "更多进程操作" }).click();
    await page.getByRole("menuitem").first().waitFor();
    expect(await page.getByRole("menuitem", { name: /改到别的进程/ }).count()).toBe(0);
    expect((await page.getByRole("menuitem").allInnerTexts()).some(t => t.includes("终止"))).toBe(true);
    await page.keyboard.press("Escape");
    await page.getByRole("menuitem").first().waitFor({ state: "hidden" });
    expect(await page.locator(".proj-side .ant-card").filter({ hasText: "项目组" }).getByRole("button", { name: /^邀\s*请$/ }).count()).toBe(1);
    const 窗 = await 开("改分配", "改提成分配");
    await 窗.getByRole("button", { name: /取\s*消/ }).click();
    await 窗.waitFor({ state: "hidden" });
    expect(await 头.getByRole("button", { name: "管理沟通" }).count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("11-01 会议 §13：节点图标前留一点间隔；D4（用户 11-21 定）「完成节点」浅绿底深绿字、右半「终止进程」白底；灰着整颗看得出灰", async () => {
  const { page, errors } = await open(true, 1280);
  try {
    const 间隔 = await page.locator(".proj-stage-node .proj-stage-mark").first().evaluate(e => parseFloat(getComputedStyle(e).marginInlineStart));
    expect(间隔).toBeGreaterThanOrEqual(4);
    const 色 = (v: string) => page.evaluate(v => { const s = document.createElement("span"); s.style.color = v; document.body.append(s); const c = getComputedStyle(s).color; s.remove(); return c; }, v);
    const 钮 = page.locator(".proj-stage-acts").getByRole("button", { name: "完成节点" });
    expect(await 钮.isDisabled()).toBe(false);
    const [底, 字] = await 钮.evaluate(e => [getComputedStyle(e).backgroundColor, getComputedStyle(e).color]);
    expect(底).toBe(await 色("var(--success-bg)"));
    expect(字).toBe(await 色("var(--success-text)"));
    // 一屏只留「新增沟通」一颗蓝实心：完成节点不是实心
    expect(await page.locator(".proj-stage-acts .ant-btn-primary").allInnerTexts()).toEqual(["新增沟通"]);
    // 12-25 一轮审看（灰底钮全站换掉）：右半不铺底
    expect(await page.getByRole("button", { name: "更多进程操作" }).evaluate(e => getComputedStyle(e).backgroundColor)).toBe("rgba(0, 0, 0, 0)");
    // 看别的阶段时停用：不铺底、次要字，悬停照旧写原因
    await page.locator(".proj-stage-tab").filter({ hasText: "线索" }).first().click();
    await page.waitForFunction(() => (document.querySelector(".proj-stage-acts .proj-done-btn") as HTMLButtonElement | null)?.disabled === true);
    const 灰钮 = page.locator(".proj-stage-acts .proj-done-btn").first();
    const [灰底, 灰字] = await 灰钮.evaluate(e => [getComputedStyle(e).backgroundColor, getComputedStyle(e).color]);
    expect(灰底).toBe(await 色("transparent"));
    expect(灰字).toBe(await 色("var(--text-muted)"));
    await page.locator(".proj-stage-acts .proj-stage-tip").first().hover();
    await page.locator(".ant-tooltip").filter({ hasText: /\S/ }).first().waitFor();
    // T-0456：键盘也读得到——外面那层能聚焦，读屏念的就是浮层那句
    const 灰壳 = page.locator(".proj-stage-acts .proj-stage-tip").first();
    expect(await 灰壳.getAttribute("tabindex")).toBe("0");
    expect((await 灰壳.getAttribute("aria-description"))?.trim()).toBeTruthy();
    await page.locator(".ant-tooltip").filter({ hasText: (await 灰壳.getAttribute("aria-description"))! }).first().waitFor();
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

/* 10-31 改版 R5：节点卡里三个阶段页签 + 「完成节点 ▼」「新增沟通」（M-节点-04）。节点按字典来，能去哪照 去处们 那一套。
   F-项目-19：页签不挂「当前阶段」，不在的阶段字灰着（is-away）；A-12：线索末尾「已转商机」、商机末尾「商机赢单」、订单末尾「交付结清」（11-01） */
const 阶段签 = (page: import("playwright").Page) =>
  page.locator(".proj-stage-tab").evaluateAll(ts => ts.map(t => `${t.getAttribute("aria-selected") === "true" ? "*" : ""}${t.textContent}`));

it("R5 阶段页签：三个页签、默认选所在阶段；进程按字典列，走过的打勾、当前的标「当前」；看别的阶段只能看", async () => {
  const { page, errors } = await open(true, 1280);
  try {
    expect(await page.locator(".proj-main .ant-progress").count()).toBe(0);
    expect(await 阶段签(page)).toEqual(["线索", "商机", "*订单"]);
    expect(await page.locator(".proj-stage-tab.is-away").count()).toBe(2);
    // 11-01 答复 #7：订单末尾也挂「交付结清」，没交付不打勾
    expect(await page.locator(".proj-stage-exit.is-todo").innerText()).toBe("交付结清");
    expect(await 节点们(page)).toEqual(["cur:生产备货", "todo:物流运输", "todo:安装实施", "todo:交付验收", "todo:尾款结算"]);
    expect(await page.locator(".proj-stage-node[aria-current=step]").innerText()).toContain("当前");
    // 「完成节点 ▼」「新增沟通」摆在页签那一行右边
    expect((await page.locator(".proj-stage-acts button").allInnerTexts()).map(t => t.trim())).toEqual(["完成节点", "", "新增沟通"]);
    await page.getByRole("tab", { name: "商机" }).click();
    expect(await 阶段签(page)).toEqual(["线索", "*商机", "订单"]);
    expect(await 节点们(page)).toEqual(["痛点挖掘", "方案敲定", "成交推进", "合同审批", "签订合同", "首款到账"].map(n => `done:${n}✓`));
    expect(await page.locator(".proj-stage-exit.is-done").innerText()).toBe("商机赢单");
    expect(await page.locator(".proj-stage-exit svg").count()).toBe(1);
    expect(await page.locator(".proj-stage-note").innerText()).toBe("「商机」阶段已经走完，只能看，不能改");
    // 键盘：Home 到线索，End 回订单
    await page.getByRole("tab", { name: "商机" }).press("Home");
    expect((await 阶段签(page))[0]).toBe("*线索");
    expect(await page.locator(".proj-stage-exit.is-done").innerText()).toBe("已转商机");
    await page.keyboard.press("End");
    expect((await 阶段签(page))[2]).toBe("*订单");
    expect(await page.evaluate(() => document.activeElement?.textContent)).toBe("订单");
    // 推进到下一阶段，页签跟着回到新的所在阶段
    await page.getByRole("tab", { name: "线索" }).click();
    await page.evaluate(() => (window as unknown as { __over: (x: unknown) => void }).__over({ phase: "商机", node: "合同审批" }));
    await page.waitForFunction(() => document.querySelector(".proj-stage-tab.is-on")?.textContent?.startsWith("商机"));
    expect(await 节点们(page)).toEqual(["done:痛点挖掘✓", "done:方案敲定✓", "done:成交推进✓", "cur:合同审批", "todo:签订合同", "todo:首款到账"]);
    expect(await page.locator(".proj-stage-exit.is-todo").innerText()).toBe("商机赢单");
    await page.getByRole("tab", { name: "订单" }).click();
    expect(await page.locator(".proj-stage-note").innerText()).toBe("还没到「订单」阶段，只能看，不能改");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("R5 完成节点 / 终止进程（M-节点-04/05）：必填齐了一步推一个节点、不开框（dt.stage，给撤销）；终止先确认，订单落到异常框、走终止项目进程", async () => {
  const { page, errors } = await open(true, 1280);
  try {
    await page.locator(".proj-stage-acts").getByRole("button", { name: "完成节点" }).click();
    await expect.poll(() => 改节点记录(page)).toContain("物流运输");
    expect(await page.getByRole("dialog").filter({ hasText: "完成节点 · " }).count()).toBe(0);
    // 终止：▼ → 终止进程（写着落到哪）→ 确认 → 订单进异常框；这一步还没改节点
    await page.evaluate(() => { (window as unknown as { __改节点: unknown[] }).__改节点 = []; });
    await page.getByRole("button", { name: "更多进程操作" }).click();
    const 项 = page.getByRole("menuitem", { name: /终止进程/ });
    expect(await 项.innerText()).toContain("落到「异常状态」");
    await 项.click();
    const 问 = page.getByRole("dialog").filter({ hasText: "终止进程？" });
    await 问.waitFor();
    await 问.getByRole("button", { name: /继\s*续/ }).click();
    await page.getByRole("dialog").filter({ hasText: "终止进程：进异常状态" }).waitFor();
    expect(await 改节点记录(page)).toBe("[]");
    expect(await page.evaluate(() => JSON.stringify((window as unknown as { __终止?: unknown[] }).__终止 ?? []))).toBe("[]");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("T-1295 异常框选纠纷取消 / 作废、这单要财务确认留下多少时补一句；别的类别、服务端没说要（财务关着、没签约）不显示", async () => {
  const { page, errors } = await open(true, 1280);
  try {
    const 话 = "留下多少由财务确认，确认后应收按留下的算。";
    for (const 要 of [true, false]) {
      await page.evaluate((要) => { const w = window as unknown as { __类别们: unknown; __over: (x: unknown) => void };
        w.__类别们 = [{ id: "dispute-cancel", name: "纠纷取消" }, { id: "void", name: "作废" }, { id: "stalled", name: "项目停滞" }];
        w.__over(要 ? { 财务板块: { 卡: {}, 取消要核: true, 没发批数: 2 } } : { 财务板块: undefined }); }, 要);
      await page.getByRole("button", { name: "更多进程操作" }).click();
      await page.getByRole("menuitem", { name: /终止进程/ }).click();
      await page.getByRole("dialog").filter({ hasText: "终止进程？" }).getByRole("button", { name: /继\s*续/ }).click();
      const 框 = page.getByRole("dialog").filter({ hasText: "终止进程：进异常状态" });
      await 框.waitFor();
      for (const [类, 有] of [["纠纷取消", 要], ["项目停滞", false], ["作废", 要]] as const) {
        await 选到(page, 框.getByRole("combobox", { name: "异常类别" }), new RegExp(`^${类}$`));
        await expect.poll(() => 框.getByText(话).count(), { message: `${要}·${类}`, timeout: 10_000 }).toBe(有 ? 1 : 0);
        expect(await 框.getByText("还有 2 批没发出，取消后会通知经手的人先停下。").count(), `批数·${要}·${类}`).toBe(有 ? 1 : 0);
      }
      await 框.getByRole("button", { name: /取\s*消/ }).last().click();
      await 框.waitFor({ state: "hidden" });
    }
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it.each([
  ["改成了（变了）：服务端回话已带整页，不再自己刷", true, 0],
  ["没变：照旧刷新", false, 1],
])("T-0854 完成节点与撤销 %s", async (_名, 变了, 每次刷) => {
  const { page, errors } = await open(true, 1280);
  try {
    const 刷 = () => page.evaluate(() => (window as unknown as { __刷数: number }).__刷数);
    await page.evaluate(v => {
      const w = window as unknown as { __刷数: number; __刷新: () => void; __改节点回: unknown };
      w.__刷数 = 0; w.__刷新 = () => { w.__刷数++; };
      w.__改节点回 = { ok: true, 变了: v };
    }, 变了);
    await page.locator(".proj-stage-acts").getByRole("button", { name: "完成节点" }).click();
    const 条 = page.locator("#undo-host");
    await 条.getByRole("button", { name: /撤销/ }).waitFor();
    expect(await 刷()).toBe(每次刷);
    await 条.getByRole("button", { name: /撤销/ }).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __改节点?: unknown[] }).__改节点?.length)).toBe(2);
    await expect.poll(() => 条.getByRole("button", { name: /撤销/ }).count()).toBe(0);
    expect(await 刷()).toBe(每次刷 * 2);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("R5 线索（M-节点-05/09）：完成节点一次一个节点；最后一个节点完成写「已转商机，进到 商机·痛点挖掘」；终止落到线索流失；缺必填列出来", async () => {
  const { page, errors } = await open(true, 1280);
  try {
    // dt.stage 起没缺必填一步推、不开框：这里给一项还差，看框里写推到哪
    const 框字 = async () => {
      await page.locator(".proj-stage-acts").getByRole("button", { name: "完成节点" }).click();
      const 窗 = page.getByRole("dialog").filter({ hasText: "完成节点 · " });
      await 窗.waitFor();
      const 字 = (await 窗.innerText()).replace(/\s+/g, " ");
      await 窗.getByRole("button", { name: /取\s*消|去补齐/ }).click();
      await 窗.waitFor({ state: "hidden" });
      return 字;
    };
    await page.evaluate(() => (window as unknown as { __over: (x: unknown) => void }).__over({ phase: "线索", node: "潜客培育", 必填: { 配了: ["金额"], 还差: ["金额"] } }));
    await page.waitForFunction(() => document.querySelector(".proj-stage-tab.is-on")?.textContent?.startsWith("线索"));
    expect(await page.locator(".proj-stage-exit.is-todo").innerText()).toBe("已转商机");
    expect(await 框字()).toContain("下一节点：线索验证");
    // 必填拦截记录（11-23）：还差必填、补填框弹出 = 记一次被拦（交项目 id，服务端自己算还差）
    expect(await page.evaluate(() => (window as unknown as { __被拦?: unknown[][] }).__被拦?.length ?? 0)).toBe(1);
    await page.getByRole("button", { name: "更多进程操作" }).click();
    expect(await page.getByRole("menuitem", { name: /终止进程/ }).innerText()).toContain("落到「线索流失」");
    await page.keyboard.press("Escape");
    await page.evaluate(() => (window as unknown as { __over: (x: unknown) => void }).__over({ phase: "线索", node: "线索推进", 必填: { 配了: ["金额"], 还差: ["金额"] } }));
    await page.waitForFunction(() => document.querySelector(".proj-stage-node.is-cur")?.textContent?.startsWith("线索推进"));
    expect(await 框字()).toContain("已转商机，进到 商机·痛点挖掘");
    // 销售缺必填：框里列出来，没有推进按钮
    await page.evaluate(() => (window as unknown as { __over: (x: unknown) => void }).__over({ phase: "线索", node: "线索推进", 必填: { 配了: ["金额"], 还差: ["金额"] } }));
    await page.locator(".proj-stage-acts").getByRole("button", { name: "完成节点" }).click();
    const 窗 = page.getByRole("dialog").filter({ hasText: "完成节点 · " });
    await 窗.waitFor();
    expect(await 窗.locator(".proj-miss-list li").count()).toBe(1);
    expect(await 窗.getByRole("button", { name: /确认推进|仍要推进/ }).count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it.each([1280, 1024])("dt.stage %ipx：缺必填点完成节点，补填框长在按钮下面（不盖整页的弹窗），焦点进框，Esc / 取消收起", async (w) => {
  const { page, errors } = await open(true, w);
  try {
    await page.evaluate(() => (window as unknown as { __over: (x: unknown) => void }).__over({ phase: "线索", node: "潜客培育", 必填: { 配了: ["金额"], 还差: ["金额"] } }));
    await page.waitForFunction(() => document.querySelector(".proj-stage-tab.is-on")?.textContent?.startsWith("线索"));
    const 钮 = page.locator(".proj-stage-acts").getByRole("button", { name: "完成节点" });
    expect(await 钮.getAttribute("aria-haspopup")).toBe("dialog");
    await 钮.click();
    const 窗 = page.getByRole("dialog").filter({ hasText: "完成节点 · " });
    await 窗.waitFor();
    expect(await 钮.getAttribute("aria-expanded")).toBe("true");
    // 锚在按钮上：不是遮整页的模态框
    expect(await 窗.getAttribute("aria-modal")).not.toBe("true");
    const 钮盒 = (await 钮.boundingBox())!, 窗盒 = (await 窗.boundingBox())!;
    expect(窗盒.y).toBeGreaterThanOrEqual(钮盒.y + 钮盒.height - 1);
    expect(窗盒.y - (钮盒.y + 钮盒.height)).toBeLessThan(40);
    expect(窗盒.x).toBeGreaterThanOrEqual(0);
    expect(窗盒.x + 窗盒.width).toBeLessThanOrEqual(w);
    expect(窗盒.x + 窗盒.width).toBeGreaterThan(钮盒.x);
    await page.waitForFunction(() => !!document.activeElement?.closest("[role=dialog]")?.textContent?.includes("完成节点 · "));
    // 框开着：正着、倒着 Tab 都在框里打转，不跑到背后的页面
    const 在框里 = () => page.evaluate(() => !!document.activeElement?.closest(".pd-fill-pop"));
    for (const 键 of ["Tab", "Shift+Tab"]) for (let i = 0; i < 14; i++) { await page.keyboard.press(键); expect(await 在框里(), `${键} 第 ${i + 1} 下`).toBe(true); }
    await page.keyboard.press("Escape");
    await 窗.waitFor({ state: "hidden" });
    expect(await 钮.getAttribute("aria-expanded")).toBe("false");
    const 回到钮 = () => page.waitForFunction(() => document.activeElement?.textContent?.trim() === "完成节点" && !!document.activeElement.closest(".proj-stage-acts"));
    await 回到钮();
    await 钮.click();
    await 窗.waitFor();
    await 窗.getByRole("button", { name: /取\s*消|去补齐/ }).click();
    await 窗.waitFor({ state: "hidden" });
    await 回到钮();
    expect(await 改节点记录(page)).toBe("[]");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("R5 有结局 / 不能改进程：有结局换成「改回进程」、没有完成节点；不能改进程时节点卡写原因、只剩新增沟通", async () => {
  const { page, errors } = await open(true, 1280);
  try {
    await page.evaluate(() => (window as unknown as { __over: (x: unknown) => void }).__over({ result: "异常状态", exceptionReason: "客户暂停" }));
    await page.locator(".proj-stage-node.is-cur .ant-tag").waitFor();
    expect(await page.getByRole("button", { name: "完成节点" }).count()).toBe(0);
    expect(await page.locator(".proj-stage-acts").getByRole("button", { name: "改回进程" }).count()).toBe(1);
    await page.evaluate(() => (window as unknown as { __over: (x: unknown) => void }).__over({ result: "交付结清" }));
    await page.waitForFunction(() => document.querySelectorAll(".proj-stage-node.is-done").length === 5);
    expect(await page.locator(".proj-stage-exit.is-done").innerText()).toBe("交付结清");
    // 客户整体进了公海（交付结清项目 pooledAt 仍空）：「改回进程」灰着、悬停写为什么（同别的推不了的按钮），不再一声不吭藏掉；服务端 改节点 同样拦
    await page.evaluate(() => (window as unknown as { __over: (x: unknown) => void }).__over({ result: "交付结清", 客户在公海: true }));
    await page.waitForFunction(() => [...document.querySelectorAll<HTMLButtonElement>(".proj-stage-acts button")].some(b => b.textContent === "改回进程" && b.disabled));
    await page.locator(".proj-stage-acts .proj-stage-tip").filter({ hasText: "改回进程" }).hover();
    await page.locator(".ant-tooltip").filter({ hasText: "这位客户在公海里，先领取或分配，再改回进程" }).first().waitFor();
    await page.mouse.move(0, 0);
    await page.evaluate(() => (window as unknown as { __over: (x: unknown) => void }).__over({ result: "交付结清", 客户在公海: false }));
    await page.waitForFunction(() => [...document.querySelectorAll<HTMLButtonElement>(".proj-stage-acts button")].some(b => b.textContent === "改回进程" && !b.disabled));
    await page.evaluate(() => (window as unknown as { __over: (x: unknown) => void }).__over({ 能改节点: false }));
    await page.waitForFunction(() => ![...document.querySelectorAll(".proj-stage-acts button")].some(b => b.textContent === "改回进程"));
    expect((await page.locator(".proj-stage-acts button").allInnerTexts()).map(t => t.trim())).toEqual(["新增沟通"]);
    expect(await page.locator(".proj-main").getByRole("button", { name: /^下一步/ }).count()).toBe(0);
    // 11-01 权限只认业务角色：企业版文案不再提老板 / 主管
    expect(await page.locator(".proj-main").innerText()).toContain("只有项目负责人能改，其他人只能看");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it.each([1024, 800])("R5 %ipx：页签不横向溢出；进程是分段滑块、一排自己横滚，当前那格滚到看得见；当前进程橙点呼吸，减少动态效果时不动", async (w) => {
  const { page, errors } = await open(true, w);
  try {
    await page.evaluate(() => (window as unknown as { __over: (x: unknown) => void }).__over({ phase: "商机", node: "合同审批", name: "长".repeat(40) }));
    await page.waitForFunction(() => document.querySelector(".proj-stage-node.is-cur")?.textContent?.startsWith("合同审批"));
    // 10-31 用户：进程不用一屏摆全、能左右移——这一排本来就比卡宽（每块定宽），所以只量外面那两层不伸出，这一排改成量「自己横滚」
    const 伸出 = await page.locator(".proj-stages, .proj-stage-tabs").evaluateAll(es => es.filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.className));
    expect(伸出).toEqual([]);
    const 排 = page.locator(".proj-stage-nodes");
    expect(await 排.evaluate(e => getComputedStyle(e).overflowX)).toBe("auto");
    // 11-12 分段滑块：每格等宽、不小于最小宽度（放不下就横滚，不挤扁）
    const 宽们 = await page.locator(".proj-stage-node").evaluateAll(ns => ns.map(n => Math.round(n.getBoundingClientRect().width)));
    expect(new Set(宽们).size).toBe(1);
    expect(宽们[0]).toBeGreaterThanOrEqual(136);
    // 打开时「当前」那块整个露在这一排可见范围里
    const 露 = await 排.evaluate(ol => {
      const a = ol.getBoundingClientRect(), b = ol.querySelector("[aria-current=step]")!.getBoundingClientRect();
      return b.left >= a.left - 1 && b.right <= a.right + 1;
    });
    expect(露).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const 动画 = () => page.locator(".proj-stage-node.is-cur .proj-stage-mark").evaluate(e => getComputedStyle(e).animationName);
    expect(await 动画()).toBe("proj-stage-breath");
    await page.emulateMedia({ reducedMotion: "reduce" });
    expect(await 动画()).toBe("none");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("R6 关联：页头没有关联入口，关联客户 / 关联联系人卡头各自有「关联」（11-01 放回各模块）", async () => {
  const { page, errors } = await open(true, 1280);
  try {
    await page.evaluate(() => (window as unknown as { __relate: (x: boolean) => void }).__relate(true));
    await page.getByText("关联客户（3）").waitFor();
    expect(await page.locator(".page-head-a").getByRole("button", { name: /关联/ }).count()).toBe(0);
    expect(await page.locator(".proj-side").getByRole("button", { name: "关联一家客户" }).count()).toBe(1);
    expect(await page.locator(".proj-side").getByRole("button", { name: "关联一位联系人" }).count()).toBe(1);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it.each([1024, 800])("R6 %ipx：页头按钮折行不出屏、标题不被挤没；每个按钮点得中", async (w) => {
  const { page, errors } = await 覆盖(w, { 可改沟通: true });
  try {
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const 题 = (await page.locator(".proj-wrap .page-head h1").boundingBox())!;
    expect(题.width).toBeGreaterThan(w / 4);
    for (const b of await page.locator(".page-head-a button").all()) {
      const box = (await b.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(w);
      const 点中 = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest("button")?.textContent ?? "", [box.x + box.width / 2, box.y + box.height / 2]);
      expect(点中).toBe(await b.textContent());
    }
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

/* 10-31：画像各项、需求状态、关联里的角色 / 立场没填时写灰字（只是显示）；11-04 用户：灰字统一改「—」，单选、多选下拉第一项都是「—」，选了回到没填 */
const 画像卡 = (page: import("playwright").Page) => page.locator(".ant-card").filter({ has: page.locator(".proj-profile") }).first();
async function 开画像(能改: boolean) {
  const { page, errors } = await open(true);
  await page.evaluate(x => (window as unknown as { __画像: (x: boolean) => void }).__画像(x), 能改);
  await 画像卡(page).waitFor();
  return { page, errors };
}
it("画像只读：十二项都在、按序；空的（含需求类型、需求状态）写灰字「—」；关联里空的角色 / 立场 / 身份也写「—」；页上不再出现「暂未确认」", async () => {
  const { page, errors } = await 开画像(false);
  try {
    const 卡 = 画像卡(page);
    expect(await 卡.locator(".proj-profile-key").allInnerTexts()).toEqual(["预算能力", "价格感知", "决策链路", "需求状态", "需求类型", "采购周期", "产品匹配", "价值认同", "决策触达", "竞品信息", "部署条件", "场地现状"]);
    // 只读：每行就是名字 + 一段字（没有笔、没有下拉）
    const 值 = await 卡.locator(".proj-profile-row > :nth-child(2)").allInnerTexts();
    expect(值).toEqual(["预算充足", "—", "—", "—", "—", "半年", "—", "—", "—", "无竞品·我方独家", "—", "—"]);
    // 灰字：和正文色不一样
    const [灰, 正] = await Promise.all([卡.locator(".unconfirmed").first().evaluate(e => getComputedStyle(e).color), 卡.locator(".proj-profile-row > :nth-child(2)").first().evaluate(e => getComputedStyle(e).color)]);
    expect(灰).not.toBe(正);
    // 关联只读：王总没角色、没立场；同事的客户没身份
    const 关联卡 = page.locator(".proj-side .ant-card").filter({ hasText: /关联(客户|联系人)（/ });
    expect(await 关联卡.locator(".unconfirmed").count()).toBeGreaterThanOrEqual(3);
    expect(await page.getByText("暂未确认").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
it("AI 补画像记录：默认只露最近 1 条，「展开更多（N）」看其余；本人带自动推进的写「不能撤」，别人的只读写某某确认", async () => {
  const { page, errors } = await open(true);
  const 项 = [{ 键: "budgetLevel", 名: "预算能力", 旧文: "—", 新文: "预算充足" }];
  const 记 = [
    { 号: "n1", at: `${钟日(-3)}T10:00:00.000Z`, 谁名: "我", 本人: true, 可撤: true, 画像项: 项, 项态: {} },
    { 号: "n2", at: `${钟日(-4)}T10:00:00.000Z`, 谁名: "我", 本人: true, 可撤: false, 画像项: 项, 项态: {}, 客户: "c1", 指引: { 改过: {}, 推进: "画像项可在项目画像里逐项直接改；节点要退回，请在项目看板（先切到看板）把这张卡往前一列拖（项目负责人或系统管理员能改，只能在同一大阶段内往前退，跨阶段不能退）" } },
    { 号: "n3", at: `${钟日(-5)}T10:00:00.000Z`, 谁名: "同事甲", 本人: false, 可撤: true, 画像项: 项, 项态: { budgetLevel: "回原值" } },
  ];
  await page.evaluate((r) => { Reflect.set(window, "__补记录们", r); (window as unknown as { __画像: (x: boolean) => void }).__画像(true); }, 记);
  try {
    const 卡 = 画像卡(page);
    await 卡.locator("[data-testid=profile-ai-rec]").first().waitFor();
    expect(await 卡.locator("[data-testid=profile-ai-rec]").count()).toBe(1);
    expect(await 卡.locator("[data-testid=profile-ai-more]").innerText()).toContain("展开更多（2）");
    await 卡.locator("[data-testid=profile-ai-more]").click();
    expect(await 卡.locator("[data-testid=profile-ai-rec]").count()).toBe(3);
    expect(await 卡.locator("[data-testid=prof-undo-push]").innerText()).toContain("这次写入已自动推进了节点，整次不能撤");
    expect(await 卡.locator("[data-testid=prof-undo-hint-push]").innerText()).toContain("画像项可在项目画像里逐项直接改");
    expect(await 卡.locator("[data-testid=prof-undo-hint-push] a", { hasText: "项目画像" }).getAttribute("href")).toBe("/customers/c1?project=p1");
    const 三 = 卡.locator("[data-testid=profile-ai-rec]").nth(2);
    expect(await 三.innerText()).toContain("同事甲确认");
    expect(await 三.innerText()).toContain("已改回原值");
    expect(await 三.locator("button").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
it("画像能改（看 → 点了改）：单选、多选下拉第一项「—」，选了就存空、回到没填；空着再选「—」不存", async () => {
  const { page, errors } = await 开画像(true);
  try {
    const 卡 = 画像卡(page);
    const 行 = (名: string) => 卡.locator(".proj-profile-row").filter({ has: page.locator(".proj-profile-key", { hasText: new RegExp(`^${名}$`) }) });
    const 项 = page.locator(".ant-select-dropdown:visible .ant-select-item-option");
    const 收起 = () => page.waitForFunction(() => ![...document.querySelectorAll(".ant-select-dropdown")].some(e => (e as HTMLElement).offsetParent && !e.className.includes("hidden")));
    const 存了几次 = () => page.evaluate(() => ((window as unknown as { __画像存?: unknown[] }).__画像存 ?? []).length);
    // 采购周期（半年）：点一行展开下拉，第一项「—」，选了存 null、回到「—」
    await 行("采购周期").locator(".proj-inline").click();
    await 项.first().waitFor();
    // 下拉还在展开动画里时 :visible 偶尔一项都抓不到（CI 负载高时拿到过 []），轮询到稳
    await expect.poll(async () => (await 项.allInnerTexts()).slice(0, 6)).toEqual(["—", "一年", "半年", "三月", "次月", "本月成交"]);
    await 项.first().click();
    await expect.poll(存了几次).toBe(1);
    expect(await page.evaluate(() => (window as unknown as { __画像存: unknown[][] }).__画像存[0])).toEqual(["p1", { purchaseCycle: null }]);
    await expect.poll(() => 行("采购周期").locator(".proj-inline-val").innerText()).toBe("—");
    // 已经空着的场地现状再选「—」：不存
    await 收起();
    await 行("场地现状").locator(".proj-inline").click();
    await 项.first().waitFor();
    await expect.poll(async () => (await 项.allInnerTexts())[0]).toBe("—");
    await 项.first().click();
    await page.waitForTimeout(200);
    expect(await 存了几次()).toBe(1);
    await page.keyboard.press("Escape");
    await 收起();
    // 多选「需求类型」（11-04）：第一项也是「—」
    await 行("需求类型").locator(".proj-inline").click();
    await expect.poll(async () => (await 项.allInnerTexts())[0]).toBe("—");
    await page.keyboard.press("Escape");
    await 收起();
    // 关联能改：立场下拉占位「—」、第一项「—」
    const 立场 = page.getByRole("combobox", { name: /姓名暂未核实 的项目立场$/ });
    expect(await 立场.count()).toBe(1);
    expect(await 立场.locator("xpath=ancestor::*[contains(@class,'ant-select')][1]").locator(".ant-select-placeholder").innerText()).toBe("—");
    await 立场.click();
    expect(await page.locator(".ant-select-dropdown:visible .ant-select-item-option").first().innerText()).toBe("—");
    await page.keyboard.press("Escape");
    await 收起();
    // 关联多选：张三的角色选满了，勾第一项「—」= 全清空、存 roles: []
    const 角色 = page.getByRole("combobox", { name: /张先生 的项目角色$/ });
    await 角色.click();
    const 角色项 = page.locator(".ant-select-dropdown:visible .ant-select-item-option");
    await expect.poll(async () => (await 角色项.allInnerTexts())[0]).toBe("—");
    // 下拉带进场动画、多选打开时还会滚到已选项：等动画收完再点，不然会点到第二项（11-04 本机 3 次挂 1 次）
    await page.waitForFunction(() => { const d = [...document.querySelectorAll(".ant-select-dropdown")].filter(e => (e as HTMLElement).offsetParent && !e.className.includes("hidden")); return d.length === 1 && !/(appear|enter)/.test(d[0].className); });
    await 角色项.first().click();
    await page.waitForFunction(() => ((window as unknown as { __角色存?: unknown[] }).__角色存 ?? []).length === 1);
    expect(await page.evaluate(() => (window as unknown as { __角色存: unknown[][] }).__角色存[0])).toEqual(["p1", "k1", { roles: [] }]);
    await page.keyboard.press("Escape");
    await 收起();
    // 客户身份同理：第一家选满四个身份，勾「—」= 存 []
    const 身份 = page.getByRole("combobox", { name: /的项目身份$/ }).first();
    await 身份.click();
    const 身份项 = page.locator(".ant-select-dropdown:visible .ant-select-item-option");
    await expect.poll(async () => (await 身份项.allInnerTexts())[0]).toBe("—");
    // 下拉带进场动画、多选打开时还会滚到已选项：等动画收完再点，不然会点到第二项（11-04 本机 3 次挂 1 次）
    await page.waitForFunction(() => { const d = [...document.querySelectorAll(".ant-select-dropdown")].filter(e => (e as HTMLElement).offsetParent && !e.className.includes("hidden")); return d.length === 1 && !/(appear|enter)/.test(d[0].className); });
    await 身份项.first().click();
    await page.waitForFunction(() => ((window as unknown as { __身份存?: unknown[] }).__身份存 ?? []).length === 1);
    expect(await page.evaluate(() => (window as unknown as { __身份存: unknown[][] }).__身份存[0])).toEqual(["p1", "c1", []]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

/* 10-31 会议 1.0（U-项目-01/04/07、F-项目-18）：左栏瀑布流、可收的沟通 / 卡点、顶部搜索、附件合一块、转让改确认框 */
const 沟通两条 = [
  { id: "f1", type: "PHONE", content: "约了下周三现场看样", occurredAt: `${钟日(-60)}T00:00:00.000Z`, who: "组长甲", node: "生产备货", code: "FUL0001", 提醒: null },
  { id: "f2", type: "PHONE", content: "对方要重新报价", occurredAt: `${钟日(-58)}T00:00:00.000Z`, who: "组员丙", node: "生产备货", code: "FUL0002", 提醒: null,
    附件: [{ id: "a1", name: "通话录音.mp3", mime: "audio/mpeg", size: 2048, width: null, height: null, createdAt: `${钟日(-58)}T00:00:00.000Z`, 有文件: true }] },
];

it("U-项目-01/04：沟通默认摊开、卡点默认收起，点卡头最右的钮开合；搜索框有词时两块都摊开、只列对得上的", async () => {
  const { page, errors } = await 覆盖(1280, { followUps: 沟通两条 });
  try {
    expect(await 头(page, "project-follow").getAttribute("aria-expanded")).toBe("true");
    expect(await 头(page, "project-blockers").getAttribute("aria-expanded")).toBe("false");
    expect(await page.locator("#project-blockers-body").isVisible()).toBe(false);
    await 头(page, "project-blockers").click();
    expect(await 头(page, "project-blockers").getAttribute("aria-expanded")).toBe("true");
    expect(await page.locator("#project-blockers-body").isVisible()).toBe(true);
    await 头(page, "project-follow").click();
    // dt.fold（PR7b）：收起有一段高度过渡，收完才藏
    await expect.poll(() => page.locator("#project-follow-body").isVisible()).toBe(false);
    // 搜索框在当前进程下面、沟通上面
    const 框 = page.getByRole("textbox", { name: "搜这个项目的沟通、卡点" });
    const [进程盒, 搜盒, 沟通盒] = await Promise.all([page.locator(".proj-main > .ant-card").first().boundingBox(), 框.boundingBox(), page.locator("#project-follow").boundingBox()]);
    expect(搜盒!.y).toBeGreaterThan(进程盒!.y);
    expect(沟通盒!.y).toBeGreaterThan(搜盒!.y);
    await 框.fill("报价");
    await page.getByText("沟通（搜到 1）").waitFor();
    expect(await page.locator(".proj-follow-row").count()).toBe(1);
    expect(await page.locator(".proj-follow-row").innerText()).toContain("对方要重新报价");
    expect(await 头(page, "project-follow").isDisabled()).toBe(true);
    expect(await 头(page, "project-follow").getAttribute("aria-expanded")).toBe("true");
    // 两个词都得对上；谁记的、附件名也算
    await 框.fill("组长甲 看样");
    await page.getByText("沟通（搜到 1）").waitFor();
    expect(await page.locator(".proj-follow-row").innerText()).toContain("约了下周三现场看样");
    await 框.fill("录音");
    await page.waitForFunction(() => document.querySelector(".proj-follow-row")?.textContent?.includes("对方要重新报价"));
    await 框.fill("没有这个词");
    await page.getByText("没有对得上「没有这个词」的沟通").waitFor();
    expect(await page.getByText("卡点（搜到 0）").count()).toBe(1);
    await 框.fill("");
    await page.getByText("沟通（2）").waitFor();
    // 清了词回到原来的开合：沟通刚才收起了
    expect(await 头(page, "project-follow").getAttribute("aria-expanded")).toBe("false");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("P-删-11（E-490 B）：沟通附件的删除钮按每个附件的 可删 出——系统管理员「总」、上传人本人未到截止「限时」出；到点、别人传的（没有 可删）、负责人都不出", async () => {
  const 将来 = new Date(Date.now() + 20 * 60_000).toISOString();
  const 过了 = new Date(Date.now() - 60_000).toISOString();
  const 附 = (id: string, 补: object) => ({ id, name: `${id}.png`, mime: "image/png", size: 100, width: 10, height: 10, createdAt: `${钟日(-58)}T00:00:00.000Z`, 有文件: true, ...补 });
  const 沟通 = [{ id: "f9", type: "PHONE", content: "沟通里的截图", occurredAt: `${钟日(-58)}T00:00:00.000Z`, who: "组员丙", node: "生产备货", code: "FUL0009", 提醒: null,
    附件: [附("总", { 可删: "总" }), 附("本人", { 可删: "限时", 删截止: 将来 }), 附("到点", { 可删: "限时", 删截止: 过了 }), 附("别人", {})] }];
  // 可删沟通（负责人 / 身为负责人的管理）开着也不该让别人传的附件出删除钮
  const { page, errors } = await 覆盖(1280, { followUps: 沟通, 可删沟通: true });
  try {
    await page.getByTestId("follow-attachments").first().waitFor();
    const 有删 = await page.getByRole("button", { name: /^删掉 / }).evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));
    expect(有删.sort()).toEqual(["删掉 总.png", "删掉 本人.png"]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("F-项目-18：项目附件合一块，最后一格收沟通上的附件、写明来自哪条沟通；点来源跳回那条沟通（收着就摊开）", async () => {
  const { page, errors } = await open(true, 1280);
  try {
    await page.route("http://proj.test/api/attachments**", r => r.fulfill({ contentType: "application/json", body: JSON.stringify({ 附件: [] }) }));
    await page.evaluate(v => (window as unknown as { __over: (x: object) => void }).__over(v), { followUps: 沟通两条, 项目附件: { 合同: 1, 方案: 0, 其它: 2, 只读: false } });
    const 块 = page.getByTestId("project-attachments");
    await 块.waitFor();
    // 三格的个数以接口拿回来的为准（这里接口回空），沟通附件从沟通上收过来：合计 = 0 + 0 + 0 + 1
    await page.getByText("项目附件（1）").waitFor();
    expect((await 卡标题(page, ".proj-main")).slice(0, 4)).toEqual(["", "沟通（2）", "卡点（0）", "项目附件（1）"]);
    expect(await 块.locator(".proj-att-h .att-h-t, .proj-att-h:not(.att-h-row)").allInnerTexts()).toEqual(["项目方案（0）", "合同附件（0）", "验收报告（0）", "其它附件（0）", "沟通附件（1）"]);
    const 组 = 块.getByTestId("follow-att-group");
    expect(await 组.count()).toBe(1);
    const 字 = await 组.innerText();
    expect(字).toContain("来自沟通：");
    expect(字).toContain("组员丙");
    expect(字).toContain("对方要重新报价");
    expect(字).toContain("通话录音.mp3");
    // 这里只看、下载：没有传、删
    expect(await 组.getByRole("button", { name: /删掉/ }).count()).toBe(0);
    // 不横向溢出
    expect(await 块.evaluate(c => c.scrollWidth <= c.clientWidth + 1)).toBe(true);
    await 头(page, "project-follow").click();
    expect(await 头(page, "project-follow").getAttribute("aria-expanded")).toBe("false");
    await 组.locator(".proj-att-link").click();
    await page.waitForFunction(() => document.querySelector("#project-follow > .proj-fold-btn, #project-follow > .ant-card > .ant-card-head .split-caret")?.getAttribute("aria-expanded") === "true");
    await page.locator("#follow-f2").waitFor();
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

describe("F-042：项目方案、合同附件分两格各带提示；点黄框里的附件类必填定位到那一格", () => {
  const 缺附件 = { 必填: { 配了: ["项目方案", "合同附件", "项目级别"], 还差: ["项目方案", "合同附件", "项目级别"] }, 项目附件: { 合同: 0, 方案: 0, 其它: 0, 只读: false } };
  const 方案提示 = "节点要求的方案放这里", 合同提示 = "放合同、补充协议；方案放上一格";
  const 进视口 = (page: import("playwright").Page, sel: string) => page.evaluate((sel) => { const r = document.querySelector(sel)!.getBoundingClientRect(); return r.top >= 0 && r.bottom <= window.innerHeight; }, sel);

  it("只能看的人：不摆「放这里」的提示，也没有上传（T-1567）", async () => {
    const { page, errors } = await open(true, 1366);
    try {
      await page.route("http://proj.test/api/attachments**", r => r.fulfill({ contentType: "application/json", body: JSON.stringify({ 附件: [] }) }));
      await page.evaluate(v => (window as unknown as { __over: (x: object) => void }).__over(v), { 项目附件: { 合同: 0, 方案: 0, 其它: 0, 只读: true } });
      const 块 = page.getByTestId("project-attachments");
      await 块.locator("[data-att-cell='方案']").waitFor();
      for (const 名 of [方案提示, 合同提示]) expect(await 块.getByRole("button", { name: 名 }).count()).toBe(0);
      expect(await 块.getByRole("button", { name: /上传/ }).count()).toBe(0);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });

  it.each([["now", 1366], ["now", 390], ["ledger", 1280]] as const)("%s %ipx：两格和别的格同一种写法（不单独框）、提示收进 ⓘ，方案在上；点「项目方案」「合同附件」各落到自己那一格亮一圈，不开完成节点框", async (皮, w) => {
    const { page, errors } = await open(true, w);
    try {
      await page.route("http://proj.test/api/attachments**", r => r.fulfill({ contentType: "application/json", body: JSON.stringify({ 附件: [] }) }));
      if (皮 !== "now") await page.evaluate(s => { document.documentElement.dataset.skin = s; }, 皮);
      await page.evaluate(v => (window as unknown as { __over: (x: object) => void }).__over(v), 缺附件);
      const 块 = page.getByTestId("project-attachments");
      await 块.waitFor();
      const 方案格 = 块.locator("[data-att-cell='方案']"), 合同格 = 块.locator("[data-att-cell='合同']");
      // 11-23：两格不再单独框（卡里套卡），和下面的格同一种写法——没有四边框、没有圆角、左右不缩进，格与格之间同一条细线
      const 格样 = await 块.locator("section.proj-att-sec").evaluateAll(xs => xs.map(x => { const s = getComputedStyle(x); return { 名: x.getAttribute("aria-label"), 框: [s.borderLeftStyle, s.borderRightStyle, s.borderBottomStyle], 圆角: s.borderTopLeftRadius, 左: s.paddingLeft, 顶线: s.borderTopStyle === "none" ? "" : `${s.borderTopWidth} ${s.borderTopColor}` }; }));
      expect(格样.map(x => x.名)).toEqual(["项目方案", "合同附件", "验收报告", "其它附件", "沟通附件"]);
      for (const x of 格样) expect([x.框, x.圆角, x.左], x.名!).toEqual([["none", "none", "none"], "0px", "0px"]);
      expect(格样[0].顶线).toBe("");
      expect(new Set(格样.slice(1).map(x => x.顶线)).size, JSON.stringify(格样)).toBe(1);
      expect(格样[1].顶线).not.toBe("");
      // 12-29：提示收进「上传」旁的 ⓘ（悬停 / 手机点开看），格里不再占一行
      expect(await 方案格.getByRole("button", { name: 方案提示 }).count()).toBe(1);
      expect(await 合同格.getByRole("button", { name: 合同提示 }).count()).toBe(1);
      expect(await 块.locator(".proj-att-tip").count()).toBe(0);
      expect((await 方案格.boundingBox())!.y).toBeLessThan((await 合同格.boundingBox())!.y);
      expect(await 块.evaluate(c => c.scrollWidth <= c.clientWidth + 1)).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      if (皮 === "now") {
        // 黄框：先把附件卡收起，点「项目方案」→ 卡摊开、滚到方案格、亮一圈；完成节点框不开
        await 头(page, "project-attachments-fold").click();
        expect(await 头(page, "project-attachments-fold").getAttribute("aria-expanded")).toBe("false");
        const 黄框 = page.getByTestId("node-required-miss");
        await 展开缺项(page);
        await 黄框.getByRole("button", { name: "项目方案" }).click();
        await page.waitForSelector("[data-att-cell='方案'][data-flash]");
        expect(await 头(page, "project-attachments-fold").getAttribute("aria-expanded")).toBe("true");
        await expect.poll(() => 进视口(page, "[data-att-cell='方案']")).toBe(true);
        expect(await page.locator(".pd-fill-pop").count()).toBe(0);
        expect(await 合同格.evaluate(e => e.hasAttribute("data-flash"))).toBe(false);
        // 闪淡底、不画圈（T-0901）：动画名是 hit-flash，不动尺寸
        expect(await 方案格.evaluate(e => getComputedStyle(e).animationName)).toBe("hit-flash");
        await page.waitForSelector("[data-att-cell='方案']:not([data-flash])", { timeout: 3000 });
        await 黄框.getByRole("button", { name: "合同附件" }).click();
        await page.waitForSelector("[data-att-cell='合同'][data-flash]");
        await expect.poll(() => 进视口(page, "[data-att-cell='合同']")).toBe(true);
        // 非附件类照旧：开完成节点框、落到那一格
        await 黄框.getByRole("button", { name: "项目级别" }).click();
        await page.locator(".pd-fill-pop [data-required='项目级别']").waitFor();
      }
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });

  it("减弱动态：点「项目方案」直接跳到那一格（不滑），照样亮一圈", async () => {
    const { page, errors } = await open(true, 1366);
    try {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.route("http://proj.test/api/attachments**", r => r.fulfill({ contentType: "application/json", body: JSON.stringify({ 附件: [] }) }));
      await page.evaluate(v => (window as unknown as { __over: (x: object) => void }).__over(v), 缺附件);
      await page.getByTestId("project-attachments").waitFor();
      await page.evaluate(() => {
        const 原 = Element.prototype.scrollIntoView;
        Element.prototype.scrollIntoView = function (this: Element, o?: boolean | ScrollIntoViewOptions) { (window as unknown as { __滚: unknown[] }).__滚 = [...((window as unknown as { __滚?: unknown[] }).__滚 ?? []), typeof o === "object" ? o.behavior : o]; return 原.call(this, o); };
      });
      await 展开缺项(page);
      await page.getByTestId("node-required-miss").getByRole("button", { name: "项目方案" }).click();
      await page.waitForSelector("[data-att-cell='方案'][data-flash]");
      expect(await page.evaluate(() => (window as unknown as { __滚?: unknown[] }).__滚)).toEqual(["auto"]);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
});

it("T-1752：项目页转让跨业务线出确认块，没选完点不了，选完带确认提交", async () => {
  const { page, errors } = await open(true, 1280);
  try {
    await page.evaluate(() => { Reflect.set(window, "__跨位", [{ 客户id: "c1", 客户名: "客甲", 需确认: true, 四样: { 接手人线: "外贸" }, 对象: [{ 种: "项目", id: "p1", 原负责人: "qa", 原线: "内贸", 名: "项目甲" }] }]); (window as unknown as { __转: () => void }).__转(); });
    await page.locator(".page-head-a").getByRole("button", { name: "项目转让" }).click();
    const 窗 = page.getByRole("dialog").filter({ hasText: "项目转让" });
    await 选到(page, 窗.getByRole("combobox", { name: "转给谁" }), "接手乙");
    const 块 = 窗.getByTestId("cross-line");
    await 块.waitFor();
    const 确认 = 窗.getByRole("button", { name: /确认转让/ });
    expect(await 确认.isDisabled()).toBe(true);
    await 块.getByRole("radio", { name: "外贸" }).click();
    await 确认.click();
    await page.waitForFunction(() => ((window as unknown as { __编辑?: unknown[] }).__编辑 ?? []).length > 0);
    const 交 = await page.evaluate(() => ((window as unknown as { __编辑: [string, Record<string, unknown>][] }).__编辑).at(-1)!);
    expect(交[1].确认).toEqual([{ 种: "项目", id: "p1", 原负责人: "qa", 原线: "内贸", 新线: "外贸" }]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("U-项目-07：转让先选人、再点「确认转让」才交；框里写明转了不能撤销，交完没有撤销条", async () => {
  const { page, errors } = await open(true, 1280);
  try {
    await page.evaluate(() => (window as unknown as { __转: () => void }).__转());
    await page.locator(".page-head-a").getByRole("button", { name: "项目转让" }).click();
    const 窗 = page.getByRole("dialog").filter({ hasText: "项目转让" });
    await 窗.waitFor();
    const 确认 = 窗.getByRole("button", { name: /确认转让/ });
    expect(await 确认.isDisabled()).toBe(true);
    await 窗.getByRole("combobox", { name: "转给谁" }).click();
    const 下拉 = page.locator(".ant-select-dropdown:visible .ant-select-item-option");
    // 下拉刚点开、展开动画中 :visible 的快照可能是空的：轮询到选项出来再比
    await expect.poll(() => 下拉.allInnerTexts()).toEqual(["接手乙"]);
    await 下拉.first().click();
    expect(await 窗.innerText()).toContain("确认转给 接手乙？");
    expect(await 窗.innerText()).toContain("不能撤销");
    // 选了人还没交
    expect(await page.evaluate(() => ((window as unknown as { __编辑?: unknown[] }).__编辑 ?? []).length)).toBe(0);
    await 确认.click();
    await page.waitForFunction(() => ((window as unknown as { __编辑?: unknown[] }).__编辑 ?? []).length > 0);
    const 交 = await page.evaluate(() => ((window as unknown as { __编辑: [string, Record<string, unknown>][] }).__编辑).at(-1)!);
    expect(交[0]).toBe("p1");
    expect(交[1]).toMatchObject({ ownerId: "u3" });
    await 窗.waitFor({ state: "hidden" });
    expect(await page.getByRole("button", { name: /撤\s*销/ }).count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("g.save：转让没交成，原因留在「项目转让」框里（不弹顶部提示），框不关", async () => {
  const { page, errors } = await open(true, 1280);
  try {
    await page.evaluate(() => { Reflect.set(window, "__编辑回", { ok: false, error: "接手的人已停用，转不了" }); (window as unknown as { __转: () => void }).__转(); });
    await page.locator(".page-head-a").getByRole("button", { name: "项目转让" }).click();
    const 窗 = page.getByRole("dialog").filter({ hasText: "项目转让" });
    await 窗.waitFor();
    await 窗.getByRole("combobox", { name: "转给谁" }).click();
    await page.locator(".ant-select-dropdown:visible .ant-select-item-option").first().click();
    await 窗.getByRole("button", { name: /确认转让/ }).click();
    await 窗.getByRole("alert").filter({ hasText: "接手的人已停用，转不了" }).waitFor();
    expect(await 窗.isVisible()).toBe(true);
    expect(await page.locator(".ant-message").count()).toBe(0);
    expect(await page.locator(".pd-note").count()).toBe(0);
    // 再交成了：框关、原因不留
    await page.evaluate(() => Reflect.set(window, "__编辑回", { ok: true }));
    await 窗.getByRole("button", { name: /确认转让/ }).click();
    await 窗.waitFor({ state: "hidden" });
    expect(errors).toEqual([]);
  } finally { await page.evaluate(() => Reflect.deleteProperty(window, "__编辑回")).catch(() => {}); await page.close(); }
});

it.each([1024, 390])("阶段条 %ipx：两头是 28 的无底无框圆图标钮；渐隐不盖当前一步", async (w) => {
  const { page, errors } = await open(true, w);
  try {
    await page.evaluate(() => (window as unknown as { __over: (x: unknown) => void }).__over({ phase: "商机", node: "合同审批" }));
    await page.waitForFunction(() => document.querySelector(".proj-stage-node.is-cur")?.textContent?.startsWith("合同审批"));
    const 钮 = page.locator(".proj-stage-scroll");
    await 钮.first().waitFor();
    expect(await 钮.first().evaluate((e) => { const c = getComputedStyle(e), r = e.getBoundingClientRect(); return [r.width, r.height, c.borderTopStyle, c.boxShadow, c.backgroundColor, c.borderRadius]; })).toEqual([28, 28, "none", "none", "rgba(0, 0, 0, 0)", "50%"]);
    // 一点点滑过去：当前一步的字进了哪头的渐隐带，那头渐隐就收掉
    const 盖住 = await page.evaluate(async () => {
      const ol = document.querySelector<HTMLElement>(".proj-stage-nodes")!, 坏: number[] = [];
      for (let x = 0; x <= ol.scrollWidth - ol.clientWidth; x += 12) {
        // 换到新一步时排条会平滑滚过去，机器慢时量的那刻还在滚：每帧放回 x 再量，最多 60 帧；停稳了还盖着才算坏
        let 盖 = true;
        for (let 帧 = 0; 盖 && 帧 < 60; 帧++) {
          ol.scrollLeft = x; ol.dispatchEvent(new Event("scroll"));
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          const 框 = ol.getBoundingClientRect(), 右 = ol.querySelector(".proj-stage-exit")?.getBoundingClientRect().left ?? 框.right;
          const 字 = [...ol.querySelectorAll("[aria-current=step] > :not(.sr-only)")].map((e) => e.getBoundingClientRect()).filter((r) => r.width);
          const 宽 = (v: string) => parseFloat(ol.style.getPropertyValue(v) || "24");
          const 左盖 = ol.classList.contains("fade-l") && 宽("--stage-fade-l") > 0 && 字.some((r) => r.left < 框.left + 24 && r.right > 框.left);
          const 右盖 = ol.classList.contains("fade-r") && 宽("--stage-fade-r") > 0 && 字.some((r) => r.right > 右 - 24 && r.left < 右);
          盖 = 左盖 || 右盖;
        }
        if (盖) 坏.push(x);
      }
      return 坏;
    });
    expect(盖住).toEqual([]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("分段滑块：当前格正文色加粗橙点、白浮片垫在下面，走过的次要字绿勾，没到的最浅字；出口在槽外；两头小箭头只在那边还有格时出现，点了往那边滚", async () => {
  const { page, errors } = await open(true, 1024);
  try {
    await page.evaluate(() => (window as unknown as { __over: (x: unknown) => void }).__over({ phase: "商机", node: "合同审批" }));
    await page.waitForFunction(() => document.querySelector(".proj-stage-node.is-cur")?.textContent?.startsWith("合同审批"));
    const 色 = (v: string) => page.evaluate(x => { const s = document.createElement("span"); s.style.color = x; document.body.append(s); const c = getComputedStyle(s).color; s.remove(); return c; }, v);
    const 字 = (sel: string) => page.locator(sel).first().evaluate(e => getComputedStyle(e).color);
    expect(await 字(".proj-stage-node.is-cur")).toBe(await 色("var(--ink)"));
    expect(await page.locator(".proj-stage-node.is-cur").evaluate(e => getComputedStyle(e).fontWeight)).toBe("600");
    expect(await page.locator(".proj-stage-node.is-cur .proj-stage-mark").evaluate(e => getComputedStyle(e).backgroundColor)).toBe(await 色("var(--brand)")); // 去灰（234b0b24bd）起当前格圆点是品牌蓝
    expect(await 字(".proj-stage-node.is-todo")).toBe(await 色("var(--text-faint)"));
    expect(await 字(".proj-stage-node.is-done")).toBe(await 色("var(--text-muted)"));
    expect(await 字(".proj-stage-node.is-done .proj-stage-mark")).toBe(await 色("var(--success)"));
    expect(await page.locator(".proj-stage-node.is-done svg").count()).toBe(3);
    // 读屏照旧知道哪格是当前（aria-current + 看不见的「当前」）；屏上不再写「当前」两个字
    expect(await page.locator(".proj-stage-node[aria-current=step]").count()).toBe(1);
    expect(await page.locator(".proj-stage-node[aria-current=step] .sr-only").innerText()).toContain("当前");
    // 浮片正垫在当前格下面
    const 对齐 = await page.evaluate(() => {
      const 片 = document.querySelector(".proj-stage-thumb") as HTMLElement, 格 = document.querySelector(".proj-stage-node.is-cur") as HTMLElement;
      return { on: 片.dataset.on, l: Math.round(片.offsetLeft - 格.offsetLeft), w: Math.round(片.offsetWidth - 格.offsetWidth) };
    });
    expect(对齐).toEqual({ on: "1", l: 0, w: 0 });
    // 格与格并排不重叠；出口不在槽里，是槽外单独一颗
    const 盒们 = await page.locator(".proj-stage-node").evaluateAll(ns => ns.map(n => n.getBoundingClientRect()).map(r => ({ l: r.left, r: r.right })));
    for (let i = 1; i < 盒们.length; i++) expect(盒们[i].l).toBeGreaterThanOrEqual(盒们[i - 1].r - 0.5);
    // 12-07：出口并进节点条，是 ol 里最右的一格（不再是槽外单独的框）
    expect(await page.locator(".proj-stage-strip > .proj-stage-exit").count()).toBe(0);
    expect(await page.locator(".proj-stage-nodes > .proj-stage-exit:last-child").innerText()).toBe("商机赢单");
    // 当前在中间，两头都还有块：两个小箭头都在；点右边往右滚
    const 排 = page.locator(".proj-stage-nodes");
    await page.getByRole("button", { name: "往右看节点" }).waitFor();
    expect(await page.getByRole("button", { name: "往左看节点" }).count()).toBe(1);
    const 前 = await 排.evaluate(e => e.scrollLeft);
    await page.getByRole("button", { name: "往右看节点" }).click();
    await page.waitForFunction(x => document.querySelector(".proj-stage-nodes")!.scrollLeft > x + 50, 前);
    // 滚到最右：右箭头收起来
    await 排.evaluate(e => { e.scrollLeft = e.scrollWidth; });
    await page.getByRole("button", { name: "往右看节点" }).waitFor({ state: "detached" });
    // 换到订单页签：没有当前格，从头摆、左箭头收起来，浮片藏起来
    await page.locator(".proj-stage-tab").filter({ hasText: "订单" }).click();
    await page.getByRole("button", { name: "往左看节点" }).waitFor({ state: "detached" });
    expect(await 排.evaluate(e => e.scrollLeft)).toBe(0);
    expect(await page.locator(".proj-stage-thumb").evaluate(e => (e as HTMLElement).dataset.on)).toBe("0");
    await page.waitForFunction(() => getComputedStyle(document.querySelector(".proj-stage-thumb")!).opacity === "0");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

/* 11-04 用户截图：「线索 商机 订单」那排下面一条横滑块、右边一条竖滑块，节点排下面也一条。
   页签负 1px 下边距把页签排撑高 1px，overflow-x:auto 连带竖向也能滚 → 先出竖条、竖条吃宽再出横条。
   playwright 默认藏滚动条，这里按样式和尺寸量：两排都不许竖着滚、都不画滚动条（节点排靠两头小箭头和触控板横滑） */
it("页签排、节点排都不出滚动条：页签不竖着溢出，两排都不画滚动条", async () => {
  for (const 宽 of [1024, 1280, 1366]) {
    const { page, errors } = await open(true, 宽);
    try {
      for (const sel of [".proj-stage-tabs", ".proj-stage-nodes"]) {
        const 量 = await page.locator(sel).evaluate(e => {
          const s = getComputedStyle(e), 条 = getComputedStyle(e, "::-webkit-scrollbar");
          return { 竖: s.overflowY, 条宽: s.scrollbarWidth, 画条: 条.display };
        });
        expect({ 宽, sel, ...量 }).toEqual({ 宽, sel, 竖: "hidden", 条宽: "none", 画条: "none" });
      }
      expect(await page.locator(".proj-stage-nodes").evaluate(e => getComputedStyle(e).overflowX)).toBe("auto");
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

/* 11-02 用户：「当前项目负责人可以选择不看之前的项目沟通……通过一个按钮可以做选择」 */
describe("沟通卡头：隐藏接手前", () => {
  const 一条 = (id: string, content: string, 接手前: boolean) => ({ id, type: "PHONE", content, occurredAt: `${钟日(-60)}T00:00:00.000Z`, who: "组长甲", node: "生产备货", code: "FUL0001", 提醒: null, 版本: `${钟日(-60)}T00:00:00.000Z`, 接手前 });
  const 两条 = [一条("f1", "上一任记的沟通", true), 一条("f2", "接手以后记的沟通", false)];

  it("负责人默认看全部；点一下只藏接手前的、数字跟着变，再点恢复", async () => {
    const { page, errors } = await 覆盖(1280, { 我是负责人: true, followUps: 两条 });
    try {
      const 钮 = page.getByTestId("follow-hide-before");
      expect(await 钮.innerText()).toBe("隐藏接手前");
      expect(await 钮.getAttribute("aria-pressed")).toBe("false");
      // 手机顶上两行（T-0727）在电脑上收起、字还在页面里：时间线里数条数，整页只数看得见的
      const 列里 = (字: string) => page.locator("#project-follow-body").getByText(字).count();
      const 看得见 = (字: string) => page.getByText(字).filter({ visible: true }).count();
      expect((await 卡标题(page, ".proj-main"))[1]).toBe("沟通（2）");
      expect([await 列里("上一任记的沟通"), await 看得见("上一任记的沟通")]).toEqual([1, 1]);

      await 钮.click();
      expect(await 钮.innerText()).toBe("显示全部");
      expect(await 钮.getAttribute("aria-pressed")).toBe("true");
      expect((await 卡标题(page, ".proj-main"))[1]).toBe("沟通（1）");
      expect(await page.getByText("上一任记的沟通").count()).toBe(0);
      expect([await 列里("接手以后记的沟通"), await 看得见("接手以后记的沟通")]).toEqual([1, 1]);

      await 钮.click();
      expect((await 卡标题(page, ".proj-main"))[1]).toBe("沟通（2）");
      expect([await 列里("上一任记的沟通"), await 看得见("上一任记的沟通")]).toEqual([1, 1]);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });

  it("隔级只看的项目（沟通被遮）：沟通卡写「沟通内容不可见」，不写「还没有挂在这个项目上的沟通」", async () => {
    const { page, errors } = await 覆盖(1280, { 沟通被遮: true, followUps: [] });
    try {
      expect(await page.getByText("沟通内容不可见").count()).toBe(1);
      expect(await page.getByText("还没有挂在这个项目上的沟通").count()).toBe(0);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });

  it("全是接手前的：藏了以后写清楚还有几条被藏，不是「还没有沟通」", async () => {
    const { page, errors } = await 覆盖(1280, { 我是负责人: true, followUps: [两条[0]] });
    try {
      await page.getByTestId("follow-hide-before").click();
      expect((await 卡标题(page, ".proj-main"))[1]).toBe("沟通（0）");
      expect(await page.getByText("接手后还没有沟通；接手前的 1 条已隐藏").count()).toBe(1);
      expect(await page.getByText("还没有挂在这个项目上的沟通").count()).toBe(0);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });

  it("非负责人、项目在公海、没有接手前的沟通：都没有这颗按钮", async () => {
    for (const x of [
      { 我是负责人: false, followUps: 两条 },
      { 我是负责人: true, pooled: true, followUps: 两条 },
      { 我是负责人: true, followUps: [两条[1]] },
    ]) {
      const { page, errors } = await 覆盖(1280, x);
      try {
        expect(await page.getByTestId("follow-hide-before").count(), JSON.stringify(x)).toBe(0);
        expect(errors).toEqual([]);
      } finally { await page.close(); }
    }
  });

  it.each([800, 1024, 1280])("%ipx：两颗按钮（隐藏接手前、新增沟通连体）都摆着，标题不被挤断，横向不伸出", async (宽) => {
    const { page, errors } = await 覆盖(宽, { 我是负责人: true, 能记沟通: true, aiEnabled: true, followUps: 两条 });
    try {
      const 钮 = page.getByTestId("follow-hide-before");
      await 钮.waitFor();
      expect(await page.getByTestId("follow-card-new").count()).toBe(1);
      expect(await page.getByRole("button", { name: /AI 录入/ }).count()).toBe(0);
      expect(await 不伸出(page, ".proj-main")).toEqual([]);
      const 标题 = await 钮.evaluate(e => {
        const t = e.closest(".ant-card-head")!.querySelector(".ant-card-head-title") as HTMLElement;
        return { 完整: t.scrollWidth <= t.clientWidth, 文字: t.textContent };
      });
      expect(标题).toEqual({ 完整: true, 文字: "沟通（2）" });
      // 折叠按钮（ProjectFold）摆在卡头最右，这几颗不能压上去
      const 压 = await 钮.evaluate(e => {
        // 11-12 起收起是连体按钮的右半（.split-caret）；同一颗连体里的左半挨着它不算压
        const 钮 = e.closest(".proj-fold")!.querySelector(".proj-fold-btn, .split-caret")!;
        const f = 钮.getBoundingClientRect();
        const 同组 = 钮.closest(".split-btn");
        return [...e.closest(".proj-follow-acts")!.querySelectorAll("button")].filter(b => b !== 钮 && (!同组 || !同组.contains(b))).filter(b => { const r = b.getBoundingClientRect(); return r.right > f.left && r.left < f.right && r.bottom > f.top && r.top < f.bottom; }).length;
      });
      expect(压).toBe(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
});

/* 11-11 用户（客户详情「沟通记录模块设最长长度、整页给待办留位置，多的在模块内上下移动」，项目详情同样）：
   30 条沟通时，三档笔记本窗口下首屏看得到「卡点」卡头；沟通卡身在卡内滚，卡头不动；两栏第一张卡同一条顶线 */
for (const [w, h] of [[1366, 768], [1280, 720], [1440, 900]] as const) {
  it(`${w}×${h} 30 条沟通：沟通卡身限高卡内滚，卡点卡头在首屏，两栏顶线齐`, async () => {
    const page = await browser.newPage({ viewport: { width: w, height: h } }); page.setDefaultTimeout(5000);
    const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
    try {
      await page.route("http://proj.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
      await page.goto("http://proj.test/projects/p1"); await page.addStyleTag({ content: 读全局样式() }); await page.addStyleTag({ path: path.resolve("src/app/(app)/projects/[id]/timeline.css") }); await page.addScriptTag({ content: bundle });
      const 多 = Array.from({ length: 30 }, (_, i) => ({ id: "f" + i, type: "PHONE", content: "沟通内容，谈了交期和价格。".repeat(3), occurredAt: `${钟日(-60)}T00:00:00.000Z`, who: "组长甲", node: "生产备货", code: "FUL" + i, 提醒: null }));
      await page.evaluate(x => (window as unknown as { __shell: (fab: boolean, x: unknown) => void }).__shell(false, x), { followUps: 多 });
      await page.getByText("进程变更").first().waitFor();
      const 量 = () => page.evaluate(() => {
        const 主 = document.querySelector(".proj-main") as HTMLElement, 侧 = document.querySelector(".proj-side") as HTMLElement;
        const 身 = document.getElementById("project-follow-body") as HTMLElement;
        const 卡点头 = document.querySelector("#project-blockers .ant-card-head, #project-blockers") as HTMLElement;
        // 两栏第一块看得见的：左栏最前面是手机顶上两行（T-0727），电脑上收起、不占位
        const 首 = (e: HTMLElement) => ([...e.children].find(c => c.getClientRects().length) as HTMLElement).getBoundingClientRect().top;
        return { 身滚: getComputedStyle(身).overflowY, 身溢: 身.scrollHeight - 身.clientHeight, 身顶: 身.scrollTop, 主顶: 主.scrollTop,
          沟通头: (身.closest(".ant-card")!.querySelector(".ant-card-head") as HTMLElement).getBoundingClientRect().top,
          卡点底: 卡点头.getBoundingClientRect().bottom, 主底: Math.min(主.getBoundingClientRect().bottom, window.innerHeight),
          顶线: [首(主), 首(侧)].map(Math.round), 横滚: document.documentElement.scrollWidth - window.innerWidth };
      });
      const 起 = await 量();
      expect(起.横滚).toBeLessThanOrEqual(0);
      expect(起.身滚).toBe("auto");
      expect(起.身溢).toBeGreaterThan(0);
      expect(起.卡点底).toBeLessThanOrEqual(起.主底);
      expect(起.顶线[0]).toBe(起.顶线[1]);
      await page.locator("#project-follow-body").evaluate(e => { e.scrollTop = 300; });
      const 滚 = await 量();
      expect(滚.身顶).toBeGreaterThan(0);
      expect([滚.沟通头, 滚.主顶]).toEqual([起.沟通头, 起.主顶]);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
}

/*
 * 项目页头排版（CI 红：owner-first-batch 375 宽「文字溢出」、排版闸门 1024 宽 AI 栏常驻「伸出 4px」）：
 * 按钮改名变长后把标题区挤到比星还窄。判定照 e2e 两处的口径：
 *   文字溢出 = scrollWidth > clientWidth + 1 且 overflow-x 是 visible、不是 inline（owner-first-batch 的 量）；
 *   伸出 = 子元素（非 absolute / fixed，中间没有裁切层）的右边超出它的盒子 1px 以上（e2e/layout-audit.ts 的 伸出的子）
 */
async function 量页头(page: import("playwright").Page) {
  return page.locator(".proj-head").evaluate((根) => {
    const 名 = (el: Element) => `${el.tagName}.${el.className || ""}:${(el.textContent ?? "").slice(0, 12)}`;
    const 文字溢出: string[] = [], 伸出: string[] = [];
    const 全部 = [根, ...根.querySelectorAll("*")].filter((el) => el.getBoundingClientRect().width >= 1);
    for (const el of 全部) {
      const cs = getComputedStyle(el);
      if (el !== 根 && el.scrollWidth > el.clientWidth + 1 && cs.overflowX === "visible" && cs.display !== "inline") 文字溢出.push(名(el));
      if (cs.display === "inline" || cs.display === "contents") continue;
      const r = el.getBoundingClientRect();
      for (const c of el.querySelectorAll("*")) {
        const ccs = getComputedStyle(c);
        if (ccs.position === "absolute" || ccs.position === "fixed" || ccs.display === "none") continue;
        // 负外边距故意往外探的不算（同 layout-audit：从 c 到 el 每层探出去的减掉）；中间隔着裁切层的不算
        let 裁 = false, 探右 = 0, 探左 = 0;
        for (let e: Element | null = c; e && e !== el; e = e.parentElement) {
          const ms = getComputedStyle(e);
          if (e !== c && ms.overflowX !== "visible") { 裁 = true; break; }
          探右 += Math.max(0, -parseFloat(ms.marginRight) || 0); 探左 += Math.max(0, -parseFloat(ms.marginLeft) || 0);
        }
        if (裁) continue;
        const cr = c.getBoundingClientRect();
        if (cr.width >= 1 && (cr.right - 探右 > r.right + 1 || r.left - cr.left - 探左 > 1)) { 伸出.push(`${名(el)} ⊃ ${名(c)}`); break; }
      }
    }
    const h1 = 根.querySelector("h1")!;
    const 标题 = getComputedStyle(h1);
    return { 文字溢出, 伸出, 标题一行: 标题.whiteSpace === "nowrap" && 标题.textOverflow === "ellipsis" && h1.getBoundingClientRect().height < 40 };
  });
}
it.each([
  { 宽: 1024, 外宽: 372, label: "1024 宽 AI 栏常驻（正文约 372）" },
  { 宽: 375, 外宽: undefined, label: "375 宽手机" },
  { 宽: 1024, 外宽: undefined, label: "1024 宽" },
  // 真页面上标题区还要让出名单开关、页边距，按钮组 211 宽时标题区只剩二十来 px：用更窄的正文把这种情况挤出来
  { 宽: 1024, 外宽: 300, label: "1024 宽正文 300" },
  { 宽: 375, 外宽: 250, label: "375 宽正文 250" },
])("项目页头 $label：超长项目名、超长负责人名，两枚按钮都在，没有元素伸出 / 文字溢出，标题一行省略", async ({ 宽, 外宽 }) => {
  const { page, errors } = await open(true, 宽, 外宽);
  try {
    await page.evaluate(() => (window as unknown as { __头: () => void }).__头());
    await page.locator(".page-head-a").getByRole("button", { name: "项目退回公海" }).waitFor();
    // T-1101 b1（12-25 一轮审看）：同一排按钮次左主右，退回在左、转让在右
    expect(await 页头钮(page)).toEqual(["项目退回公海", "项目转让"]);
    const r = await 量页头(page);
    expect(r.文字溢出, "文字溢出").toEqual([]);
    expect(r.伸出, "伸出").toEqual([]);
    expect(r.标题一行).toBe(true);
    // 按钮整枚可见、没被压窄折成两行
    const 钮高 = await page.locator(".page-head-a button").evaluateAll((bs) => bs.map((b) => Math.round(b.getBoundingClientRect().height)));
    expect(钮高.every((h) => h <= 40)).toBe(true);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("dt.invalid：线索终止 = 判无效，一个后果框（不再先问「终止进程？」）；原因点选、不选判不了；取消不生效；确认带原因走终止项目进程", async () => {
  const { page, errors } = await open(true, 1280);
  try {
    await 盖(page, { phase: "线索", node: "潜客培育", 原因选项: { 回收: [], 无效: ["需求不存在", "重复线索", "其他"] } });
    await page.waitForFunction(() => document.querySelector(".proj-stage-tab.is-on")?.textContent?.startsWith("线索"));
    const 开 = async () => {
      await page.getByRole("button", { name: "更多进程操作" }).click();
      await page.getByRole("menuitem", { name: /终止进程/ }).click();
      const 框 = page.getByRole("dialog").filter({ hasText: /判「.*」无效/ });
      await 框.waitFor();
      return 框;
    };
    const 框 = await 开();
    expect(await page.getByRole("dialog").filter({ hasText: "终止进程？" }).count()).toBe(0);
    expect(await 框.innerText()).toContain("到此结束");
    expect(await 框.innerText()).toContain("改回进程");
    const 判 = 框.getByRole("button", { name: /^判无效$/ });
    expect(await 判.isDisabled()).toBe(true);
    await 框.getByRole("button", { name: /^取\s*消$/ }).click();
    await 框.waitFor({ state: "hidden" });
    expect(await 窗变量(page, "__终止")).toBe("[]");
    const 框2 = await 开();
    await 框2.getByRole("radio", { name: "其他" }).click();
    expect(await 框2.getByRole("button", { name: /^判无效$/ }).isDisabled()).toBe(true);
    await 框2.getByRole("radio", { name: "需求不存在" }).click();
    await 框2.getByRole("button", { name: /^判无效$/ }).click();
    await 框2.waitFor({ state: "hidden" });
    const 终止 = JSON.parse(await 窗变量(page, "__终止")) as [string, { 无效原因?: string }][];
    expect(终止).toHaveLength(1);
    expect(终止[0][1].无效原因).toBe("需求不存在");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("dt.stage：必填齐了完成节点一步推（不开框），推完底部撤销条，撤销 = 改回原来的节点；还差必填开框就地补齐", async () => {
  const { page, errors } = await open(true, 1280);
  try {
    // 必填齐了（没配）：一步推，不开框
    // 服务端回推之前在哪、下一步是什么（11-20 审查：撤销回到这次推之前，不按页面上可能过时的那份；被清掉的下一步一起带回）
    await page.evaluate(() => Reflect.set(window, "__改节点回", { ok: true, 变了: true, 原: { phase: "线索", node: "潜客培育", result: null, 下一步文字: "推之前的下一步", 下一步时间: null } }));
    await page.locator(".proj-stage-acts").getByRole("button", { name: "完成节点" }).click();
    expect(await page.getByRole("dialog").filter({ hasText: "完成节点 · " }).count()).toBe(0);
    const 条 = page.locator("#undo-host");
    await expect.poll(() => 条.innerText().catch(() => "")).toContain("已推进到");
    await 条.getByRole("button", { name: /撤销/ }).click();
    await expect.poll(async () => (JSON.parse(await 窗变量(page, "__改节点")) as unknown[]).length).toBe(2);
    const 两次 = JSON.parse(await 窗变量(page, "__改节点")) as [string, { node: string }, unknown, unknown][];
    expect(两次[1][1]).toEqual({ phase: "线索", node: "潜客培育", result: null });
    expect(两次[1][1].node).not.toBe(两次[0][1].node);
    // 撤销带「期望现在在哪」= 刚推到的那一格（被人改过就不撤），和被清掉的下一步
    expect(两次[1][3]).toEqual({ 期望在: 两次[0][1], 是撤销: true, 下一步: { 文字: "推之前的下一步", 时间: null } });
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("完成节点跨阶段（线索推进→痛点挖掘、首款到账→生产备货）：先确认（待客户定 A），企业版退不回上一阶段，不给撤销条，只写就地回执", async () => {
  const { page, errors } = await open(true, 1280);
  try {
    for (const [phase, node, 到阶段] of [["线索", "线索推进", "商机"], ["商机", "首款到账", "订单"]] as const) {
      await page.evaluate(() => { (window as unknown as { __改节点: unknown[] }).__改节点 = []; });
      await page.evaluate((x) => (window as unknown as { __over: (x: unknown) => void }).__over(x), { phase, node, 必填: null });
      await page.waitForFunction((n) => document.querySelector(".proj-stage-node.is-cur")?.textContent?.startsWith(n), node);
      await page.locator(".proj-stage-acts").getByRole("button", { name: "完成节点" }).click();
      // [待客户定 A] 跨阶段先确认：取消不推；确认了才推
      const 问 = page.getByRole("dialog").filter({ hasText: "推过去就回不了上一阶段，确定？" });
      await 问.waitFor();
      expect(await 问.innerText()).toContain(`进了${到阶段}就不能再退回${phase}`);
      await 问.getByRole("button", { name: /取\s*消/ }).click();
      await 问.waitFor({ state: "hidden" });
      expect(await 窗变量(page, "__改节点")).toBe("[]");
      await page.locator(".proj-stage-acts").getByRole("button", { name: "完成节点" }).click();
      await 问.waitFor();
      await 问.getByRole("button", { name: `进${到阶段}` }).click();
      await expect.poll(async () => (JSON.parse(await 窗变量(page, "__改节点")) as [string, { phase: string }][]).map((x) => x[1].phase)).toEqual([到阶段]);
      await expect.poll(() => page.locator(".pd-note").innerText().catch(() => "")).toContain(`进到 ${到阶段}`);
      expect(await page.locator("#undo-host").getByRole("button", { name: /撤销/ }).count()).toBe(0);
    }
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("手机 390 / 360 宽：「完成节点」补填框不出屏（贴左右各 8px）；1024 / 1280 / 1366 左边和按钮对齐，放不下才右对右", async () => {
  for (const w of [360, 390, 1024, 1280, 1366]) {
    const { page, errors } = await open(true, w);
    try {
      await page.evaluate(() => (window as unknown as { __over: (x: unknown) => void }).__over({ 必填: { 配了: ["金额"], 还差: ["金额"] } }));
      const 钮 = page.locator(".proj-stage-acts").getByRole("button", { name: "完成节点" });
      await 钮.click();
      const 框 = page.locator(".pd-fill-pop");
      await 框.locator(".pd-fill-pop-body").waitFor();
      await page.waitForTimeout(350);
      const [框位, 钮位] = await Promise.all([框.evaluate((e) => e.getBoundingClientRect().toJSON()), 钮.evaluate((e) => e.getBoundingClientRect().toJSON())]) as DOMRect[];
      expect(框位.left, `宽 ${w}`).toBeGreaterThanOrEqual(0);
      expect(框位.right, `宽 ${w}`).toBeLessThanOrEqual(w);
      if (w < 768) {
        expect(Math.round(框位.left), `宽 ${w}`).toBe(8);
        expect(Math.round(框位.right), `宽 ${w}`).toBe(w - 8);
      } else {
        // 全站下拉同一规矩：左边和按钮左边对齐；右边放不下时改成右对右
        const 放得下 = 钮位.left + 框位.width <= w;
        expect(Math.abs(放得下 ? 框位.left - 钮位.left : 框位.right - 钮位.right), `宽 ${w}`).toBeLessThanOrEqual(1);
      }
      // K5（设计语言 E2）起 4px 间距在外框上边留白里、偏移归零：外框贴着按钮（浮层库取整，差不到 1px），看得见的卡在按钮下面 4px
      expect(框位.top, `宽 ${w}`).toBeGreaterThanOrEqual(钮位.bottom - 1);
      const 卡顶 = await 框.locator(".ant-popover-container, .ant-popover-inner").first().evaluate((e) => e.getBoundingClientRect().top);
      expect(卡顶, `宽 ${w}`).toBeGreaterThanOrEqual(钮位.bottom + 3);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

it.each([390, 1280])("%i 宽：补填框里有没存的字，点框外不收、框里写怎么存；清空后照旧收起（T-1076）", async (w) => {
  const { page, errors } = await open(true, w);
  try {
    await page.evaluate(() => (window as unknown as { __over: (x: unknown) => void }).__over({ 必填: { 配了: ["需求描述"], 还差: ["需求描述"] } }));
    const 钮 = page.locator(".proj-stage-acts").getByRole("button", { name: "完成节点" });
    const 框 = page.locator(".pd-fill-pop .pd-fill-pop-body");
    await 钮.click();
    await 框.waitFor();
    const 字 = 框.locator("[data-required='需求描述'] textarea");
    await 字.fill("先写了一半");
    await 点空处(page);
    await page.waitForTimeout(400);
    expect(await 框.isVisible()).toBe(true);
    expect(await 框.locator("[data-unsaved]").innerText()).toBe("还没存，点保存并推进");
    expect(await 字.inputValue()).toBe("先写了一半");
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
    await 字.fill("");
    await 点空处(page);
    await 框.waitFor({ state: "hidden" });
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

// 11-20 c2 实操：375 宽「完成节点」补填框底下那排按钮比屏幕低约 6px，要滚一下才看得到。缺得多（框长到最高）、几种手机高度都要整排在屏里；
// 飞书 / 微信内置浏览器去掉标题栏后更矮（375×623），iPhone SE（375×667），常见全面屏（375×812、390×844）
it.each([[375, 623], [375, 667], [375, 812], [390, 844], [360, 640], [1024, 680], [1366, 680]])("%i×%i：补填框缺得多时底下按钮整排在屏里，不用滚页面", async (w, h) => {
  const { page, errors } = await open(true, w);
  try {
    await page.setViewportSize({ width: w, height: h });
    const 缺 = ["金额", "预计成交日期", "项目方案", "客户等级", "主联系人", "需求描述", "项目名称", "项目来源", "项目所在地", "项目级别", "项目标签", "合同已生效"];
    await page.evaluate((x) => (window as unknown as { __over: (x: unknown) => void }).__over(x), { phase: "商机", node: "方案敲定", 必填: { 配了: 缺, 还差: 缺 } });
    const 钮 = page.locator(".proj-stage-acts").getByRole("button", { name: "完成节点" });
    await 钮.scrollIntoViewIfNeeded();
    await 钮.click();
    const 框 = page.locator(".pd-fill-pop");
    await 框.locator(".pd-fill-pop-body").waitFor();
    await page.waitForTimeout(400);
    const 量 = () => page.evaluate(() => {
      const 框 = document.querySelector(".pd-fill-pop .ant-popover-container, .pd-fill-pop .ant-popover-inner")!.getBoundingClientRect();
      const 排 = document.querySelector(".pd-fill-pop .proj-fill-foot")!.getBoundingClientRect();
      const 取消 = [...document.querySelectorAll<HTMLElement>(".pd-fill-pop .proj-fill-foot button")].map((b) => b.getBoundingClientRect());
      const 底 = Math.max(...取消.map((r) => r.bottom));
      const 中 = 取消[0] ? document.elementFromPoint(取消[0].left + 取消[0].width / 2, 取消[0].top + 取消[0].height / 2)?.closest(".proj-fill-foot") != null : false;
      return { 框底: 框.bottom, 排底: 排.bottom, 钮底: 底, 屏高: window.innerHeight, 点得到: 中, 框顶: 框.top };
    });
    const m = await 量();
    expect(m.钮底, JSON.stringify(m)).toBeLessThanOrEqual(m.屏高);
    expect(m.框底, JSON.stringify(m)).toBeLessThanOrEqual(m.屏高);
    expect(m.框顶, JSON.stringify(m)).toBeGreaterThanOrEqual(0);
    expect(m.点得到, JSON.stringify(m)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
