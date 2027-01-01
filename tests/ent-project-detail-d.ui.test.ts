/* 项目详情界面用例第 4 份（共 4 份）；桩、打包、打开页面见 helpers/project-detail-page.ts */
import { 量列 } from "./helpers/col-gaps";
import { 选到 } from "./helpers/pick-option";
import { 进订单要签约日期话 } from "@/lib/project/sign-date";
import { 展开缺项 } from "./helpers/miss-open";
import { describe, expect, it } from "vitest";
import { chromium, type Page } from "playwright";
import { 必填叫法, 必填项名们 } from "@/lib/biz-core/required";
import { 装页面, browser, open, 覆盖, 窗变量, 盖, 点空处 } from "./helpers/project-detail-page";

装页面();

/* 金额第一刀·界面（1212A-67D）：详情页「合同与财务」订单阶段的结算块。数据都是编的；固定时钟不涉及（只看渲染和点击） */
describe("结算块（财务管理）", () => {
  type 摆参 = { currency?: string; contractCurrency?: string; 结算?: object | undefined; 提成?: object; 底价提示?: object | null };
  const 结算基 = { 订单: true, 金额: 1341200, 币种: "CNY", 状态: "待确认", 确认人: null, 确认于: null, 已开票金额: 610000, 已开票币种: "CNY", 可开票金额: 1341200, 开票比: 45.5, 底价: { 值: 1000000, 币种: "CNY", 已固定: false }, 能填: true, 能撤销: false };
  // 成交钱要有（真数据一定有）：没有它整个「合同与财务」组不摆；合同金额填一个，免得整组折起来
  const 成交钱 = { contractAmount: 1000, contractCurrency: "CNY", depositAmount: null, depositCurrency: null, dealDemand: null, brokerFee: null, otherFee: null };
  const 摆 = (page: import("playwright").Page, x: 摆参, 能改 = true) => page.evaluate(([v, g]) => (window as unknown as { __over: (x: object, g: boolean) => void }).__over(v as object, g as boolean), [{ 成交钱, 项目来源: null, ...x }, 能改] as const);
  const 记 = (page: import("playwright").Page, 键: string) => page.evaluate((k) => ((window as unknown as Record<string, unknown[]>)[k] ?? []).length, 键);
  const 打开页 = async (宽 = 1366) => { const r = await open(true, 宽); await 摆(r.page, {}); return r; };

  it("开关关着（没有结算）：金额仍叫「金额」、没有结算块、提成卡仍叫「项目底价」，和改前逐字一样", async () => {
    const { page, errors } = await 打开页();
    try {
      await page.locator(".proj-side").getByText("定金金额").first().waitFor();
      expect(await page.getByTestId("proj-settle").count()).toBe(0);
      expect(await page.getByTestId("proj-amount-locked").count()).toBe(0);
      const 侧 = await page.locator(".proj-side").innerText();
      expect(侧).not.toContain("预计成交金额");
      for (const 词 of ["结算金额", "结算底价", "结算状态", "已开票金额", "开票%"]) expect(侧).not.toContain(词);
      expect(await page.locator('.proj-side .proj-info-k', { hasText: /^金额$/ }).count()).toBe(1);
      expect(await page.getByLabel("项目底价").count()).toBe(1);
      expect(await page.getByLabel("结算底价").count()).toBe(0);
      // 关着：整页一个「结算底价」、「由财务」字样都没有，提成卡说明照旧
      const 全文 = await page.locator("body").innerText();
      expect(全文).not.toContain("结算底价");
      expect(全文).not.toContain("由财务确认结算后固定");
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);

  it("财务（能填）：订单阶段「预计成交金额」置灰写明原因；结算金额 / 底价 / 状态 / 已开票金额 / 开票% 都在；底价改叫结算底价", async () => {
    const { page, errors } = await 打开页();
    try {
      await 摆(page, { 结算: 结算基 });
      const 块 = page.getByTestId("proj-settle");
      await 块.waitFor();
      const 字 = await 块.innerText();
      expect(字).toMatch(/结算金额\s*¥\s*1,341,200/);
      expect(字).toContain("结算币种");
      expect(字).toMatch(/结算底价\s*¥\s*1,000,000/);
      expect(字).toContain("待确认");
      expect(字).toMatch(/已开票金额\s*¥\s*610,000/);
      expect(字).toContain("45.5%");
      // 预计成交金额：叫法统一、置灰、不能就地改、写明以结算金额为准
      expect(await page.locator('.proj-side .proj-info-k', { hasText: /^预计成交金额$/ }).count()).toBe(1);
      const 灰 = page.getByTestId("proj-amount-locked");
      expect(await 灰.innerText()).toContain("以结算金额为准");
      // 悬停写完整金额 + 原因
      expect(await 灰.getAttribute("data-tip")).toMatch(/^.+：订单阶段以结算金额为准，预计成交金额只能看，不能改$/);
      expect(await page.locator(".proj-side").getByRole("button", { name: "改金额" }).count()).toBe(0);
      // 提成卡的底价同一个叫法，但开着且订单阶段不摆可编辑框（写入口只在结算卡）
      expect(await page.locator(".pd-cm-row .pd-cm-k", { hasText: /^结算底价$/ }).count()).toBeGreaterThan(0);
      expect(await page.locator(".pd-cm-row").getByLabel("结算底价").count()).toBe(0);
      expect(await page.getByLabel("项目底价").count()).toBe(0);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);

  it("确认按钮防重复点：连点只调一次；返回「变了: false」不弹成功、写「已经确认过了」", async () => {
    const { page, errors } = await 打开页();
    try {
      await 摆(page, { 结算: 结算基 });
      await page.evaluate(() => { (window as unknown as { __确认结算回: object }).__确认结算回 = { ok: true, 变了: false, 状态: "已确认" }; });
      await page.getByTestId("proj-settle-confirm").click();
      const 确 = page.locator(".csq .ant-btn-primary");
      await 确.waitFor();
      await 确.dblclick();
      await expect.poll(() => 记(page, "__确认结算")).toBe(1);
      await page.locator(".ant-message").getByText("结算已经确认过了").waitFor();
      expect(await page.locator(".ant-message-success").count()).toBe(0);
      expect(await 记(page, "__确认结算")).toBe(1);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);

  it("确认成功弹成功；服务端回错就用它的原句", async () => {
    const { page, errors } = await 打开页();
    try {
      await 摆(page, { 结算: 结算基 });
      await page.getByTestId("proj-settle-confirm").click();
      await page.locator(".csq .ant-btn-primary").click();
      await page.locator(".ant-message-success").getByText("已确认，提成已按它固定").waitFor();
      // 确认带上页面此刻看到的结算金额和币种（服务端对不上会拒）
      expect(await page.evaluate(() => (window as unknown as { __确认结算: unknown[][] }).__确认结算[0])).toEqual(["p1", { 结算金额: 1341200, 币种: "CNY", 底价: 1000000, 底价币种: "CNY" }]);
      await page.evaluate(() => { (window as unknown as { __确认结算回: object }).__确认结算回 = { ok: false, error: "只有系统管理员或财务能填结算、确认结算" }; });
      await page.getByTestId("proj-settle-confirm").click();
      await page.locator(".csq .ant-btn-primary").click();
      await page.locator(".ant-message-error").getByText("只有系统管理员或财务能填结算、确认结算").waitFor();
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);

  it("撤销确认只有系统管理员：原因必填，框里写明提成一起退回、重新确认后再算；不写原因不调动作", async () => {
    const { page, errors } = await 打开页();
    try {
      await 摆(page, { 结算: { ...结算基, 状态: "已确认", 确认人: "财务甲", 确认于: new Date(0).toISOString(), 能撤销: true } });
      expect(await page.getByTestId("proj-settle-state").innerText()).toContain("已确认");
      expect(await page.getByTestId("proj-settle-state").innerText()).toContain("财务甲");
      // 已确认：财务不能再填，也没有「确认」
      expect(await page.getByTestId("proj-settle-fill").count()).toBe(0);
      expect(await page.getByTestId("proj-settle-confirm").count()).toBe(0);
      await page.getByTestId("proj-settle-revoke").click();
      const 框 = page.locator(".proj-settle-modal");
      expect(await 框.innerText()).toContain("这次确认固定的提成会一起退回，重新确认后再算");
      await 框.getByRole("button", { name: "撤销确认" }).click();
      expect(await 框.innerText()).toContain("撤销确认要写原因");
      expect(await 记(page, "__撤销结算")).toBe(0);
      await 框.getByLabel("撤销原因").fill("金额填错了");
      await 框.getByRole("button", { name: "撤销确认" }).click();
      await expect.poll(() => 记(page, "__撤销结算")).toBe(1);
      // 撤销带上页面看到的确认时刻（毫秒），服务端对不上就拒
      expect(await page.evaluate(() => (window as unknown as { __撤销结算: unknown[][] }).__撤销结算[0])).toEqual(["p1", "金额填错了", 0]);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);

  it("确认后财务有「改已开票金额」（电脑和手机宽都点得到）：只传已开票金额和页面看到的两样；待确认 / 只读角色没有这个按钮；服务端回错用原句", async () => {
    for (const 宽 of [1366, 390]) {
      const { page, errors } = await 打开页(宽);
      try {
        const 已确认 = { ...结算基, 状态: "已确认", 确认人: "财务甲", 确认于: new Date(0).toISOString() };
        // 待确认 / 只读：没有
        await 摆(page, { 结算: 结算基 });
        await page.getByTestId("proj-settle").waitFor();
        expect(await page.getByTestId("proj-settle-invoiced-edit").count()).toBe(0);
        await 摆(page, { 结算: { ...已确认, 能填: false } });
        expect(await page.getByTestId("proj-settle-invoiced-edit").count()).toBe(0);
        // 已确认 + 能填：有；点得到（没有被挡住 / 溢出屏幕外）
        await 摆(page, { 结算: 已确认 });
        const 钮 = page.getByTestId("proj-settle-invoiced-edit");
        await 钮.waitFor();
        await 钮.scrollIntoViewIfNeeded();
        const 盒 = await 钮.boundingBox();
        expect(盒 && 盒.x >= 0 && 盒.x + 盒.width <= 宽).toBe(true);
        await 钮.click();
        const 框 = page.locator(".proj-settle-modal");
        await 框.getByRole("spinbutton", { name: "已开票金额" }).fill("700000");
        // 原因必填：没写点保存 = 页面拦，不调服务端
        await 框.getByRole("button", { name: /保\s*存/ }).click();
        await 框.getByText("改已开票金额要写原因").waitFor();
        expect(await 记(page, "__改开票")).toBe(0);
        await 框.getByRole("textbox", { name: "改已开票金额的原因" }).fill("客户补开一张发票");
        await 框.getByRole("button", { name: /保\s*存/ }).click();
        await expect.poll(() => 记(page, "__改开票")).toBe(1);
        expect(await page.evaluate(() => (window as unknown as { __改开票: unknown[][] }).__改开票[0])).toEqual(["p1", 700000, { 已开票金额: 610000, 结算金额: 1341200 }, "客户补开一张发票"]);
        await page.locator(".ant-message-success").getByText("已改已开票金额").waitFor();
        // 服务端回错：框不关、显示原句
        await page.evaluate(() => { (window as unknown as Record<string, unknown>).__改开票回 = { ok: false, error: "刚有人改过，已刷新，请核对后再存" }; });
        await 钮.click();
        await 框.getByRole("spinbutton", { name: "已开票金额" }).fill("800000");
        await 框.getByRole("textbox", { name: "改已开票金额的原因" }).fill("再核一次");
        await 框.getByRole("button", { name: /保\s*存/ }).click();
        await 框.getByText("刚有人改过，已刷新，请核对后再存").waitFor();
        expect(errors).toEqual([]);
      } finally { await page.close(); }
    }
  }, 90_000);

  it("确认后底价没填：财务有「补结算底价」，补完走存项目底价；底价已固定或已填不给", async () => {
    const { page, errors } = await 打开页();
    try {
      const 已确认 = { ...结算基, 状态: "已确认", 底价: { 值: null, 币种: null, 已固定: false } };
      await 摆(page, { 结算: 已确认 });
      await page.getByTestId("proj-settle-addbase").click();
      const 框 = page.locator(".proj-settle-modal");
      await 框.getByRole("spinbutton", { name: "补结算底价" }).fill("800000");
      await 框.getByRole("button", { name: /保\s*存/ }).click();
      await page.locator(".ant-message-success").getByText("已补上结算底价").waitFor();
      await 摆(page, { 结算: { ...已确认, 底价: { 值: 5, 币种: "CNY", 已固定: false } } });
      await expect.poll(() => page.getByTestId("proj-settle-addbase").count()).toBe(0); // 摆完要等重画才没有，不能立刻数
      await 摆(page, { 结算: { ...已确认, 底价: { 值: null, 币种: null, 已固定: true } } });
      await expect.poll(() => page.getByTestId("proj-settle-addbase").count()).toBe(0); // 摆完要等重画才没有，不能立刻数
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);

  it("确认数对不上（别人刚改过 / 页面是旧的）：显示服务端原句、刷新页面数据一次、不自动重试，再点才再调", async () => {
    const { page, errors } = await 打开页();
    try {
      await 摆(page, { 结算: 结算基 });
      await page.evaluate(() => {
        const w = window as unknown as Record<string, unknown>;
        w.__刷新数 = 0; w.__刷新 = () => { (w.__刷新数 as number)++; };
        w.__确认结算回 = { ok: false, error: "页面上的结算金额或币种和库里不一致（刚被别人改过，或页面是旧的），请刷新页面核对后再确认" };
      });
      await page.getByTestId("proj-settle-confirm").click();
      await page.locator(".csq .ant-btn-primary").click();
      await page.locator(".ant-message-error").getByText("页面上的结算金额或币种和库里不一致").waitFor();
      await expect.poll(() => page.evaluate(() => (window as unknown as { __刷新数: number }).__刷新数)).toBe(1);
      expect(await 记(page, "__确认结算")).toBe(1);
      expect(await page.locator(".ant-message-success").count()).toBe(0);
      // 别的错也刷新一次（被别人确认 / 撤销、离开订单阶段、断网都一样），不自动重试
      await page.evaluate(() => { (window as unknown as Record<string, unknown>).__确认结算回 = { ok: false, error: "别的错" }; });
      await page.getByTestId("proj-settle-confirm").click();
      await page.locator(".csq .ant-btn-primary").click();
      await page.locator(".ant-message-error").getByText("别的错").waitFor();
      await expect.poll(() => page.evaluate(() => (window as unknown as { __刷新数: number }).__刷新数)).toBe(2);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);

  it("订单阶段负责人填不了底价：提成卡不给可编辑底价框（只读一格）；系统管理员（能填底价）才有框", async () => {
    const { page, errors } = await 打开页();
    try {
      const 提成 = { 币种: "CNY", 成交金额: 1234567.89, 项目底价: null, 比例: { 底价比例: 2, 溢价比例: 30 }, 范围: "外贸", 预估: null, 实际: null, 每人: [], 能改: false, 能填底价: false, 能更正: false, 组员: [], 分配: {} };
      await 摆(page, { 结算: { ...结算基, 能填: false, 底价: null }, 提成 });
      await page.getByTestId("proj-settle").waitFor();
      expect(await page.getByLabel("结算底价").count()).toBe(0);
      expect(await page.getByLabel("项目底价").count()).toBe(0);
      // 系统管理员（能填底价 = 真）：开着且订单阶段提成卡也不摆可编辑框（写入口只在结算卡，带「看到的」核对）；预估说明用结算底价叫法
      await 摆(page, { 结算: { ...结算基, 能填: false, 底价: null }, 提成: { ...提成, 能填底价: true } });
      await page.getByTestId("proj-settle").waitFor();
      expect(await page.locator(".pd-cm-row").getByLabel("结算底价").count()).toBe(0);
      expect(await page.locator(".pd-cm-row").getByLabel("项目底价").count()).toBe(0);
      expect(await page.getByText("填了结算底价才算得出来").count()).toBeGreaterThan(0);
      // 开关关着：系统管理员照旧有项目底价框
      await 摆(page, { 结算: undefined, 提成: { ...提成, 能填底价: true } });
      await expect.poll(() => page.getByLabel("项目底价").count()).toBeGreaterThan(0);
      expect(await page.getByText("填了项目底价才算得出来").count()).toBeGreaterThan(0);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);

  it("开着但还在商机阶段：提成卡仍有项目底价框（负责人填），「实际提成」说明写「由财务确认结算后固定」", async () => {
    const { page, errors } = await 打开页();
    try {
      const 提成 = { 币种: "CNY", 成交金额: 1000, 项目底价: null, 比例: { 底价比例: 2, 溢价比例: 30 }, 范围: "外贸", 预估: null, 实际: null, 每人: [], 能改: true, 能填底价: true, 能更正: false, 组员: [], 分配: {} };
      await 摆(page, { 结算: { ...结算基, 订单: false, 状态: null }, 提成 });
      await expect.poll(() => page.getByLabel("项目底价").count()).toBeGreaterThan(0);
      expect(await page.getByText("由财务确认结算后固定").count()).toBeGreaterThan(0);
      expect(await page.getByText("赢单（进到订单阶段）时固定").count()).toBe(0);
      await 摆(page, { 结算: undefined, 提成 });
      await expect.poll(() => page.getByText("赢单（进到订单阶段）时固定").count()).toBeGreaterThan(0);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);

  it("只读角色：能填 / 能撤销都是假、底价不给 = 没有任何按钮，也不出结算底价一行；填结算框存时只交本人改过的格", async () => {
    const { page, errors } = await 打开页();
    try {
      await 摆(page, { 结算: { ...结算基, 能填: false, 能撤销: false, 底价: null } });
      const 块 = page.getByTestId("proj-settle");
      await 块.waitFor();
      // 1217A-179：总览卡把定金 / 合同金额等行夹在结算块里（就地改的笔也是 button），所以只数结算自己的按钮
      expect(await 块.locator('button[data-testid^="proj-settle"]').count()).toBe(0);
      expect(await 块.innerText()).not.toContain("结算底价");
      // 12-16 审后：只读角色 = 能改 为假 + 结算块里按钮总数为 0（就地改的笔也是 button，能改为真时会有）
      await 摆(page, { 结算: { ...结算基, 能填: false, 能撤销: false, 底价: null } }, false);
      await page.getByTestId("proj-settle").waitFor();
      expect(await page.getByTestId("proj-settle").locator("button").count()).toBe(0);
      await 摆(page, { 结算: 结算基 });
      await page.getByTestId("proj-settle-fill").click();
      const 框 = page.locator(".proj-settle-modal");
      await 框.getByLabel("结算金额").fill("1500000");
      await 框.getByRole("button", { name: /保\s*存/ }).click();
      await expect.poll(() => 记(page, "__填结算")).toBe(1);
      const 参 = await page.evaluate(() => (window as unknown as { __填结算: unknown[][] }).__填结算[0]);
      expect(参[0]).toBe("p1");
      // 没动的已开票金额、底价不传（不传 = 服务端不动）
      expect(参[1]).toEqual({ 看到的: { 结算金额: 1341200, 币种: "CNY", 底价: 1000000, 底价币种: "CNY", 已开票金额: 610000 }, 结算金额: 1500000, 币种: "CNY" });
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);

  it("填结算：底价原币种和所选结算币种不同不预填并写明重填；币种空当项目币种；没填过结算币种默认人民币", async () => {
    const { page, errors } = await 打开页();
    try {
      // 底价按 USD 填过、结算币种 CNY：不预填，写明「原来按 USD 填的 1,000，请按 CNY 重填」
      await 摆(page, { 结算: { ...结算基, 底价: { 值: 1000, 币种: "USD", 已固定: false } } });
      expect(await page.getByTestId("proj-settle-base").innerText()).toMatch(/US\$\s*1,000/);
      await page.getByTestId("proj-settle-fill").click();
      const 框 = page.locator(".proj-settle-modal");
      expect(await 框.getByRole("spinbutton", { name: "结算底价" }).inputValue()).toBe("");
      expect(await 框.getByTestId("proj-settle-rebase-tip").innerText()).toBe("原来按 USD 填的 1,000，请按 CNY 重填");
      await 框.getByRole("button", { name: /取\s*消/ }).click();
      // 币种相同照常预填、没有说明
      await 摆(page, { 结算: { ...结算基, 底价: { 值: 1000, 币种: "CNY", 已固定: false } } });
      await page.getByTestId("proj-settle-fill").click();
      expect(await page.locator(".proj-settle-modal").getByRole("spinbutton", { name: "结算底价" }).inputValue()).toMatch(/1,?000/);
      expect(await page.getByTestId("proj-settle-rebase-tip").count()).toBe(0);
      await page.locator(".proj-settle-modal").getByRole("button", { name: /取\s*消/ }).click();
      // 结算币种还没填：默认人民币（不取项目币种）
      await 摆(page, { currency: "USD", contractCurrency: "USD", 结算: { ...结算基, 金额: null, 币种: null, 状态: null, 已开票金额: null, 开票比: null, 底价: { 值: null, 币种: null, 已固定: false } } });
      await page.getByTestId("proj-settle-fill").click();
      expect(await page.locator(".proj-settle-modal").getByRole("combobox", { name: "结算币种" }).locator("xpath=ancestor::div[contains(@class,'ant-select')]").first().innerText()).toContain("CNY");
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);

  it("填结算只交本人改过的格：甲打开时底价空、乙补了底价、甲只改结算金额 = 不传底价（乙的还在）；本人清空才传 null", async () => {
    const { page, errors } = await 打开页();
    try {
      const 空底价 = { ...结算基, 底价: { 值: null, 币种: null, 已固定: false } };
      await 摆(page, { 结算: 空底价 });
      await page.getByTestId("proj-settle-fill").click();
      const 框 = page.locator(".proj-settle-modal");
      // 乙在别处补了底价（页面刷新带来新数据），甲的框还开着
      await 摆(page, { 结算: { ...结算基, 底价: { 值: 800000, 币种: "CNY", 已固定: false } } });
      await 框.getByLabel("结算金额").fill("1500000");
      await 框.getByRole("button", { name: /保\s*存/ }).click();
      await expect.poll(() => 记(page, "__填结算")).toBe(1);
      expect(await page.evaluate(() => (window as unknown as { __填结算: unknown[][] }).__填结算[0][1])).toEqual({ 看到的: { 结算金额: 1341200, 币种: "CNY", 底价: 800000, 底价币种: "CNY", 已开票金额: 610000 }, 结算金额: 1500000, 币种: "CNY" });
      // 本人清空底价才传 null
      await 摆(page, { 结算: { ...结算基, 底价: { 值: 800000, 币种: "CNY", 已固定: false } } });
      await page.getByTestId("proj-settle-fill").click();
      await 框.getByRole("spinbutton", { name: "结算底价" }).fill("");
      await 框.getByRole("button", { name: /保\s*存/ }).click();
      await expect.poll(() => 记(page, "__填结算")).toBe(2);
      expect(await page.evaluate(() => (window as unknown as { __填结算: unknown[][] }).__填结算[1][1])).toMatchObject({ 底价: null });
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);

  it("补结算底价：底价币种和结算币种不同且提成没固定也给；补完按实际说（固定了才说提成已固定）", async () => {
    const { page, errors } = await 打开页();
    try {
      const 币种不同 = { ...结算基, 状态: "已确认", 底价: { 值: 1000, 币种: "USD", 已固定: false } };
      await 摆(page, { 结算: 币种不同 });
      await page.getByTestId("proj-settle-addbase").click();
      const 框 = page.locator(".proj-settle-modal");
      expect(await 框.getByTestId("proj-settle-rebase-tip").innerText()).toBe("原来按 USD 填的 1,000，请按 CNY 重填");
      await page.evaluate(() => { (window as unknown as Record<string, unknown>).__存底价回 = { ok: true, 变了: true, 固定了: false }; });
      await 框.getByRole("spinbutton", { name: "补结算底价" }).fill("900000");
      await 框.getByRole("button", { name: /保\s*存/ }).click();
      await page.locator(".ant-message-success").getByText("已补上结算底价").waitFor();
      expect(await page.locator(".ant-message-success").innerText()).not.toContain("提成已");
      await page.evaluate(() => { document.querySelectorAll(".ant-message-notice").forEach((n) => n.remove()); (window as unknown as Record<string, unknown>).__存底价回 = { ok: true, 变了: true, 固定了: true }; });
      await page.getByTestId("proj-settle-addbase").click();
      await 框.getByRole("spinbutton", { name: "补结算底价" }).fill("900000");
      await 框.getByRole("button", { name: /保\s*存/ }).click();
      await page.locator(".ant-message-success").getByText("已补上结算底价，提成已按它固定").waitFor();
      // 币种相同且已填的不给；已固定的不给
      await 摆(page, { 结算: { ...币种不同, 底价: { 值: 1000, 币种: "CNY", 已固定: false } } });
      await expect.poll(() => page.getByTestId("proj-settle-addbase").count()).toBe(0); // 摆完要等重画才没有，不能立刻数
      await 摆(page, { 结算: { ...币种不同, 底价: { 值: 1000, 币种: "USD", 已固定: true } } });
      await expect.poll(() => page.getByTestId("proj-settle-addbase").count()).toBe(0); // 摆完要等重画才没有，不能立刻数
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);

  it("底价是负责人本人填的（T-0696）：填结算框里这一格只读、照原币种显示，换币种写明请 TA 重填，只交结算金额和币种；已确认不摆补结算底价，写请 TA 重填；1280 和 390 都不出屏", async () => {
    for (const 宽 of [1280, 390]) {
      const { page, errors } = await 打开页(宽);
      try {
        const 本人填 = { ...结算基, 底价: { 值: 1000, 币种: "CNY", 已固定: false, 财务能写: false } };
        await 摆(page, { 结算: 本人填 });
        await page.getByTestId("proj-settle-fill").click();
        const 框 = page.locator(".proj-settle-modal");
        const 格 = 框.getByRole("spinbutton", { name: "结算底价" });
        await 格.waitFor();
        expect(await 格.isDisabled()).toBe(true);
        expect(await 格.inputValue()).toBe("1,000");
        expect(await 框.getByTestId("proj-settle-base-ro").innerText()).toBe("底价由负责人本人填，这里只能看");
        await 框.getByRole("button", { name: /取\s*消/ }).click();
        await 摆(page, { 结算: { ...本人填, 状态: "已确认", 底价: { ...本人填.底价, 币种: "USD" } } });
        await page.getByTestId("proj-settle-base-owner").waitFor();
        expect(await page.getByTestId("proj-settle-base-owner").innerText()).toBe("底价由负责人本人填，请 TA 按 CNY 重填");
        expect(await page.getByTestId("proj-settle-addbase").count()).toBe(0);
        const 框位 = (await page.getByTestId("proj-settle-base-owner").boundingBox())!;
        expect(框位.x).toBeGreaterThanOrEqual(0);
        expect(框位.x + 框位.width).toBeLessThanOrEqual(宽);
        expect(errors).toEqual([]);
      } finally { await page.close(); }
    }
  }, 90_000);

  it("确认框列出结算金额 + 币种、结算底价（没填只写「没填」）；提成会怎样照服务端给的原句写，前端不另判（T-0882）", async () => {
    const { page, errors } = await 打开页();
    try {
      await 摆(page, { 结算: 结算基 });
      await page.getByTestId("proj-settle-confirm").click();
      const 说 = await page.getByTestId("proj-settle-confirm-tip").innerText();
      expect(说).toMatch(/结算金额：¥\s*1,341,200（CNY）/);
      expect(说).toMatch(/结算底价：¥\s*1,000,000/);
      await page.keyboard.press("Escape");
      await 摆(page, { 结算: { ...结算基, 底价: { 值: null, 币种: null, 已固定: false }, 确认后提成: { 会固定: true, 话: "编造的服务端原句" } } });
      await page.getByTestId("proj-settle-confirm").click();
      const 没填说 = await page.getByTestId("proj-settle-confirm-tip").innerText();
      expect(没填说).toMatch(/结算底价：没填\n编造的服务端原句\n/);
      expect(没填说).not.toContain("不固定");
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);

  it("出错一律刷新一次、框里已填的内容保留（填结算、补底价、撤销）", async () => {
    const { page, errors } = await 打开页();
    try {
      await 摆(page, { 结算: 结算基 });
      await page.evaluate(() => {
        const w = window as unknown as Record<string, unknown>;
        w.__刷新数 = 0; w.__刷新 = () => { (w.__刷新数 as number)++; };
        w.__填结算回 = { ok: false, error: "已经确认了，不能再改" };
      });
      await page.getByTestId("proj-settle-fill").click();
      const 框 = page.locator(".proj-settle-modal");
      await 框.getByLabel("结算金额").fill("1500000");
      await 框.getByRole("button", { name: /保\s*存/ }).click();
      await 框.getByRole("alert").getByText("已经确认了，不能再改").waitFor();
      await expect.poll(() => page.evaluate(() => (window as unknown as { __刷新数: number }).__刷新数)).toBe(1);
      expect(await 框.getByLabel("结算金额").inputValue()).toMatch(/1,?500,?000/);
      await 框.getByRole("button", { name: /取\s*消/ }).click();
      // 撤销：别人撤过 / 重新确认过
      await 摆(page, { 结算: { ...结算基, 状态: "已确认", 确认人: "财务甲", 确认于: new Date(0).toISOString(), 能撤销: true } });
      await page.evaluate(() => { (window as unknown as Record<string, unknown>).__撤销结算回 = { ok: false, error: "确认已经变了" }; });
      await page.getByTestId("proj-settle-revoke").click();
      await 框.getByLabel("撤销原因").fill("写错了");
      await 框.getByRole("button", { name: "撤销确认" }).click();
      await 框.getByRole("alert").getByText("确认已经变了").waitFor();
      await expect.poll(() => page.evaluate(() => (window as unknown as { __刷新数: number }).__刷新数)).toBe(2);
      expect(await 框.getByLabel("撤销原因").inputValue()).toBe("写错了");
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);

  it("「没填底价」：开着时财务点了跳到结算块并打开对应框（待确认填结算、已确认补底价），悬停写本人填、没填时你可以补；关着不变", async () => {
    const { page, errors } = await 打开页();
    try {
      await 摆(page, { 结算: { ...结算基, 底价: { 值: null, 币种: null, 已固定: false } }, 底价提示: { 能填: true } });
      const 钮 = page.locator(".proj-head").getByRole("button", { name: "没填结算底价", exact: true });
      await 钮.hover();
      await page.locator(".ant-tooltip").getByText("由项目负责人本人填，没填时你可以补，确认结算后才固定提成").waitFor();
      await 钮.click();
      await page.locator(".proj-settle-modal").getByText("改结算", { exact: true }).waitFor();
      await page.locator(".proj-settle-modal").getByRole("button", { name: /取\s*消/ }).click();
      await 摆(page, { 结算: { ...结算基, 状态: "已确认", 底价: { 值: null, 币种: null, 已固定: false } }, 底价提示: { 能填: true } });
      await page.locator(".proj-head").getByRole("button", { name: "没填结算底价", exact: true }).click();
      await page.locator(".proj-settle-modal").getByText("补结算底价", { exact: true }).first().waitFor();
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);

  /* T-0696：隐藏结算底价开着 */
  const 隐卡 = { 币种: "CNY", 成交币种: "CNY", 成交金额: 120077, 项目底价: null, 比例: null, 范围: "不限", 单设: null, 预估: null, 预估合计: 16711.35, 隐底价: true, 实际: null, 口径: "底价", 结算金额比例: null, 结算金额预估: null, 结算金额实际: null, 线下结清: null, 待判定: null,
    每人: [{ userId: "u1", name: "测试负责人", 比例: 100, 金额: 16711.35, 组长: true }], 能改: false, 能填底价: false, 能更正: false, 组员: [], 分配: {} };
  const 没底价 = { ...结算基, 能填: false, 底价: null };
  it("藏底价的人看提成卡：预估只写合计，不写底价、溢价、比例，也不说「填了底价才算得出来」；已固定没换过口径的不写「换口径前」", async () => {
    const { page, errors } = await 打开页();
    try {
      await 摆(page, { 结算: 没底价, 提成: 隐卡 });
      const 行 = page.locator(".pd-cm-row");
      await expect.poll(async () => (await 行.allInnerTexts()).join("|")).toContain("16,711.35");
      const 字 = async () => (await 行.allInnerTexts()).join("|");
      expect(await 字()).not.toMatch(/底价|溢价|比例/);
      await 摆(page, { 结算: 没底价, 提成: { ...隐卡, 预估合计: null, 每人: [] } });
      await expect.poll(字).toContain("暂时算不出来");
      expect(await 字()).not.toMatch(/底价|溢价/);
      await 摆(page, { 结算: 没底价, 提成: { ...隐卡, 预估合计: null, 结算金额实际: { 成交金额: 120077, 结算金额比例: null, 合计: 16711.35, 固定于: "x" } } });
      await expect.poll(字).toContain("赢单时固定，已固定的不变");
      expect(await 字()).not.toMatch(/底价|溢价|换口径/);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);

  it("藏比例的人看按结算金额的提成卡：只写口径和合计，不写比例、不说待配", async () => {
    const { page, errors } = await 打开页();
    try {
      const 金额卡 = { ...隐卡, 预估合计: undefined, 口径: "结算金额", 比例隐: true, 结算金额预估: { 成交金额: 120077, 结算金额比例: null, 合计: 7648.9 } };
      const 字 = async () => (await page.locator(".pd-cm-row").allInnerTexts()).join("|");
      await 摆(page, { 结算: 没底价, 提成: 金额卡 });
      await expect.poll(字).toContain("7,648.90");
      expect(await 字()).toContain("按结算金额");
      expect(await 字()).not.toMatch(/比例|%|null/);
      await 摆(page, { 结算: 没底价, 提成: { ...金额卡, 结算金额实际: { 成交金额: 120077, 结算金额比例: null, 比例隐: true, 合计: 7648.9, 固定于: "x" } } });
      await expect.poll(字).toContain("赢单时按结算金额固定");
      expect(await 字()).not.toMatch(/比例|%|null|底价/);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);

  it("按底价提成的负责人本人（订单阶段）：头部标记点了去提成卡的结算底价格，悬停写本人填；存的时候带看到的和币种", async () => {
    const { page, errors } = await 打开页();
    try {
      const 看到的 = { 结算币种: "USD", 底价: null, 底价币种: null };
      const { 隐底价: _隐, 预估合计: _合, ...明 } = 隐卡;
      const 提成 = { ...明, 比例: { 底价比例: 2, 溢价比例: 30 }, 能填底价: true, 待补底价: true, 本人填: { 币: "USD", 看到的 } };
      await 摆(page, { 结算: { ...没底价, 币种: "USD", 底价: { 值: null, 币种: null, 已固定: false } }, 提成, 底价提示: { 能填: true, 本人: true } });
      const 钮 = page.locator(".proj-head").getByRole("button", { name: "没填结算底价", exact: true });
      await 钮.hover();
      await page.locator(".ant-tooltip").getByText("由你本人在提成卡里填").waitFor();
      await 钮.click();
      await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "结算底价");
      const 行 = page.locator(".pd-cm-row").filter({ has: page.getByLabel("结算底价") });
      await 行.getByLabel("结算底价").fill("5000");
      await 行.getByRole("button", { name: /保\s*存/ }).click();
      await expect.poll(() => page.evaluate(() => (window as unknown as { __存底价?: unknown[] }).__存底价)).toEqual([["p1", 5000, 看到的, null, "USD"]]);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);

  it("填结算「刚有人改过」：提示 + 刷新一次 + 框里已填的留着；刷新后再存带最新看到的（甲只改金额，乙的底价不被盖）", async () => {
    const { page, errors } = await 打开页();
    try {
      await 摆(page, { 结算: { ...结算基, 底价: { 值: null, 币种: null, 已固定: false } } });
      await page.evaluate(() => {
        const w = window as unknown as Record<string, unknown>;
        w.__刷新数 = 0; w.__刷新 = () => { (w.__刷新数 as number)++; };
        w.__填结算回 = { ok: false, error: "刚有人改过，已刷新，请核对后再存" };
      });
      await page.getByTestId("proj-settle-fill").click();
      const 框 = page.locator(".proj-settle-modal");
      await 框.getByLabel("结算金额").fill("1500000");
      await 框.getByRole("button", { name: /保\s*存/ }).click();
      await 框.getByRole("alert").getByText("刚有人改过，已刷新，请核对后再存").waitFor();
      await expect.poll(() => page.evaluate(() => (window as unknown as { __刷新数: number }).__刷新数)).toBe(1);
      expect(await 框.getByLabel("结算金额").inputValue()).toMatch(/1,?500,?000/);
      const 第一次 = await page.evaluate(() => (window as unknown as { __填结算: { 看到的: { 底价: number | null } }[][] }).__填结算[0][1].看到的.底价);
      expect(第一次).toBeNull();
      // 刷新带来乙补的底价；甲再存：看到的是最新的，且不传底价
      await 摆(page, { 结算: { ...结算基, 底价: { 值: 800000, 币种: "CNY", 已固定: false } } });
      await page.evaluate(() => { (window as unknown as Record<string, unknown>).__填结算回 = { ok: true, 变了: true, 状态: "待确认" }; });
      await 框.getByRole("button", { name: /保\s*存/ }).click();
      await expect.poll(() => 记(page, "__填结算")).toBe(2);
      const 二 = await page.evaluate(() => (window as unknown as { __填结算: Record<string, unknown>[][] }).__填结算[1][1]);
      expect(二).toMatchObject({ 看到的: { 底价: 800000 }, 结算金额: 1500000 });
      expect(二).not.toHaveProperty("底价");
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);

  it("点「改结算」打开的弹框标题写「改结算」；还没填过（按钮写「填结算」）标题写「填结算」", async () => {
    const { page, errors } = await 打开页();
    try {
      await 摆(page, { 结算: 结算基 });
      expect(await page.getByTestId("proj-settle-fill").innerText()).toMatch(/改\s*结算/);
      await page.getByTestId("proj-settle-fill").click();
      await page.locator(".proj-settle-modal .ant-modal-title").getByText("改结算", { exact: true }).waitFor();
      expect(await page.locator(".proj-settle-modal .ant-modal-title").getByText("填结算", { exact: true }).count()).toBe(0);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
    const 新 = await 打开页();
    try {
      await 摆(新.page, { 结算: { ...结算基, 金额: null, 币种: null, 状态: null, 已开票金额: null, 可开票金额: null, 开票比: null } });
      expect(await 新.page.getByTestId("proj-settle-fill").innerText()).toMatch(/填\s*结算/);
      await 新.page.getByTestId("proj-settle-fill").click();
      await 新.page.locator(".proj-settle-modal .ant-modal-title").getByText("填结算", { exact: true }).waitFor();
      expect(新.errors).toEqual([]);
    } finally { await 新.page.close(); }
  }, 60_000);
  it("状态空（还没填过结算）点头部「没填底价」也开填结算框", async () => {
    const { page, errors } = await 打开页();
    try {
      await 摆(page, { 结算: { ...结算基, 金额: null, 币种: null, 状态: null, 已开票金额: null, 开票比: null, 底价: { 值: null, 币种: null, 已固定: false } }, 底价提示: { 能填: true } });
      await page.locator(".proj-head").getByRole("button", { name: "没填结算底价", exact: true }).click();
      await page.locator(".proj-settle-modal").getByText("填结算", { exact: true }).waitFor();
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);

  it("补底价出错、断网抛错都刷新一次；填结算、确认、撤销断网也刷新并提示；补底价带看到的结算币种和底价", async () => {
    const { page, errors } = await 打开页();
    try {
      const 已确认 = { ...结算基, 状态: "已确认", 确认人: "财务甲", 确认于: new Date(0).toISOString(), 能撤销: true, 底价: { 值: null, 币种: null, 已固定: false } };
      await 摆(page, { 结算: 已确认 });
      await page.evaluate(() => {
        const w = window as unknown as Record<string, unknown>;
        w.__刷新数 = 0; w.__刷新 = () => { (w.__刷新数 as number)++; };
        w.__存底价回 = { ok: false, error: "刚有人改过，已刷新，请核对后再存" };
      });
      const 刷 = () => page.evaluate(() => (window as unknown as { __刷新数: number }).__刷新数);
      await page.getByTestId("proj-settle-addbase").click();
      const 框 = page.locator(".proj-settle-modal");
      await 框.getByRole("spinbutton", { name: "补结算底价" }).fill("800000");
      await 框.getByRole("button", { name: /保\s*存/ }).click();
      await 框.getByRole("alert").getByText("刚有人改过").waitFor();
      expect(await 刷()).toBe(1);
      expect(await page.evaluate(() => (window as unknown as { __存底价: unknown[][] }).__存底价[0])).toEqual(["p1", 800000, { 结算币种: "CNY", 底价: null, 底价币种: null }, null]);
      await page.evaluate(() => { (window as unknown as Record<string, unknown>).__存底价抛 = true; });
      await 框.getByRole("button", { name: /保\s*存/ }).click();
      await page.locator(".ant-message-error").getByText("没成功，请稍后再试").first().waitFor();
      await expect.poll(刷).toBe(2);
      await 框.getByRole("button", { name: /取\s*消/ }).click();
      // 撤销断网
      await page.evaluate(() => { (window as unknown as Record<string, unknown>).__撤销结算抛 = true; });
      await page.getByTestId("proj-settle-revoke").click();
      await 框.getByLabel("撤销原因").fill("写错了");
      await 框.getByRole("button", { name: "撤销确认" }).click();
      await expect.poll(刷).toBe(3);
      expect(await 框.getByLabel("撤销原因").inputValue()).toBe("写错了");
      await 框.getByRole("button", { name: /取\s*消/ }).click();
      // 填结算断网
      await 摆(page, { 结算: 结算基 });
      await page.evaluate(() => { (window as unknown as Record<string, unknown>).__填结算抛 = true; });
      await page.getByTestId("proj-settle-fill").click();
      await 框.getByRole("button", { name: /保\s*存/ }).click();
      await expect.poll(刷).toBe(4);
      await 框.getByRole("button", { name: /取\s*消/ }).click();
      // 确认断网
      await page.evaluate(() => { (window as unknown as Record<string, unknown>).__确认结算抛 = true; });
      await page.getByTestId("proj-settle-confirm").click();
      await page.locator(".csq .ant-btn-primary").click();
      await expect.poll(刷).toBe(5);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);

  it("确认框：底价币种和结算币种不同时前端不自己下结论，只写服务端给的那句（按公式、按结算金额提成的不看底价币种，T-0882）", async () => {
    const { page, errors } = await 打开页();
    try {
      await 摆(page, { 结算: { ...结算基, 底价: { 值: 1000, 币种: "USD", 已固定: false }, 确认后提成: { 会固定: false, 话: "编造的不固定原句" } } });
      await page.getByTestId("proj-settle-confirm").click();
      const 不同说 = await page.getByTestId("proj-settle-confirm-tip").innerText();
      expect(不同说).toContain("编造的不固定原句");
      expect(不同说).not.toContain("底价币种不同");
      await page.keyboard.press("Escape");
      await 摆(page, { 结算: 结算基 });
      await page.getByTestId("proj-settle-confirm").click();
      expect(await page.getByTestId("proj-settle-confirm-tip").innerText()).not.toContain("底价币种不同");
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);

  it("撤销框写明这次是谁、什么时候确认的；刷新后确认时刻变了要点「我看过了」才能撤；历史迁移行（确认时刻空）传 0", async () => {
    const { page, errors } = await 打开页();
    try {
      const 已确认 = { ...结算基, 状态: "已确认", 确认人: "财务甲", 确认于: new Date(0).toISOString(), 能撤销: true };
      await 摆(page, { 结算: 已确认 });
      await page.getByTestId("proj-settle-revoke").click();
      const 框 = page.locator(".proj-settle-modal");
      expect(await 框.getByTestId("proj-settle-revoke-who").innerText()).toContain("财务甲");
      expect(await 框.getByTestId("proj-settle-revoke-changed").count()).toBe(0);
      // 别人撤了又重新确认：时刻变了
      await 摆(page, { 结算: { ...已确认, 确认于: new Date(60_000).toISOString() } });
      await 框.getByTestId("proj-settle-revoke-changed").waitFor();
      await 框.getByLabel("撤销原因").fill("原因");
      expect(await 框.getByRole("button", { name: "撤销确认" }).isDisabled()).toBe(true);
      await 框.getByTestId("proj-settle-revoke-seen").click();
      await 框.getByRole("button", { name: "撤销确认" }).click();
      await expect.poll(() => 记(page, "__撤销结算")).toBe(1);
      expect(await page.evaluate(() => (window as unknown as { __撤销结算: unknown[][] }).__撤销结算[0])).toEqual(["p1", "原因", 60000]);
      // 历史迁移行：确认时刻空，传 0
      await 摆(page, { 结算: { ...已确认, 确认人: null, 确认于: null } });
      await page.getByTestId("proj-settle-revoke").click();
      await 框.getByLabel("撤销原因").fill("迁移行");
      await 框.getByRole("button", { name: "撤销确认" }).click();
      await expect.poll(() => 记(page, "__撤销结算")).toBe(2);
      expect(await page.evaluate(() => (window as unknown as { __撤销结算: unknown[][] }).__撤销结算[1])).toEqual(["p1", "迁移行", 0]);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);

  it("提成卡文字开 / 关两种：开着写「由财务确认结算后固定」、叫结算底价；关着写「赢单（进到订单阶段）时固定」、叫项目底价", async () => {
    const { page, errors } = await 打开页();
    try {
      const 提成 = { 币种: "CNY", 成交金额: 1234567.89, 项目底价: null, 比例: { 底价比例: 2, 溢价比例: 30 }, 范围: "外贸", 预估: null, 实际: null, 每人: [], 能改: false, 能填底价: true, 能更正: false, 组员: [], 分配: {} };
      await 摆(page, { 结算: 结算基, 提成 });
      await expect.poll(() => page.getByText("由财务确认结算后固定").count()).toBeGreaterThan(0);
      expect(await page.getByText("赢单（进到订单阶段）时固定").count()).toBe(0);
      await 摆(page, { 结算: undefined, 提成 });
      await expect.poll(() => page.getByText("赢单（进到订单阶段）时固定").count()).toBeGreaterThan(0);
      expect(await page.getByText("由财务确认结算后固定").count()).toBe(0);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);

  it("商机阶段没填底价（财务管理开着，结算.订单 = 假）：标记不写「由财务填」，点了落到提成卡的底价格；完成节点框打不开时点「底价」小块也去那里", async () => {
    const { page, errors } = await 打开页();
    try {
      const 提成 = { 币种: "CNY", 成交金额: 1000, 项目底价: null, 比例: { 底价比例: 2, 溢价比例: 30 }, 范围: "外贸", 预估: null, 实际: null, 每人: [], 能改: true, 能填底价: true, 能更正: false, 组员: [], 分配: {} };
      const 商机 = { phase: "商机", node: "成交推进", result: null, 结算: { ...结算基, 订单: false }, 提成 };
      const 焦点 = () => page.evaluate(() => { const a = document.activeElement; return a?.tagName === "INPUT" && a.closest("#project-commission-fold") ? a.getAttribute("aria-label") : null; });
      await 摆(page, { ...商机, 底价提示: { 能填: true } });
      const 钮 = page.getByRole("button", { name: "没填底价" });
      await 钮.waitFor();
      await 钮.hover();
      await page.locator(".ant-tooltip").getByText("还没填底价").waitFor();
      expect(await page.locator(".ant-tooltip").innerText()).not.toMatch(/财务|这个订单/);
      await 钮.click();
      await expect.poll(焦点).toMatch(/底价/);
      // 仅上级推：负责人开不了完成节点框，点缺项小块「底价」去提成卡，不说「在右栏项目资料里填」
      const 缺 = (底价: object) => ({ ...商机, 能改节点: false, 底价提示: null, 必填: { 配了: ["底价"], 还差: ["底价"], 底价 } });
      await page.evaluate(() => (document.activeElement as HTMLElement).blur());
      await 摆(page, 缺({ 能填: true, 话: "在提成卡填" }));
      await 展开缺项(page);
      const 块 = page.locator(".proj-miss-chip", { hasText: "底价" });
      await 块.click();
      await expect.poll(焦点).toMatch(/底价/);
      await 摆(page, 缺({ 能填: false, 话: "底价由项目负责人「乙」填，请先找 TA 填好" }));
      await 块.click();
      await page.getByText("底价由项目负责人「乙」填，请先找 TA 填好").first().waitFor();
      expect(await page.getByText("在右栏项目资料里填").count()).toBe(0);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);

  it("开票%：分母空显示「—」、超过 100% 照实；长数字和外币一行不撑破页面（1280 / 1440 / 390）", async () => {
    for (const 宽 of [1280, 1440, 390]) {
      const { page, errors } = await 打开页(宽);
      try {
        await 摆(page, { 结算: { ...结算基, 金额: null, 币种: null, 状态: null, 已开票金额: 100, 开票比: null, 底价: null } });
        await page.getByTestId("proj-settle").waitFor();
        expect(await page.getByTestId("proj-settle-pct").innerText()).toBe("—");
        await 摆(page, { 结算: { ...结算基, 金额: 99999999999.99, 币种: "USD", 已开票金额: 999999999999.99, 已开票币种: "USD", 开票比: 1000, 底价: { 值: 88888888888.88, 币种: "USD", 已固定: false } } });
        await expect.poll(async () => await page.getByTestId("proj-settle-pct").innerText()).toBe("1,000%");
        const 量 = await page.evaluate(() => ({ 页横滚: document.documentElement.scrollWidth > window.innerWidth, 行溢出: [...document.querySelectorAll<HTMLElement>('[data-testid="proj-settle"] .proj-one')].filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).textOverflow !== "ellipsis").length }));
        expect(量, `宽 ${宽}`).toEqual({ 页横滚: false, 行溢出: 0 });
        expect(errors).toEqual([]);
      } finally { await page.close(); }
    }
  }, 120_000);
});

it("T-0466 商机丢单：字典有「丢单原因」就能点选（390 / 1280 框不出屏），只点选也能确定，写进原来的备注；没配选项照旧只写文字", async () => {
  for (const w of [390, 1280]) {
    const { page, errors } = await open(true, w);
    try {
      const 开 = async (丢单: string[]) => {
        await 盖(page, { phase: "商机", node: "方案敲定", 原因选项: { 回收: [], 无效: [], 丢单 } });
        await page.waitForFunction(() => document.querySelector(".proj-stage-tab.is-on")?.textContent?.startsWith("商机"));
        await page.getByRole("button", { name: "更多进程操作" }).click();
        await page.getByRole("menuitem", { name: /终止进程/ }).click();
        await page.getByRole("dialog").filter({ hasText: "终止进程？" }).getByRole("button", { name: /^继\s*续$/ }).click();
        const 框 = page.getByRole("dialog").filter({ hasText: /终止进程：/ });
        await 框.waitFor();
        return 框;
      };
      const 空 = await 开([]);
      expect(await 空.locator(".ant-select").count()).toBe(0);
      await 空.getByRole("button", { name: /^取\s*消$/ }).click();
      await 空.waitFor({ state: "hidden" });
      const 框 = await 开(["价格超预算", "选了别家"]);
      const 定 = 框.getByRole("button", { name: /^确\s*定$/ });
      expect(await 定.isDisabled()).toBe(true);
      await 框.getByRole("combobox", { name: "丢单原因" }).click();
      // 下拉还在展开时点会点空：等动画停了再点
      await page.waitForFunction(() => { const e = document.querySelector(".ant-select-dropdown:not(.ant-select-dropdown-hidden)"); return !!e && !/-(enter|appear)/.test(e.className) && e.getAnimations({ subtree: true }).every((a) => a.playState !== "running"); });
      await 选到(page, 框.getByRole("combobox", { name: "丢单原因" }), "选了别家");
      await expect.poll(() => 定.isDisabled(), { message: `宽 ${w} 选了原因，「确定」能点` }).toBe(false);
      expect(await page.evaluate(() => [...document.querySelectorAll(".ant-modal-content, .ant-modal-container, .pd-lost-reason")].every((e) => e.getBoundingClientRect().right <= window.innerWidth + 0.5))).toBe(true);
      await 定.click();
      await 框.waitFor({ state: "hidden" });
      const 终止 = JSON.parse(await 窗变量(page, "__终止")) as [string, { 备注?: string }][];
      expect(终止.at(-1)?.[1].备注).toBe("丢单原因：选了别家");
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

/* T-0755：财务两步必填的提示（缺财务项时不说「齐了」、不先弹「回不了上一阶段」）；签约日期弹框点一次就推 */
describe("T-0755 财务项没齐时的提示", () => {
  const 等首款 = { 步: "首款到账", 缺: ["首款回款财务确认"], 等谁: ["测试财务甲"] };
  const 首款 = { phase: "商机", node: "首款到账", 必填: { 配了: ["金额"], 还差: [] } };
  const 尾款 = { phase: "订单", node: "尾款结算", balanceSettled: true, acceptancePassed: true, 必填: { 配了: ["金额"], 还差: [] } };
  const 完成钮 = (page: import("playwright").Page) => page.locator(".proj-stage-acts").getByRole("button", { name: "完成节点" });
  const 拦话 = "「首款到账」还差财务项：首款回款财务确认；已提醒财务名单里的测试财务甲，等财务处理，处理好再推";
  const 设 = (page: import("playwright").Page, k: string, v: unknown) => page.evaluate(([k, v]) => Reflect.set(window, k as string, v), [k, v]);

  it("首款到账 / 尾款结算缺财务项：不出「必填齐了」绿条，只留在等谁；财务处理完绿条回来", async () => {
    const { page, errors } = await open(true, 1280);
    try {
      for (const [项, 等] of [[首款, 等首款], [尾款, { 步: "交付结清", 缺: ["已开票"], 等谁: ["测试财务甲"] }]] as const) {
        await 盖(page, { ...项, 财务等待: 等 });
        await page.getByTestId("proj-finance-wait").getByText("在等财务名单里的测试财务甲").waitFor();
        expect(await page.locator(".proj-miss.is-ok").count(), 项.node).toBe(0);
        await 盖(page, { ...项, 财务等待: null });
        await page.locator(".proj-miss.is-ok").waitFor();
        expect(await page.getByTestId("proj-finance-wait").count()).toBe(0);
      }
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);

  it("进订单缺签约日期：点「完成节点」不先弹确认框，直接走改节点（签约日期框在那一步弹，T-1215 G-6）", async () => {
    const { page, errors } = await open(true, 1280);
    try {
      await 盖(page, { ...首款, 财务等待: null });
      await 设(page, "__预检回", { ok: true, 还差: [], 要签约日期: true });
      await 完成钮(page).click();
      await page.waitForFunction(() => ((window as unknown as { __改节点?: unknown[] }).__改节点?.length ?? 0) > 0);
      expect(await 窗变量(page, "__改节点")).toContain('"phase":"订单","node":"生产备货"');
      expect(await page.getByRole("dialog").count()).toBe(0);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);

  it("首款到账点「完成节点」：预检没过就说原因、不弹确认框、不调改节点；预检过了才弹", async () => {
    const { page, errors } = await open(true, 1280);
    try {
      await 盖(page, { ...首款, 财务等待: 等首款 });
      const 问 = page.getByRole("dialog").filter({ hasText: "推过去就回不了上一阶段，确定？" });
      await 设(page, "__预检回", { ok: false, error: 拦话 });
      await 完成钮(page).click();
      await page.locator(".pd-note").getByText(拦话).waitFor();
      expect(await 问.count()).toBe(0);
      expect(JSON.parse(await 窗变量(page, "__预检"))).toEqual([["p1", { phase: "订单", node: "生产备货" }, "完成节点"]]);
      // 页面是旧的、别的必填（底价）刚变缺：同样先说原因
      await 设(page, "__预检回", { ok: true, 还差: ["底价"], 话: "「首款到账」还差必填：底价；编造的找谁填；补齐再推" });
      await 完成钮(page).click();
      await page.locator(".pd-note").getByText("「首款到账」还差必填：底价；编造的找谁填；补齐再推", { exact: true }).waitFor();
      expect(await 问.count()).toBe(0);
      expect(await 窗变量(page, "__改节点")).toBe("[]");
      await 设(page, "__预检回", { ok: true, 还差: [] });
      await 完成钮(page).click();
      await 问.waitFor();
      expect(await 窗变量(page, "__改节点")).toBe("[]");
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);

  it("点「完成节点」等预检时按钮转圈、不能再点；断网：说没推成、按钮恢复，再点能弹确认框", async () => {
    const { page, errors } = await open(true, 1280);
    try {
      await 盖(page, 首款);
      await page.evaluate(() => { Reflect.set(window, "__预检回", new Promise((_, 拒) => Reflect.set(window, "__断", () => 拒(new Error("Failed to fetch"))))); });
      const 问 = page.getByRole("dialog").filter({ hasText: "推过去就回不了上一阶段，确定？" });
      await 完成钮(page).click();
      await page.locator(".proj-stage-acts .proj-done-btn.ant-btn-loading").first().waitFor();
      expect(await 完成钮(page).isDisabled()).toBe(true);
      await page.evaluate(() => (Reflect.get(window, "__断") as () => void)());
      await page.locator(".pd-note[role=alert]").waitFor();
      await expect.poll(() => 完成钮(page).isEnabled()).toBe(true);
      expect(await page.locator(".proj-done-btn.ant-btn-loading").count()).toBe(0);
      expect(await 问.count()).toBe(0);
      await 设(page, "__预检回", { ok: true, 还差: [] });
      await 完成钮(page).click();
      await 问.waitFor();
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);

  it("尾款结算交付结清：「完成节点」补填框不说齐了；点「交付」卡的结清，预检没过不弹确认框，过了才弹", async () => {
    const { page, errors } = await open(true, 1280);
    try {
      await 盖(page, { ...尾款, 财务等待: { 步: "交付结清", 缺: ["已开票"], 等谁: [] } });
      const 结清 = page.locator(".ant-card").filter({ hasText: "尾款" }).getByRole("button", { name: "交付结清", exact: true }).last();
      const 问 = page.getByRole("dialog").filter({ hasText: "改到「交付结清」？" });
      // 两个勾都齐、财务项没齐：交付卡说还差的财务项，不说「可以点」；按钮照旧能点；财务处理完那句回来
      const 卡 = page.locator(".ant-card").filter({ has: page.getByRole("checkbox", { name: "尾款结清" }) }).last();
      await 卡.getByText("点交付结清还差财务项：已开票").waitFor();
      expect(await 卡.innerText()).not.toContain("可以点交付结清");
      expect(await 结清.isEnabled()).toBe(true);
      await 盖(page, { ...尾款, 财务等待: null });
      await 卡.getByText("可以点交付结清").waitFor();
      await 盖(page, { ...尾款, 财务等待: { 步: "交付结清", 缺: ["已开票"], 等谁: [] } });
      await 设(page, "__预检回", { ok: false, error: "交付结清还差财务项：已开票" });
      await 结清.click();
      await page.locator(".pd-note").getByText("交付结清还差财务项：已开票").waitFor();
      expect(await 问.count()).toBe(0);
      await 完成钮(page).click();
      const 窗 = page.getByRole("dialog").filter({ hasText: "完成节点 · " });
      await 窗.getByText("还差财务项：已开票").waitFor();
      expect(await 窗.innerText()).not.toContain("可以推进");
      await page.keyboard.press("Escape");
      await 设(page, "__预检回", { ok: true, 还差: [] });
      await 结清.click();
      await 问.waitFor();
      expect(await 窗变量(page, "__改节点")).toBe("[]");
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);

  it("T-0770 尾款结算点「完成节点」：缺财务项时框里只说还差什么、在等谁，不给「确认推进」；打开时问一次服务端（提醒财务），财务处理完按钮回来", async () => {
    const { page, errors } = await open(true, 1280);
    try {
      await 盖(page, { ...尾款, 财务等待: { 步: "交付结清", 缺: ["已开票", "回款收齐"], 等谁: ["测试财务甲"] } });
      await 设(page, "__预检回", { ok: false, error: "交付结清还差财务项：已开票、回款收齐" });
      await 完成钮(page).click();
      const 窗 = page.getByRole("dialog").filter({ hasText: "完成节点 · " });
      await 窗.getByText("点交付结清还差财务项：已开票、回款收齐；在等财务名单里的测试财务甲").waitFor();
      expect(await 窗.getByRole("button", { name: "确认推进" }).count()).toBe(0);
      await expect.poll(async () => (JSON.parse(await 窗变量(page, "__预检")) as unknown[][]).map((x) => x[2])).toEqual(["完成节点"]);
      await 盖(page, { ...尾款, 财务等待: null });
      await 窗.getByRole("button", { name: "确认推进" }).waitFor();
      expect(await 窗变量(page, "__改节点")).toBe("[]");
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);

  it("T-0770 页面是旧的、财务其实处理完了：打开补填框时预检通过，自动刷新一次页面", async () => {
    const { page, errors } = await open(true, 1280);
    try {
      await 盖(page, { ...尾款, 财务等待: { 步: "交付结清", 缺: ["已开票"], 等谁: ["测试财务甲"] } });
      await 设(page, "__预检回", { ok: true, 还差: [] });
      await page.evaluate(() => { const w = window as unknown as Record<string, unknown>; w.__刷新数 = 0; w.__刷新 = () => { (w.__刷新数 as number)++; }; });
      await 完成钮(page).click();
      await page.getByRole("dialog").filter({ hasText: "完成节点 · " }).waitFor();
      await expect.poll(() => page.evaluate(() => (window as unknown as { __刷新数: number }).__刷新数)).toBe(1);
      expect(await 窗变量(page, "__改节点")).toBe("[]");
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);

  it("T-0770 必填和财务项都缺：黄条两样都说，不等存完才知道推不了", async () => {
    const { page, errors } = await open(true, 1280);
    try {
      await 盖(page, { ...尾款, 必填: { 配了: ["金额"], 还差: ["金额"] }, 财务等待: { 步: "交付结清", 缺: ["已开票"], 等谁: ["测试财务甲"] } });
      await 完成钮(page).click();
      const 窗 = page.getByRole("dialog").filter({ hasText: "完成节点 · " });
      await 窗.getByText("还差这些必填，补齐了才能完成这个节点；另外点交付结清还差财务项：已开票；在等财务名单里的测试财务甲", { exact: true }).waitFor();
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);

  it.each(["点今天", "点今天不等收起"])("首款到账进订单补签约日期（%s）：点一次「填好并推进」就带日期推；第二次被拒要写原因", async (填法) => {
    const { page, errors } = await open(true, 1440);
    try {
      await page.clock.setFixedTime(1_900_000_000_000); // 固定时钟：面板上的「今天」不跟真实日子走
      await 盖(page, 首款);
      await page.evaluate((缺) => Object.defineProperty(window, "__改节点回", { configurable: true, get() {
        const w = window as unknown as { __改节点: unknown[][]; __第二次?: unknown };
        return w.__改节点.at(-1)![5] ? w.__第二次 ?? { ok: true, 变了: true } : { ok: false, error: 缺 };
      } }), 进订单要签约日期话);
      const 次数 = async () => (JSON.parse(await 窗变量(page, "__改节点")) as unknown[][]).length;
      const 走 = async () => {
        await 完成钮(page).click();
        await page.getByRole("button", { name: "进订单", exact: true }).click();
        const 框 = page.locator(".ant-modal-confirm").filter({ hasText: "先填签约日期" });
        const 格 = 框.getByLabel("签约日期");
        // 确认框开场动画走完、默认按钮拿到焦点了才点日期框：动画中途点开的日期面板会被盖住或被抢焦点收掉（T-1081）
        await expect.poll(() => page.evaluate(() => !document.querySelector(".ant-modal.ant-zoom-appear, .ant-modal.ant-zoom-enter") && !!document.activeElement?.closest(".ant-modal-confirm-btns"))).toBe(true);
        await expect.poll(() => page.locator(".ant-picker-dropdown:visible").count()).toBe(0); // 上一次那块日历还在收起时，下面的 first() 会点到它，这次的日期就没填上
        await 格.click();
        const 今 = page.locator(".ant-picker-dropdown:visible .ant-picker-cell-today").first();
        // 面板展开动画走完再点「今天」：还在动的时候那一下可能落空，确认框里没日期，点推进只会提示「先选签约日期」
        await expect.poll(() => page.locator(".ant-picker-dropdown:visible:not(.ant-slide-up-appear):not(.ant-slide-up-enter)").count()).toBe(1);
        await 今.click();
        await expect.poll(() => 格.inputValue()).toMatch(/^\d{4}-\d{2}-\d{2}$/); // 日期真填上了才点推进
        if (填法 === "点今天") await expect.poll(() => page.locator(".ant-picker-dropdown:visible").count()).toBe(0);
        await 框.getByRole("button", { name: "填好并推进" }).click();
        await 框.waitFor({ state: "hidden" });
      };
      await 走();
      await expect.poll(次数).toBe(2);
      expect((JSON.parse(await 窗变量(page, "__改节点")) as unknown[][])[1][5]).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      await 设(page, "__第二次", { ok: false, error: "系统正忙，请再试一次" });
      await 走();
      await page.locator(".pd-note[role=alert]").getByText("系统正忙，请再试一次").waitFor();
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);
});

/*
  T-0467：缺项小块逐个点，每一块都要看得见反应：目标格进视口且得焦点 / 开了框 / 就地说明在视口里，三者有其一。
  漏过的是「需求描述」：嵌在客户页时空行收在「展开没填的」里（display: none），笔点了、输入框也开了，但看不见也拿不到焦点
*/
describe("缺项小块：每个键点了都有看得见的反应（1440 / 390 × 900）", () => {
  const 空格们 = {
    phase: "线索", node: "潜客培育", 客户入口: "文字", level: null, contact: null, expectedDealAt: null, amount: null,
    渠道们: [{ id: "ch1", name: "测试渠道甲", attr: "线上", platform: "测试平台", active: true }],
    成交钱: { dealDemand: null, contractAmount: null, contractCurrency: "CNY", depositAmount: null, depositCurrency: "CNY" },
    项目新字段: { painPoints: null, contractStatus: null }, 项目标签: { 值: null, 选项: ["重点"] },
    备货物流: { 备货状态: null, 物流状态: { 值: null, 选项: ["待发货", "已签收"] }, 物流单号: null },
    线索验证: { 判定: null, 待: null, 无效原因: null, 复核结果: null, 最终结果: null, 终验: null, 初判即终判: false, 叫法: null, 我能: null, 痕: [] },
  };
  const 量反应 = (page: import("playwright").Page, 叫: string) => page.evaluate((叫) => {
    const 见 = (e: Element | null) => {
      if (!e || !e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
      const b = e.getBoundingClientRect();
      return b.width > 0 && b.height > 0 && b.top >= 0 && b.bottom <= innerHeight + 1;
    };
    const a = document.activeElement;
    if (a?.closest("[data-inline-field], [data-required], .proj-side, .cd-side") && 见(a)) return "焦点";
    if ([...document.querySelectorAll(".ant-modal, .pd-fill-pop")].some((e) => e.checkVisibility())) return "框";
    if ([...document.querySelectorAll(".pd-note")].some((e) => 见(e) && e.textContent!.includes(`「${叫}」`))) return "说明";
    return "没反应";
  }, 叫);

  /** 点页面空处：独立项目页左上角是返回链接，点了会离开这页，所以沿左边找一处不是链接、按钮、就地格的 */
  const 点空处 = async (page: import("playwright").Page) => {
    const y = await page.evaluate(() => {
      window.scrollTo(0, 0);
      for (let y = 2; y < innerHeight; y += 4) {
        const e = document.elementFromPoint(2, y);
        if (e && !e.closest("a, button, input, textarea, label, [role=button], [data-inline-field]")) return y;
      }
      return -1;
    });
    expect(y).toBeGreaterThan(0);
    await page.mouse.click(2, y);
  };

  const 逐个点 = async (嵌: boolean, x: object, 键们: readonly string[], 先?: (page: import("playwright").Page) => Promise<void>, 宽 = 1440) => {
    const { page, errors } = await open(true, 宽);
    const 坏: string[] = [];
    const 果: Record<string, string> = {};
    try {
      for (const 键 of 键们) {
        await page.evaluate(([v, e]) => (window as unknown as { __缺: (x: unknown, e: unknown) => void }).__缺(v, e), [{ ...空格们, ...x, 必填: { 配了: [键], 还差: [键] } }, 嵌] as const);
        // __缺 是异步重画：等缺项条换成这一项再点「就地补齐」，不然会按上一项的展开状态判、这一项还收着
        await page.locator(".proj-miss").first().filter({ hasText: 必填叫法(键) }).waitFor();
        await 展开缺项(page);
        const 块 = page.locator(`button.proj-miss-chip[data-miss="${键}"]`);
        await 块.waitFor();
        await page.evaluate(() => window.scrollTo(0, 0));
        await 先?.(page);
        await 块.click();
        await expect.poll(async () => (果[键] = await 量反应(page, 必填叫法(键))), { timeout: 1500 }).not.toBe("没反应").catch(() => { 坏.push(键); });
      }
      expect(坏).toEqual([]);
      expect(errors).toEqual([]);
      return 果;
    } finally { await page.close(); }
  };

  it.each([["独立项目页", false, 1440], ["嵌在客户页", true, 1440], ["独立项目页", false, 390], ["嵌在客户页", true, 390]] as const)("%s（嵌 %s，%ipx）：完成节点框开不了，全部必填键逐个点", async (_, 嵌, 宽) => {
    const 果 = await 逐个点(嵌, { 能改节点: false }, 必填项名们, undefined, 宽);
    for (const 键 of ["需求描述", "痛点标注", "合同已生效", "需求", "项目来源", "项目所在地"]) expect([键, 果[键]]).toEqual([键, "焦点"]);
  }, 120_000);

  // E-1601：财务管理开着，金额格搬到单独的「项目金额总览」卡：卡收着、格子又收在「展开没填的」里，点缺项也要展开并落到那一格
  it.each([["独立项目页", false, 1440], ["嵌在客户页", true, 1440], ["独立项目页", false, 1280], ["嵌在客户页", true, 1280], ["独立项目页", false, 390], ["嵌在客户页", true, 390]] as const)("%s（嵌 %s，%ipx）：总览卡收着时点金额类缺项，展开新卡、焦点落到那一格", async (_, 嵌, 宽) => {
    const 结算 = { 订单: false, 金额: null, 币种: null, 状态: null, 确认人: null, 确认于: null, 已开票金额: null, 已开票币种: null, 可开票金额: null, 开票比: null, 底价: null, 能填: false, 能撤销: false };
    const 收 = async (page: import("playwright").Page) => {
      const 钮 = page.locator('.proj-fold-btn[aria-label="收起项目金额总览"]');
      if (await 钮.count()) await 钮.click();
      await page.locator('.proj-fold.is-closed [data-testid="proj-amount-card"]').waitFor({ state: "attached" });
    };
    const 果 = await 逐个点(嵌, { 能改节点: false, phase: "商机", node: "方案报价", 结算 }, ["金额", "定金金额", "合同金额"], 收, 宽);
    expect(果).toEqual({ 金额: "焦点", 定金金额: "焦点", 合同金额: "焦点" });
  }, 120_000);

  it.each([["独立项目页", false, 1440], ["嵌在客户页", true, 1440], ["独立项目页", false, 390], ["嵌在客户页", true, 390]] as const)("%s（嵌 %s，%ipx）：项目来源、项目所在地点开后焦点在格里，点别处就收起（失焦即存）", async (_, 嵌, 宽) => {
    const { page, errors } = await open(true, 宽);
    try {
      for (const [键, 名] of [["项目来源", "项目来源"], ["项目所在地", "区域"]] as const) {
        await page.evaluate(([v, e]) => (window as unknown as { __缺: (x: unknown, e: unknown) => void }).__缺(v, e), [{ ...空格们, 能改节点: false, 必填: { 配了: [键], 还差: [键] } }, 嵌] as const);
        await page.locator(".proj-miss").first().filter({ hasText: 必填叫法(键) }).waitFor();
        await 展开缺项(page);
        await page.locator(`button.proj-miss-chip[data-miss="${键}"]`).click();
        const 格 = page.locator(`.proj-inline-edit[data-inline-field="${名}"]`);
        await 格.waitFor();
        await expect.poll(() => 格.evaluate((e) => e.contains(document.activeElement)), { timeout: 1500 }).toBe(true);
        await 点空处(page); // 焦点离开这一格
        await 格.waitFor({ state: "detached" });
      }
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);

  it.each([["独立项目页", false], ["嵌在客户页", true]] as const)("%s：一个启用的渠道都没有，项目来源看得到提示、焦点在格上，点别处和 Esc 都能收", async (_, 嵌) => {
    const { page, errors } = await open(true, 1440);
    try {
      const 停用 = [{ id: "ch0", name: "停用渠道", attr: "线上", platform: "测试平台", active: false }];
      await page.evaluate(([v, e]) => (window as unknown as { __缺: (x: unknown, e: unknown) => void }).__缺(v, e), [{ ...空格们, 渠道们: 停用, 能改节点: false, 必填: { 配了: ["项目来源"], 还差: ["项目来源"] } }, 嵌] as const);
      const 格 = page.locator('.proj-inline-edit[data-inline-field="项目来源"]');
      for (const 收 of [() => 点空处(page), () => page.keyboard.press("Escape")]) {
        await 展开缺项(page);
        await page.locator('button.proj-miss-chip[data-miss="项目来源"]').click();
        await 格.getByText("请系统管理员先添加渠道").waitFor();
        await expect.poll(() => 格.evaluate((e) => e.contains(document.activeElement)), { timeout: 1500 }).toBe(true);
        await 收();
        await 格.waitFor({ state: "detached" });
      }
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 30_000);

  /* T-1004：不经缺项小块、直接点笔。选渠道、填地址、选承接联系人的编辑器自己不抢焦点，原来点开后焦点还在页面上：打不了字、点空处和 Esc 都收不起 */
  const 直接点笔 = async (page: import("playwright").Page, 名: string) => {
    await page.locator(`[data-inline-field="${名}"] .proj-inline-pen`).click();
    const 格 = page.locator(`.proj-inline-edit[data-inline-field="${名}"]`);
    await 格.waitFor();
    return 格;
  };
  const 焦点在 = (格: import("playwright").Locator) => expect.poll(() => 格.evaluate((e) => e.contains(document.activeElement)), { timeout: 1500 }).toBe(true);
  const 交了 = (page: import("playwright").Page) => page.evaluate(() => (window as unknown as { __编辑?: [string, object][] }).__编辑 ?? []);
  const 摆空格 = (page: import("playwright").Page, 嵌: boolean, x: object = {}) =>
    page.evaluate(([v, e]) => (window as unknown as { __缺: (x: unknown, e: unknown) => void }).__缺(v, e), [{ ...空格们, 能改节点: false, 必填: { 配了: [], 还差: [] }, ...x }, 嵌] as const);
  const 费用联系人 = { phase: "订单", 成交钱: { dealDemand: null, contractAmount: 1000, contractCurrency: "CNY", depositAmount: null, depositCurrency: null, brokerFee: null, otherFee: null }, 结算: { 订单: true, 金额: null, 币种: "CNY", 状态: "待确认", 确认人: null, 确认于: null, 已开票金额: null, 已开票币种: "CNY", 可开票金额: 1000, 开票比: null, 底价: null, 能填: false, 能撤销: false, 费用卡: { 字段们: [], 算式: "", 币种不同: 0, 承接联系人: { 显示: true, 当前: null, 当前有: false, 候选: [{ id: "c1", name: "联系人甲" }], 能填: true } } } };

  it.each([
    ["项目来源", false, 1440], ["项目来源", true, 1440], ["项目来源", false, 390], ["区域", false, 1440], ["区域", true, 1440], ["区域", false, 390], ["居间费承接联系人", false, 1440],
  ] as const)("直接点笔「%s」（嵌 %s，%ipx）：焦点进格、没有蓝框，没改时点空处和 Esc 都收、不写库", async (名, 嵌, 宽) => {
    const { page, errors } = await open(true, 宽);
    try {
      await 摆空格(page, 嵌, 名 === "居间费承接联系人" ? 费用联系人 : {});
      if (名 === "居间费承接联系人") await page.getByTestId("proj-amount-more").click(); // 没填的行收在金额总览卡「展开没填的」里
      for (const 收 of [() => 点空处(page), () => page.keyboard.press("Escape")]) {
        const 格 = await 直接点笔(page, 名);
        await 焦点在(格);
        expect(await 格.evaluate((e) => [getComputedStyle(e).outlineStyle, getComputedStyle(document.activeElement!).outlineStyle])).toEqual(["none", "none"]);
        await 收();
        await 格.waitFor({ state: "detached" });
      }
      expect(await 交了(page)).toEqual([]);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);

  it("直接点笔「项目来源」：打字就能搜、方向键能选，选中就存", async () => {
    const { page, errors } = await open(true, 1440);
    try {
      await 摆空格(page, false);
      const 格 = await 直接点笔(page, "项目来源");
      // 框是用到才取的：来了光标要自己进搜索框（不用再点一下）
      await expect.poll(() => 格.evaluate((e) => { const a = document.activeElement; return e.contains(a) && a?.tagName === "INPUT" && !(a as HTMLInputElement).disabled; }), { timeout: 5000 }).toBe(true);
      await page.keyboard.type("测试");
      const 项 = page.locator(".chan-picker-pop .ant-cascader-menu-item");
      await 项.first().waitFor();
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("Enter");
      await 格.waitFor({ state: "detached" });
      expect(await 交了(page)).toEqual([["p1", { channelId: "ch1" }]]);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 30_000);

  it("直接点笔「区域」：打字进第一格、点下拉选项不收，改了点空处存一次", async () => {
    const { page, errors } = await open(true, 1440);
    try {
      await 摆空格(page, false, { 所在地: { addrCountry: null, addrProvince: null, addrCity: null, addrDistrict: null, location: null } });
      const 格 = await 直接点笔(page, "区域");
      await 焦点在(格);
      await page.keyboard.type("美国");
      await page.locator(".ant-select-dropdown .ant-select-item-option").first().click();
      await 格.getByLabel("市", { exact: true }).fill("测试市");
      expect(await 交了(page)).toEqual([]);
      await 点空处(page);
      await 格.waitFor({ state: "detached" });
      const 交 = await 交了(page);
      expect(交).toHaveLength(1);
      expect(交[0][1]).toMatchObject({ addrCountry: "美国", addrCity: "测试市" });
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 30_000);

  it.each(["项目来源", "区域"])("触屏直接点笔「%s」：焦点放在格上，不进输入框（不弹键盘），点空处收", async (名) => {
    const { page, errors } = await open(true, 390);
    try {
      const cdp = await page.context().newCDPSession(page);
      await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
      expect(await page.evaluate(() => matchMedia("(pointer: coarse)").matches)).toBe(true);
      await 摆空格(page, false);
      const 格 = await 直接点笔(page, 名);
      await expect.poll(() => 格.evaluate((e) => e === document.activeElement), { timeout: 1500 }).toBe(true);
      expect(await 格.evaluate((e) => [getComputedStyle(e).outlineStyle, getComputedStyle(e).boxShadow])).toEqual(["none", "none"]);
      await 点空处(page);
      await 格.waitFor({ state: "detached" });
      expect(await 交了(page)).toEqual([]);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 30_000);

  it.each([["独立项目页", false], ["嵌在客户页", true]] as const)("%s：「项目资料」卡收着，点了先展开再进那一格", async (_, 嵌) => {
    const 果 = await 逐个点(嵌, { 能改节点: false }, ["需求描述", "项目级别"], async (page) => {
      await page.getByRole("button", { name: 嵌 ? "收起项目资料" : "收起项目", exact: true }).click();
    });
    expect(果).toEqual({ 需求描述: "焦点", 项目级别: "焦点" });
  }, 60_000);

  it.each([["独立项目页", false], ["嵌在客户页", true]] as const)("%s：字段权限不能改的，就地写明没权限", async (_, 嵌) => {
    const { page, errors } = await open(true, 1440);
    try {
      await page.evaluate(([v, e]) => (window as unknown as { __缺: (x: unknown, e: unknown) => void }).__缺(v, e), [{ ...空格们, 能改节点: false, 只能看字段: ["商机金额"], 必填: { 配了: ["需求描述"], 还差: ["需求描述"] } }, 嵌] as const);
      await 展开缺项(page);
      await page.locator('button.proj-miss-chip[data-miss="需求描述"]').click();
      await expect.poll(() => 量反应(page, 必填叫法("需求描述"))).toBe("说明");
      expect(await page.locator(".pd-note").innerText()).toContain("你的字段权限不能改这一项，请找管理员");
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 30_000);
});

it("「N 份合同」只数生效的，和合同区标题对得上；作废的照旧看得到（T-1076）", async () => {
  const { page, errors } = await open(true, 390);
  try {
    const 条 = (id: string, status: string) => ({ id, contractNo: id, kind: "主合同", amount: 1000, currency: "CNY", status, createdAt: "" });
    await 盖(page, { 成交钱: { contractAmount: 2000, contractCurrency: "CNY", depositAmount: null, depositCurrency: null, dealDemand: null }, 合同卡: { projectId: "p1", 合同们: [条("a", "生效"), 条("b", "生效"), 条("c", "作废")], 合计: [{ 币种: "CNY", 数: 2000 }], 能写: false, 结算已确认: false, 项目格: { 数: 2000, 币: "CNY" } } });
    const 展开 = page.getByRole("button", { name: /展开/ });
    if (!(await page.getByTestId("contract-cell-jump").count()) && (await 展开.count())) await 展开.first().click();
    expect(await page.getByTestId("contract-cell-jump").first().innerText()).toBe("2 份合同");
    expect(await page.getByTestId("project-contracts-card").innerText()).toContain("（2）");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("合同全作废：金额卡和编辑框写法一致（T-1113）", async () => {
  const { page, errors } = await open(true, 390);
  try {
    const 条 = { id: "a", contractNo: "a", kind: "主合同", amount: 1000, currency: "CNY", status: "作废", createdAt: "" };
    await 盖(page, { 成交钱: { contractAmount: 0, contractCurrency: "CNY", depositAmount: null, depositCurrency: null, dealDemand: null }, 合同卡: { projectId: "p1", 合同们: [条], 合计: [], 能写: false, 结算已确认: false, 项目格: { 数: 0, 币: "CNY" } } });
    const 展开 = page.getByRole("button", { name: /展开/ });
    if (!(await page.getByTestId("contract-cell-jump").count()) && (await 展开.count())) await 展开.first().click();
    expect(await page.getByTestId("contract-cell-jump").first().innerText()).toBe("这个项目的合同都作废了");
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("登录失效时弹窗提交：丢单框写明先复制写好的字、给复制钮，字还在（T-1076）", async () => {
  const { page, errors } = await open(true, 390);
  try {
    await page.route("**/api/page-version**", (r) => r.fulfill({ status: 401, contentType: "application/json", body: "{}" }));
    await 盖(page, { phase: "商机", node: "方案敲定", 原因选项: { 回收: [], 无效: [], 丢单: [] } });
    await page.waitForFunction(() => document.querySelector(".proj-stage-tab.is-on")?.textContent?.startsWith("商机"));
    await page.getByRole("button", { name: "更多进程操作" }).click();
    await page.getByRole("menuitem", { name: /终止进程/ }).click();
    await page.getByRole("dialog").filter({ hasText: "终止进程？" }).getByRole("button", { name: /^继\s*续$/ }).click();
    const 框 = page.getByRole("dialog").filter({ hasText: /终止进程：/ });
    await 框.getByRole("textbox").fill("客户预算砍了");
    await page.evaluate(() => { const p = Promise.reject(new Error("unexpected response")); p.catch(() => {}); Reflect.set(window, "__终止回", p); Reflect.set(window, "__改节点回", p); });
    await 框.getByRole("button", { name: /^确\s*定$/ }).click();
    await expect.poll(() => 框.getByRole("alert").innerText()).toContain("登录已失效，先复制写好的字，再重新登录");
    expect(await 框.getByTestId("login-expired-copy").count()).toBe(1);
    expect(await 框.getByRole("textbox").inputValue()).toBe("客户预算砍了");
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

describe("T-1086 手写原因：项目详情三处", () => {
  const 句 = "对方今年没有预算了，明年再说"; // 编造
  const 手写开 = (page: import("playwright").Page, 开: boolean) => page.evaluate((v) => { (window as unknown as { __手写: unknown }).__手写 = v ? { 字: 10, 词: 5 } : null; }, 开);
  const 终止 = async (page: import("playwright").Page) => {
    await page.getByRole("button", { name: "更多进程操作" }).click();
    await page.getByRole("menuitem", { name: /终止进程/ }).click();
  };

  it.each([[true, 1280], [true, 390], [false, 1280]])("终止判无效：开关 %s（%i 宽）", async (开, 宽) => {
    const { page, errors } = await open(true, 宽);
    try {
      await 手写开(page, 开);
      await 盖(page, { phase: "线索", node: "潜客培育", 原因选项: { 回收: [], 无效: ["需求不存在"] } });
      await page.waitForFunction(() => document.querySelector(".proj-stage-tab.is-on")?.textContent?.startsWith("线索"));
      await 终止(page);
      const 框 = page.getByRole("dialog").filter({ hasText: /判「.*」无效/ });
      await 框.waitFor();
      if (!开) {
        expect(await 框.getByRole("textbox").count()).toBe(0);
        expect(await 框.getByRole("radio", { name: "需求不存在" }).count()).toBe(1);
      } else {
        expect(await 框.getByRole("radio").count()).toBe(0);
        const 键 = 框.getByRole("button", { name: /^判无效$/ });
        await 框.getByRole("textbox", { name: "无效原因" }).fill("没有预算");
        expect(await 键.isDisabled()).toBe(true);
        expect(await 框.innerText()).toContain("还差 6 个字");
        await 框.getByRole("textbox", { name: "无效原因" }).fill(句);
        await 键.click();
        await expect.poll(() => 窗变量(page, "__终止")).toContain(句);
      }
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });

  it.each([true, false])("丢单：开关 %s", async (开) => {
    const { page, errors } = await open(true, 1280);
    try {
      await 手写开(page, 开);
      await 盖(page, { phase: "商机", node: "痛点挖掘", 原因选项: { 回收: [], 无效: [], 丢单: ["价格"] } });
      await 终止(page);
      await page.getByRole("dialog").filter({ hasText: "终止进程？" }).getByRole("button", { name: /继\s*续/ }).click();
      const 框 = page.getByRole("dialog").filter({ hasText: "写一句为什么没成" });
      await 框.waitFor();
      if (!开) {
        expect(await 框.getByRole("combobox", { name: "丢单原因" }).count()).toBe(1);
        expect(await 框.getByRole("textbox", { name: "原因" }).getAttribute("placeholder")).toBe("补充说明");
      } else {
        expect(await 框.getByRole("combobox").count()).toBe(0);
        const 键 = 框.getByRole("button", { name: /确\s*定/ });
        const 格 = 框.getByRole("textbox", { name: "丢单原因" });
        expect(await 格.getAttribute("placeholder")).toContain("输在哪");
        expect(await 键.isDisabled()).toBe(true);
        await 格.fill(句);
        await 键.click();
        await expect.poll(() => 窗变量(page, "__终止")).toContain(JSON.stringify({ 备注: 句 }));
      }
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });

  it.each([true, false])("项目退回公海：开关 %s，开着必写", async (开) => {
    const { page, errors } = await open(true, 1280);
    try {
      await 手写开(page, 开);
      await 盖(page, { phase: "商机", node: "痛点挖掘", 能放公海: true, 原因选项: { 回收: ["跟不动"], 无效: [] } });
      await page.locator(".page-head-a").getByRole("button", { name: "项目退回公海" }).click();
      const 框 = page.getByRole("dialog").filter({ hasText: "把项目退回公海？" });
      await 框.waitFor();
      const 键 = 框.getByRole("button", { name: "项目退回公海" });
      if (!开) {
        expect(await 框.getByRole("combobox", { name: "回收原因" }).count()).toBe(1);
        expect(await 框.getByRole("textbox").count()).toBe(0);
        expect(await 键.isDisabled()).toBe(false);
      } else {
        const 格 = 框.getByRole("textbox", { name: "退回原因" });
        expect(await 格.getAttribute("aria-required")).toBe("true");
        expect(await 键.isDisabled()).toBe(true);
        await 格.fill(句);
        await 键.click();
        await expect.poll(() => 窗变量(page, "__放回")).toContain(句);
      }
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
});

it.each([false, true])("T-1116 补填小框第一格是渠道下拉：框载入后焦点落在它上（中途点到别处 = %s，就不抢）", async (点走) => {
  const { page, errors } = await open(true); // 框里按必填目录排：另一项要排在项目来源后面，渠道格才是第一格
  try {
    await page.evaluate(() => {
      Object.assign(window, { __级联慢: true });
      (window as unknown as { __over: (x: unknown) => void }).__over({ phase: "线索", node: "潜客培育", 项目来源: null, channelId: null, 渠道们: [{ id: "ch1", name: "渠道一", attr: null, platform: null, active: true }], 必填: { 配了: ["项目来源", "合同金额"], 还差: ["项目来源", "合同金额"] } });
    });
    await page.waitForFunction(() => document.querySelector(".proj-stage-tab.is-on")?.textContent?.startsWith("线索"));
    await page.locator(".proj-stage-acts").getByRole("button", { name: "完成节点" }).click();
    expect(await page.locator(".pd-fill-pop [data-required]").first().getAttribute("data-required")).toBe("项目来源");
    await page.waitForFunction(() => document.activeElement?.getAttribute("data-required") === "项目来源");
    const 别格 = page.locator('.pd-fill-pop [data-required="合同金额"] input').first();
    if (点走) await 别格.focus();
    await page.evaluate(() => (window as unknown as { __放级联: () => void }).__放级联());
    const 渠道框 = page.locator('.pd-fill-pop [data-required="项目来源"] input[role="combobox"]');
    await 渠道框.waitFor();
    await expect.poll(() => (点走 ? 别格 : 渠道框).evaluate((e) => e === document.activeElement)).toBe(true);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("项目资料字段不截断：长值整段换行摆出，不打省略号、不横出卡（1024 / 390）", async () => {
  for (const w of [1024, 390]) {
    const { page, errors } = await open(true, w);
    try {
      const 截 = await page.locator(".proj-info .proj-info-row .proj-one, .proj-info .proj-info-row .proj-inline-val").evaluateAll((els: HTMLElement[]) =>
        els.filter(e => e.offsetParent && (e.scrollWidth > e.clientWidth + 1 || getComputedStyle(e).textOverflow === "ellipsis")).map(e => e.innerText.slice(0, 30)));
      expect(截, `${w}`).toEqual([]);
      expect(await page.locator(".proj-info").first().evaluate(e => e.scrollWidth <= e.clientWidth + 1), `${w}`).toBe(true);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

it("日期、号码、金额在 1024 / 390 不从中间折行", async () => {
  for (const w of [1024, 390]) {
    const { page, errors } = await open(true, w);
    try {
      await page.evaluate(() => (window as unknown as { __over: (x: unknown) => void }).__over({ amount: 46000000 }));
      await page.locator('.proj-info [data-amt] .proj-money').first().waitFor();
      const 行 = await page.locator('.proj-info [data-amt] .proj-money, .proj-info [data-testid="project-created-row"] .proj-one').evaluateAll((els: HTMLElement[]) =>
        els.filter(e => e.offsetParent).map(e => { const r = document.createRange(); r.selectNodeContents(e); return { 字: e.innerText, 行数: new Set([...r.getClientRects()].filter(x => x.width > 0).map(x => Math.round((x.top + x.bottom) / 16))).size }; }));
      expect(行.length, `${w}`).toBeGreaterThan(0);
      expect(行.filter(x => x.行数 > 1), `${w}`).toEqual([]);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

it("详情页各列：白模块左右露出的底一样宽、列缝 10；出条时条不裁、离模块和白壳边各 ≥4", async () => {
  const 原 = browser; browser = await chromium.launch({ ignoreDefaultArgs: ["--hide-scrollbars"] });
  try {
    for (const w of [1440, 1280, 900]) for (const h of [560, 2400]) {
      const { page } = await open(true, w, undefined, true);
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(400);
      const r = await 量列(page, [".proj-main", ".proj-side"]);
      if (process.env.SCROLL_DUMP) { (await import("node:fs")).appendFileSync(`${process.env.SCROLL_DUMP}/col.txt`, `proj ${w}x${h} ${JSON.stringify(r)}\n`); await page.screenshot({ path: `${process.env.SCROLL_DUMP}/proj-${w}-${h}.png` }); }
      
      const [首, 末] = [r.列[0]!, r.列.filter(Boolean).at(-1)!];
      expect([r.横滚 <= 0, Math.round(首.左 - 末.右)], `${w}x${h}`).toEqual([true, 0]);
      expect(r.条.length, `${w}x${h}`).toBeGreaterThan(0);
      // 槽 14、条 6 居中：离左边模块 4；离正文白壳右沿 = 槽右离壳 + 4
      for (const s of r.条) expect([s.裁掉, s.槽, s.槽左 >= 末.x + 末.宽, s.槽右离壳 + 4 >= 4], `${w}x${h} ${s.框}`).toEqual([0, 14, true, true]);
      await page.close();
    }
  } finally { await browser.close(); browser = 原; }
}, 120_000);

for (const 清 of [true, false]) {
  it(`取消过的单结清确认框：${清 ? "服务端说会清掉取消金额就写一条" : "没说就不提金额"}（T-1215）`, async () => {
    const { page, errors } = await open(true, 390);
    try {
      await page.evaluate((清) => {
        const w = window as unknown as { __over: (x: object) => void; __预检回: object };
        w.__预检回 = { ok: true, 还差: [], 提醒: "可以点交付结清，财务还差：回款收齐", ...(清 ? { 清取消金额: true } : {}) };
        w.__over({ phase: "订单", node: "尾款结算", balanceSettled: true, acceptancePassed: true, 交付只在尾款: true });
      }, 清);
      await page.getByRole("button", { name: "交付结清" }).click();
      const 框 = page.getByRole("dialog").filter({ hasText: "改到「" });
      await 框.waitFor();
      const 字 = await 框.innerText();
      expect(字).toContain("财务还差：回款收齐");
      expect(字.includes("取消时约定的金额会清掉，清了找不回")).toBe(清);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);
}

for (const 清 of [true, false]) {
  it(`取消过的单改回进行中：${清 ? "有约定金额先说会清掉、点确定才改" : "没有就不弹框、直接改"}（T-1215）`, async () => {
    const { page, errors } = await open(true, 390);
    try {
      await page.evaluate((v) => Reflect.set(window, "__预检回", v), { ok: true, 还差: [], ...(清 ? { 清取消金额: true } : {}) });
      await 盖(page, { phase: "订单", node: "生产备货", result: "异常状态", exceptionReason: "编造原因" });
      await page.getByRole("button", { name: "改回进程" }).click();
      await page.locator(".proj-modal-menu").getByRole("menuitem").filter({ hasText: "生产备货" }).first().click();
      if (清) {
        const 框 = page.getByRole("dialog").filter({ hasText: "取消时约定的金额会清掉，清了找不回" });
        await 框.waitFor();
        expect(await page.evaluate(() => (window as unknown as { __改节点?: unknown[] }).__改节点?.length ?? 0)).toBe(0);
        await 框.getByRole("button", { name: /^确\s*定$/ }).click();
      }
      await page.waitForFunction(() => ((window as unknown as { __改节点?: unknown[] }).__改节点?.length ?? 0) === 1);
      if (!清) expect(await page.getByText("清了找不回").count()).toBe(0);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);
}

it("改回进程框：还没回话时关不掉，被拒的原因留在框里（T-1512）", async () => {
  const { page } = await open(true);
  try {
    await page.evaluate(() => (window as unknown as { __over: (x: object) => void }).__over({ node: "生产备货", result: "异常状态" }));
    await page.getByRole("button", { name: "改回进程" }).click();
    const 框 = page.getByRole("dialog").filter({ hasText: "改到别的进程或结局" });
    await page.evaluate(() => { const w = window as unknown as { __改节点回: unknown; __放: () => void }; w.__改节点回 = new Promise((r) => { w.__放 = () => r({ ok: false, error: "服务端说不行" }); }); });
    await 框.getByRole("menuitem").first().click();
    await page.waitForFunction(() => ((window as unknown as { __改节点?: unknown[] }).__改节点?.length ?? 0) === 1);
    await 框.locator(".ant-modal-close").click();
    await page.evaluate(() => (window as unknown as { __放: () => void }).__放());
    await 框.getByText("服务端说不行").waitFor();
    // 回了话就能关
    await 框.locator(".ant-modal-close").click();
    await 框.waitFor({ state: "hidden" });
  } finally { await page.close(); }
}, 60_000);

for (const 成 of [true, false]) {
  it(`改回进程框里选丢单、写原因：${成 ? "成了两个框都收" : "被拒两个框都留"}（T-1512）`, async () => {
    const { page } = await open(true);
    try {
      await page.evaluate((ok) => {
        const w = window as unknown as { __over: (x: object) => void; __改节点回?: unknown };
        w.__over({ phase: "商机", node: "方案报价", result: "异常状态" });
        if (!ok) w.__改节点回 = Promise.resolve({ ok: false, error: "服务端说不行" });
      }, 成);
      await page.getByRole("button", { name: "改回进程" }).click();
      const 框 = page.getByRole("dialog").filter({ hasText: "改到别的进程或结局" });
      await 框.getByRole("menuitem").filter({ hasText: "丢单" }).first().click();
      const 新 = page.getByRole("dialog").filter({ hasText: "定结果" });
      await 新.locator("textarea").first().fill("编造原因写得够长一些");
      await 新.locator(".ant-btn-primary").last().click();
      if (成) { await 新.waitFor({ state: "hidden" }); await 框.waitFor({ state: "hidden" }); }
      else { await 新.getByText("服务端说不行").waitFor(); expect(await 框.count()).toBe(1); }
    } finally { await page.close(); }
  }, 60_000);
}

const 补联系人场面 = (page: Page, 嵌: boolean, 位: string, 展开?: boolean) => page.evaluate(({ 嵌, 位, 展开 }) => {
  const w = window as unknown as { __缺: (x: unknown, e: unknown) => void; __跳: string[] };
  w.__跳 = [];
  const 行 = (id: string, 名: string) => `<div data-contact="${id}"><button class="rec-contact-edit" data-who="${id}" aria-label="编辑联系人 ${名}">改</button></div>`;
  document.body.insertAdjacentHTML("beforeend", 行("k0", "联系人戊") + 行("k9", "甲联系人") + (展开 === undefined ? 行("k1", "联系人戊") : `<div id="rest"></div><button class="rec-contact-rest-btn" data-who="其余" aria-expanded="false">展开其余 1 位</button>`));
  const 其余 = document.querySelector<HTMLElement>(".rec-contact-rest-btn");
  其余?.addEventListener("click", () => { 其余.setAttribute("aria-expanded", "true"); if (展开) document.getElementById("rest")!.innerHTML = 行("k1", "联系人戊"); });
  w.__缺({
    phase: "线索", node: "潜客培育", customer: { id: "c1", name: "编造客户", school: null }, 客户入口: "详情", contact: { id: 位, name: "联系人戊", position: null },
    必填: { 配了: ["主联系人"], 还差: ["主联系人"], 缺联系方式: { id: 位, name: "联系人戊" } },
  }, 嵌);
}, { 嵌, 位, 展开 });
const 点去补 = async (page: Page) => {
  await page.locator(".proj-stage-acts").getByRole("button", { name: "完成节点" }).click();
  const 窗 = page.getByRole("dialog").filter({ hasText: "完成节点 · " });
  await 窗.locator("a[data-contact-fix]").click();
  return 窗;
};
const 跳过 = (page: Page) => page.evaluate(() => (window as unknown as { __跳: string[] }).__跳);
const 焦点在 = (page: Page) => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.who);

it.each([
  [1440, "同名的按编号认", undefined, "k1"], [390, "同名的按编号认", undefined, "k1"],
  [1440, "收着的先展开", true, "k1"], [1440, "展开了也没有：停在展开钮，不落到别人", false, "其余"],
] as const)("嵌在客户页（%ipx）：点「去客户页补联系方式」收框、不跳页、焦点到那一位（%s，T-1635）", async (宽, _话, 展开, 落) => {
  const { page, errors } = await open(true, 宽);
  try {
    await 补联系人场面(page, true, "k1", 展开);
    const 窗 = await 点去补(page);
    await 窗.waitFor({ state: "hidden" });
    await expect.poll(() => 焦点在(page)).toBe(落);
    expect(await 跳过(page)).toEqual([]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("单独的项目页：点「去客户页补联系方式」照旧跳到客户页（T-1635）", async () => {
  const { page } = await open(true, 1440);
  try {
    await 补联系人场面(page, false, "k1");
    await 点去补(page);
    await expect.poll(() => 跳过(page)).toEqual(["/customers/c1"]);
  } finally { await page.close(); }
}, 60_000);

/* T-1757：办完自己看不到这个项目了，跳走时记号在（404 页据此只说「正在返回」，不闪「没有找到」） */
type 走窗 = { __push?: string; __走时记号?: boolean; __在离开: (p: string) => boolean; __编辑回?: unknown; __转: () => void };
const 走了没 = (page: import("playwright").Page) => page.evaluate(() => { const w = window as unknown as 走窗; return { 去: w.__push ?? null, 记号: w.__走时记号 ?? null }; });
async function 办转让(page: import("playwright").Page) {
  await page.evaluate(() => (window as unknown as 走窗).__转());
  await page.locator(".page-head-a").getByRole("button", { name: "项目转让" }).click();
  const 窗 = page.getByRole("dialog").filter({ hasText: "项目转让" });
  await 窗.getByRole("combobox", { name: "转给谁" }).click();
  const 下拉 = page.locator(".ant-select-dropdown:visible .ant-select-item-option");
  await expect.poll(() => 下拉.allInnerTexts()).toEqual(["接手乙"]);
  await 下拉.first().click();
  await 窗.getByRole("button", { name: /确认转让/ }).click();
}

it("T-1757 项目转让后自己看不到：回项目列表，记号在", async () => {
  const { page, errors } = await open(true, 1280);
  try {
    await 办转让(page);
    await expect.poll(() => 走了没(page)).toEqual({ 去: "/projects", 记号: true });
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("T-1757 项目转让没成：留在详情，记号撤掉", async () => {
  const { page, errors } = await open(true, 1280);
  try {
    await page.evaluate(() => { (window as unknown as 走窗).__编辑回 = { ok: false, error: "测试：没转成" }; });
    await 办转让(page);
    await expect.poll(() => page.locator("body").innerText()).toContain("测试：没转成");
    expect(await 走了没(page)).toEqual({ 去: null, 记号: null });
    expect(await page.evaluate(() => (window as unknown as 走窗).__在离开(location.pathname))).toBe(false);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("T-1757 项目退回公海：回项目列表，记号在", async () => {
  const { page, errors } = await 覆盖(1280, { 能放公海: true });
  try {
    await page.locator(".page-head-a").getByRole("button", { name: "项目退回公海" }).click();
    await page.getByRole("dialog").filter({ hasText: "把项目退回公海？" }).getByRole("button", { name: "项目退回公海" }).click();
    await expect.poll(() => 走了没(page)).toEqual({ 去: "/projects", 记号: true });
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("T-1757 删除项目：回项目列表，记号在", async () => {
  const { page, errors } = await 覆盖(1280, { 企业版: false, 能删: true });
  try {
    await page.getByRole("button", { name: /更多/ }).first().click();
    await page.getByRole("menuitem", { name: "删除项目" }).click();
    await page.getByRole("dialog").getByRole("button", { name: /删\s*除/ }).click();
    await expect.poll(() => 走了没(page)).toEqual({ 去: "/projects", 记号: true });
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

/* T-1758：判定弹窗里点缺项，弹窗关完才去填；这一次不把焦点还给「打开线索验证」，平常关掉照旧还 */
describe("判定弹窗里点缺项去填（T-1758）", () => {
  const 四项 = ["需求描述（成交需求）", "需求（需求状态）", "项目级别", "项目标签"];
  const 场 = { phase: "线索", node: "线索验证", level: null, 必填: null, 有效沟通差: 四项,
    成交钱: { dealDemand: null, contractAmount: null, contractCurrency: "CNY", depositAmount: null, depositCurrency: "CNY" },
    项目新字段: { painPoints: null, contractStatus: null }, 项目标签: { 值: null, 选项: ["重点"] },
    线索验证: { 判定: "暂未判定", 待: null, 无效原因: null, 复核结果: null, 最终结果: null, 终验: null, 初判即终判: true, 叫法: "暂未验证", 我能: "初判", 痕: [] } };
  const 开场 = async (width: number, 少动 = false) => {
    const { page, errors } = await open(true, width);
    if (少动) await page.emulateMedia({ reducedMotion: "reduce" });
    await page.evaluate((v) => (window as unknown as { __缺: (x: unknown, e: boolean) => void }).__缺(v, false), 场);
    return { page, errors };
  };
  const 开钮 = (page: Page) => page.getByRole("button", { name: "打开线索验证" });
  const 弹窗 = (page: Page) => page.locator(".ant-modal").filter({ has: page.getByTestId("lead-verify") });
  const 打开 = async (page: Page) => { await 开钮(page).click(); await 弹窗(page).getByTestId("lead-verify-miss").waitFor(); };
  /** 焦点在一个能填的控件里，回它所在那一格的名字；否则回焦点元素的字 */
  const 焦点格 = (page: Page) => page.evaluate(() => {
    const a = document.activeElement as HTMLElement | null;
    const 格 = a?.matches("input, textarea") ? a.closest("[data-inline-field], [data-required]") : null;
    return 格?.getAttribute("data-inline-field") ?? 格?.getAttribute("data-required") ?? `没在编辑：${a?.tagName} ${a?.textContent?.slice(0, 20)}`;
  });
  const 去填一项 = async (page: Page, 叫: string) => {
    await 打开(page);
    await 弹窗(page).getByRole("button", { name: 叫, exact: true }).click();
    await 弹窗(page).waitFor({ state: "hidden" });
    await expect.poll(() => 焦点格(page), { timeout: 3000 }).not.toContain("没在编辑");
    const 格 = await 焦点格(page);
    await page.waitForTimeout(1000);
    expect(await 焦点格(page)).toBe(格);
    return 格;
  };
  const 回到钮 = async (page: Page) => {
    await 弹窗(page).waitFor({ state: "hidden" });
    await expect.poll(() => page.evaluate(() => document.activeElement?.textContent?.replace(/\s/g, "")), { timeout: 3000 }).toBe("打开线索验证");
  };

  it.each([
    [1280, false, 四项[0]], [1280, false, 四项[1]], [1280, false, 四项[2]], [1280, false, 四项[3]],
    [390, false, 四项[0]], [1280, true, 四项[0]], [1280, true, 四项[2]],
  ] as const)("%ipx 减弱动态=%s 点「%s」：弹窗关掉，那一格停在编辑，1 秒后还在", async (w, 少动, 叫) => {
    const { page, errors } = await 开场(w, 少动);
    try {
      await 去填一项(page, 叫);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });

  it("点右上角关、按 Esc 焦点回到「打开线索验证」；去填之后再打开又关掉照旧", async () => {
    const { page, errors } = await 开场(1280);
    try {
      await 打开(page);
      await 弹窗(page).locator(".ant-modal-close").click();
      await 回到钮(page);
      await 打开(page);
      await page.keyboard.press("Escape");
      await 回到钮(page);
      await 去填一项(page, 四项[2]);
      await page.keyboard.press("Escape");
      await 打开(page);
      await page.keyboard.press("Escape");
      await 回到钮(page);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
});
