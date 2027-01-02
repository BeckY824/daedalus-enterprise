/* 项目详情界面用例第 1 份（共 4 份）；桩、打包、打开页面见 helpers/project-detail-page.ts */
import { 选到 } from "./helpers/pick-option";
import { 展开缺项 } from "./helpers/miss-open";
import { 读全局样式 } from "./css-read";
import { expect, it } from "vitest";
import { type Page } from "playwright";
import { 北京日期 } from "./helpers/beijing-date";
import path from "node:path";
import { 装页面, bundle, open, 卡标题, 编辑钮, 不伸出, 覆盖, 本人行, 页头钮, 改节点记录, 头 } from "./helpers/project-detail-page";

装页面();

it("企业版：左边节点、沟通、卡点，右边项目、交付、项目组、提成、节点变更；新增沟通是主按钮，各模块的按钮回到卡上", async () => {
  const { page, errors } = await open(true);
  try {
    // U-项目-01：左栏瀑布流——当前进程（无标题）→ 沟通（带条数）→ 卡点；没给项目附件 / 回款就不摆那两块
    expect(await 卡标题(page, ".proj-main")).toEqual(["", "沟通（1）", "卡点（0）"]);
    // 设计语言 D5 · M10-c：折叠卡头带个数
    expect(await 卡标题(page, ".proj-side")).toEqual(["项目", "交付", "项目组（2）", "提成（2）", "进程变更（1）"]);
    const [主, 侧] = await Promise.all([page.locator(".proj-main").boundingBox(), page.locator(".proj-side").boundingBox()]);
    expect(侧!.x).toBeGreaterThan(主!.x + 主!.width);
    expect(Math.round(侧!.width)).toBe(320);
    // 提成预估写明按哪一套比例（10-27：内贸 / 外贸 / 不限）
    expect(await page.locator(".proj-side .ant-card").filter({ hasText: "提成" }).first().innerText()).toContain("按外贸比例");
    // 11-01 用户：「和客户页一样，仅留转让项目，退回公海。其余的放回各模块。」记一条沟通、AI 录入、发卡点、改分配回到各自卡头；
    // 「完成节点 ▼」「新增沟通」在阶段页签那一行（M-节点-04 / U-项目-06）
    const 卡上钮 = (await page.locator(".proj-main button, .proj-side button").allInnerTexts()).map(t => t.replace(/\s/g, ""));
    expect(卡上钮).toEqual(expect.arrayContaining(["新增沟通", "新建卡点", "改分配"]));
    // 11-12：「AI 录入」不再单摆在卡头，收进记一条沟通弹窗顶上的「手动录入 | AI 录入」
    expect(卡上钮).not.toContain("AI录入");
    // 11-01 会议 §5：沟通卡头右边写「新增沟通」（走弹窗），不再有「去客户页看看」
    expect(await page.getByTestId("follow-card-new").innerText()).toBe("新增沟通");
    expect(await page.locator(".proj-main a").filter({ hasText: /页看看/ }).count()).toBe(0);
    expect(卡上钮.filter(t => /^(更多|推进进程|结束当前进程)$|^下一步/.test(t))).toEqual([]);
    expect((await page.locator(".proj-stage-acts button").allInnerTexts()).map(t => t.trim())).toEqual(["完成节点", "", "新增沟通"]);
    expect(await page.locator(".proj-stage-acts button").nth(1).getAttribute("aria-label")).toBe("更多进程操作");
    expect(await page.locator(".proj-stage-acts .ant-btn-primary").allInnerTexts()).toEqual(["新增沟通"]);
    expect(await 页头钮(page)).toEqual(["项目转让"]);
    expect(await 编辑钮(page).count()).toBe(1);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it.each([1024, 1280, 1366])("Windows %ipx：超长项目名、客户名、组员名不横向溢出，按钮点得中", async (w) => {
  const { page } = await open(true, w);
  try {
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    // 右栏里的卡片内容不能伸出卡片（右栏窄，最容易被长串撑开）
    const 伸出 = await page.locator(".proj-side .ant-card").evaluateAll(cs => cs.filter(c => c.scrollWidth > c.clientWidth + 1).map(c => c.querySelector(".ant-card-head-title")?.textContent));
    expect(伸出).toEqual([]);
    for (const name of ["新增沟通", "项目转让"]) {
      const box = await page.getByRole("button", { name }).first().boundingBox();
      expect(box!.x + box!.width).toBeLessThanOrEqual(w);
      const 点中 = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest("button")?.textContent ?? "", [box!.x + box!.width / 2, box!.y + box!.height / 2]);
      expect(点中.replace(/\s/g, "")).toBe(name.replace(/\s/g, ""));
    }
    // 项目卡上的小铅笔是图标钮，按 aria-label 认
    const 笔 = (await 编辑钮(page).boundingBox())!;
    expect(笔.x + 笔.width).toBeLessThanOrEqual(w);
    expect(await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest("button")?.getAttribute("aria-label"), [笔.x + 笔.width / 2, 笔.y + 笔.height / 2])).toBe("编辑项目");
    // 每张卡头最右的收起钮（11-01）：不出屏、点得中、不压卡头别的按钮，和卡标题同一行居中
    // 11-12 起沟通、卡点的收起并进卡头连体按钮的右半（.split-caret），其余还是独立那颗
    expect(await page.locator(".proj-fold-btn, .proj-fold .split-caret").count()).toBeGreaterThanOrEqual(7);
    for (const b of await page.locator(".proj-fold .split-caret").all()) {
      await b.scrollIntoViewIfNeeded();
      const box = (await b.boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual(w);
      expect(await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest("button")?.className ?? "", [box.x + box.width / 2, box.y + box.height / 2])).toContain("split-caret");
    }
    const 收钮 = await page.locator(".proj-fold-btn").all();
    for (const b of 收钮) {
      await b.scrollIntoViewIfNeeded();
      const box = (await b.boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual(w);
      expect(await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest("button")?.className ?? "", [box.x + box.width / 2, box.y + box.height / 2])).toContain("proj-fold-btn");
      const 位 = await b.evaluate(btn => {
        const 卡 = btn.parentElement!.querySelector(":scope > .ant-card")!;
        const 头 = 卡.querySelector(":scope > .ant-card-head")!.getBoundingClientRect();
        const 题 = 卡.querySelector(":scope > .ant-card-head .ant-card-head-title")?.getBoundingClientRect();
        const 别的 = [...卡.querySelectorAll(":scope > .ant-card-head .ant-card-extra button")].map(e => e.getBoundingClientRect());
        const me = btn.getBoundingClientRect();
        return { 居中差: Math.abs((me.top + me.bottom) / 2 - (头.top + 头.bottom) / 2), 右距: 卡.getBoundingClientRect().right - me.right, 压: 别的.some(e => e.right > me.left - 2 && e.bottom > me.top && e.top < me.bottom), 题右: 题 ? 题.right : 0, 左: me.left };
      });
      expect(位.居中差).toBeLessThanOrEqual(2);
      expect(位.右距).toBeGreaterThanOrEqual(8);
      expect(位.压).toBe(false);
      expect(位.题右).toBeLessThanOrEqual(位.左);
    }
  } finally { await page.close(); }
});

it.each([1024, 1280])("P17 %ipx：右栏关联客户 / 关联联系人跟在画像后；超长名字、选满身份角色不撑出卡片；主客户、主联系人不给解除", async (w) => {
  const { page, errors } = await open(true, w);
  try {
    await page.evaluate(() => (window as unknown as { __relate: (x: boolean) => void }).__relate(true));
    await page.getByText("关联客户（3）").waitFor();
    const 标题 = await 卡标题(page, ".proj-side");
    const 位 = (t: string) => 标题.indexOf(t);
    expect(位("关联客户（3）")).toBeGreaterThan(位("项目"));
    expect(位("关联联系人（2）")).toBe(位("关联客户（3）") + 1);
    expect(标题.findIndex(t => t.startsWith("进程变更（"))).toBeGreaterThan(位("关联联系人（2）"));
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const 伸出 = await page.locator(".proj-side .ant-card").evaluateAll(cs => cs.filter(c => c.scrollWidth > c.clientWidth + 1).map(c => c.querySelector(".ant-card-head-title")?.textContent));
    expect(伸出).toEqual([]);
    const 卡 = page.locator(".proj-side .ant-card").filter({ hasText: "关联客户（3）" }).first();
    const 卡框 = (await 卡.boundingBox())!;
    for (const el of await 卡.locator(".proj-rel-row, .ant-select").all()) {
      const b = (await el.boundingBox())!;
      expect(b.x + b.width).toBeLessThanOrEqual(卡框.x + 卡框.width + 1);
    }
    // 「关联」在两张卡头（11-01 页头只留转让项目 / 退回公海）
    expect(await page.locator(".proj-side").getByRole("button", { name: /^关联一/ }).count()).toBe(2);
    // 主客户不给解除；看不到的那家没链接
    expect(await page.getByRole("button", { name: /^解除和 超长客户名/ }).count()).toBe(0);
    expect(await page.getByRole("button", { name: /^解除和 关联客户/ }).count()).toBe(2);
    expect(await 卡.locator("a", { hasText: "同事的客户" }).count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("E① 客户只读卡：客户名是按钮，不链客户详情；点开才取内容，弹窗只读、长名字不横滚；打不开给一句话", async () => {
  const { page, errors } = await open(true, 1024);
  try {
    const 串 = "超长公司名".repeat(30);
    const 卡 = { 客户: { name: "只读客户" + 串, shortName: null, school: 串, customerType: null, customerAttr: null, 地区: "", addrDetail: null, website: null },
      联系人: [{ name: "王联系", position: "总经理", 给联系方式: true, phone: "13700000001", email: null, wechat: null, 号码们: [{ 叫法: "手机", value: "13700000001" }] },
        { name: "李联系", position: "财务", 给联系方式: false, phone: null, email: null, wechat: null, 号码们: [] }] };
    await page.evaluate(({ 卡 }) => { const w = window as unknown as { __卡结果: unknown; __over: (x: unknown) => void }; w.__卡结果 = { ok: true, 卡 };
      w.__over({ customer: null, 客户入口: "只读卡", 客户卡名: { name: "只读客户名", school: "只读公司" } }); }, { 卡 });
    const 名 = page.getByRole("button", { name: "只读客户名" });
    await 名.waitFor();
    expect(await page.locator('a[href^="/customers/"]').filter({ hasText: "只读客户名" }).count()).toBe(0);
    expect(await page.evaluate(() => (window as unknown as { __开卡?: unknown[] }).__开卡?.length ?? 0)).toBe(0);
    await 名.click();
    const 弹 = page.getByTestId("customer-readonly-card");
    await 弹.waitFor();
    const 字 = await 弹.innerText();
    expect(字).toContain("13700000001");
    expect(字).toContain("联系方式不显示");
    expect(await page.evaluate(() => (window as unknown as { __开卡: unknown[][] }).__开卡[0])).toEqual(["p1"]);
    expect(await 弹.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.getByRole("button", { name: "关闭" }).click();
    await page.evaluate(() => { (window as unknown as { __卡结果: unknown }).__卡结果 = { ok: false, error: "这张客户卡现在打不开了" }; });
    await 名.click();
    await page.getByText("这张客户卡现在打不开了").waitFor();
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("E① 入口是文字：有名字没链接，也没有按钮", async () => {
  const { page } = await open(true, 1280);
  try {
    await page.evaluate(() => (window as unknown as { __over: (x: unknown) => void }).__over({ customer: { id: "c9", name: "只露名字客户", school: null }, 客户入口: "文字", 客户卡名: null }));
    await page.getByText("只露名字客户").first().waitFor();
    expect(await page.locator('a[href="/customers/c9"]').count()).toBe(0);
    expect(await page.getByRole("button", { name: "只露名字客户" }).count()).toBe(0);
  } finally { await page.close(); }
});

it("超时未跟进自动转过来、客户还在原负责人名下（11-17 规则 3 的例外）：页顶黄条「该客户在 XXX 名下」；没有这一格不摆", async () => {
  const { page, errors } = await open(true, 1280);
  try {
    await page.evaluate(() => (window as unknown as { __over: (x: unknown) => void }).__over({ 客户在谁名下: "原负责人老张" }));
    const 条 = page.getByTestId("proj-customer-held");
    await 条.waitFor();
    expect(await 条.getByText("该客户在 原负责人老张 名下", { exact: true }).isVisible()).toBe(true);
    expect(await 条.innerText()).toContain("别两个人同时跟同一位客户");
    // 不横出页面
    expect(await 条.evaluate((el) => el.getBoundingClientRect().right <= document.documentElement.clientWidth + 1)).toBe(true);
    await page.evaluate(() => (window as unknown as { __over: (x: unknown) => void }).__over({}));
    await page.getByText("超长客户名", { exact: false }).first().waitFor();
    expect(await page.getByTestId("proj-customer-held").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("P17 只读：关联卡只列文字，没有下拉、没有关联 / 解除按钮", async () => {
  const { page } = await open(true, 1280);
  try {
    await page.evaluate(() => (window as unknown as { __relate: (x: boolean) => void }).__relate(false));
    await page.getByText("关联客户（3）").waitFor();
    const 两卡 = page.locator(".proj-side .ant-card").filter({ hasText: /关联(客户|联系人)（/ });
    expect(await 两卡.count()).toBe(2);
    expect(await 两卡.locator(".ant-select").count()).toBe(0);
    expect(await 两卡.getByRole("button", { name: /关联一|解除和/ }).count()).toBe(0);
    expect(await 两卡.first().innerText()).toContain("监理方、设计方、引荐方");
  } finally { await page.close(); }
});

it("企业版 P6：项目卡有已立项、项目来源（跟客户来源时注明）；11-12 起卡头只有「新增沟通」，弹窗顶上切「手动录入 | AI 录入」，默认手动、记住上次、切换不丢已填，AI 只预填不写", async () => {
  const { page, errors } = await open(true);
  try {
    const 项目卡 = await page.locator(".proj-side .ant-card").filter({ hasText: "项目来源" }).first().innerText();
    expect(项目卡).toContain("28 天");
    expect(项目卡).toMatch(/同.+来源/);
    expect(await page.getByRole("button", { name: "AI 录入" }).count()).toBe(0);
    await page.evaluate(() => localStorage.removeItem("daedalus.follow.mode"));
    await page.getByTestId("follow-card-new").click();
    const 切 = page.locator(".follow-mode .ant-segmented");
    await 切.waitFor();
    const 选中 = () => 切.locator(".ant-segmented-item-selected").innerText();
    // 默认手动：没有原话框；「更多」里不再有 AI
    expect(await 选中()).toBe("手动录入");
    expect(await page.getByRole("textbox", { name: "沟通原话" }).count()).toBe(0);
    expect(await page.getByRole("button", { name: /更多：/ }).innerText()).not.toMatch(/AI/);
    // 手填了一段，切到 AI：原话框出来、光标落在那，手填的还在
    await page.getByRole("textbox", { name: "沟通内容" }).fill("手填的内容");
    await 切.getByText("AI 录入").click();
    const 原话 = page.getByRole("textbox", { name: "沟通原话" });
    await 原话.waitFor();
    await expect.poll(() => 原话.evaluate(e => e === document.activeElement)).toBe(true);
    expect(await page.getByRole("textbox", { name: "沟通内容" }).inputValue()).toBe("手填的内容");
    await page.getByRole("button", { name: /AI 解析填表/ }).click();
    await page.getByText("先把沟通过程随手写几句").waitFor();
    await 原话.fill("刚和王经理通了电话，下周三再聊报价");
    await page.getByRole("button", { name: /AI 解析填表/ }).click();
    await page.getByText("未启用").waitFor();
    // 「保存」照旧要下一步计划：D4 起保存一直能点，AI 没填出东西点了在「下一步计划」格下报红、不交（只预填、不写库）
    await page.getByRole("dialog").getByRole("button", { name: /^保\s*存$/ }).click();
    await page.getByRole("dialog").locator('[data-fk="下一步计划"] .fm-err').waitFor();
    expect(await page.getByRole("dialog").locator('[data-fk="下一步计划"] .fm-err').innerText()).toBe("请写下一步计划");
    expect(await page.evaluate(() => Reflect.get(window, "__记沟通"))).toBeFalsy();
    // 切回手动：原话框收起，手填的还在
    await 切.getByText("手动录入").click();
    await 原话.waitFor({ state: "detached" });
    expect(await page.getByRole("textbox", { name: "沟通内容" }).inputValue()).toBe("手填的内容");
    await 切.getByText("AI 录入").click();
    await page.getByRole("button", { name: /取\s*消/ }).click();
    // T-0628：填过东西点取消先问，这里选「放弃」
    await page.getByRole("button", { name: /^放\s*弃$/ }).click();
    await page.getByRole("textbox", { name: "沟通原话" }).waitFor({ state: "detached" });
    // 再开：记得上次选的是 AI
    expect(await page.evaluate(() => localStorage.getItem("daedalus.follow.mode"))).toBe("AI");
    await page.getByTestId("follow-card-new").click();
    await page.getByRole("textbox", { name: "沟通原话" }).waitFor();
    expect(await 选中()).toBe("AI 录入");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("没 AI 权限（模型没配）：记一条沟通弹窗里没有「手动录入 | AI 录入」切换，直接手填", async () => {
  const { page, errors } = await 覆盖(1280, { 我是负责人: true, 能记沟通: true, aiEnabled: false });
  try {
    await page.evaluate(() => localStorage.setItem("daedalus.follow.mode", "AI"));
    await page.getByTestId("follow-card-new").click();
    await page.getByRole("textbox", { name: "沟通内容" }).waitFor();
    expect(await page.locator(".follow-mode").count()).toBe(0);
    expect(await page.getByRole("textbox", { name: "沟通原话" }).count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("E-628：项目卡合同金额后面是居间费、其他费用、可开票金额；可开票金额 = 合同金额 − 居间费 − 其他费用（只读），手改过标「已手改」", async () => {
  const { page, errors } = await open(true);
  try {
    // 1217A-196 起这一格由服务端算好（钱.关着可开票，算法和逐字对照在 ent-amount-card.ui.test.ts），页面只摆，所以假数据要带上
    const 摆 = (x: object) => page.evaluate((v) => (window as unknown as { __over: (x: object) => void }).__over(v), x);
    await 摆({ 成交钱: { contractAmount: 1000, contractCurrency: "CNY", depositAmount: null, depositCurrency: null, dealDemand: null, brokerFee: 100, otherFee: 50, 关着可开票: { 值: 850, 币种: "CNY", 算式: "合同金额 − 居间费 − 其他费用" } }, 项目来源: null });
    const 卡 = page.locator(".proj-side .ant-card").filter({ hasText: "定金金额" }).first();
    await 卡.locator('[data-empty="定金金额"]').waitFor();
    const 字 = await 卡.innerText();
    expect(字.indexOf("合同金额")).toBeLessThan(字.indexOf("居间费"));
    expect(字.indexOf("居间费")).toBeLessThan(字.indexOf("其他费用"));
    expect(字.indexOf("其他费用")).toBeLessThan(字.indexOf("可开票金额"));
    expect(字).toMatch(/居间费\s*¥\s*100\b/);
    expect(字).toMatch(/其他费用\s*¥\s*50\b/);
    expect(字).toMatch(/可开票金额\s*¥\s*850\b/);
    expect(字).not.toContain("已手改");
    // 只读：没有「改可开票金额」入口；居间费、其他费用有就地改
    expect(await 卡.getByRole("button", { name: "改可开票金额" }).count()).toBe(0);
    expect(await 卡.getByRole("button", { name: "改居间费" }).count()).toBe(1);
    expect(await 卡.getByRole("button", { name: "改其他费用" }).count()).toBe(1);
    await 摆({ 成交钱: { contractAmount: 1000, contractCurrency: "CNY", depositAmount: null, depositCurrency: null, dealDemand: null, brokerFee: 100, otherFee: 50, 关着可开票: { 值: 700, 币种: "CNY", 算式: "合同金额 − 居间费 − 其他费用" } }, 可开票手改: 700, 项目来源: null });
    await expect.poll(async () => await 卡.innerText()).toMatch(/可开票金额\s*¥\s*700\S*\s*（已手改）/);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

/** 12-08 评估 P2-3：钱格（定金 / 合同金额 / 居间费 / 其他费用 / 可开票）全空、本节点没配这几项必填时默认收起，要先点「展开」才看得到这几格 */
async function 展开合同与财务(page: import("playwright").Page) {
  const 钮 = page.locator('.proj-side [data-testid="proj-money-fold"]');
  await 钮.waitFor();
  if ((await 钮.getAttribute("aria-expanded")) !== "true") await 钮.click();
}

it("10-31 改版 R4 + 11-01 会议：项目卡定金在合同前；空着一律写「—」（浅灰、悬停写未填哪格）；0 算填了", async () => {
  const { page, errors } = await open(true);
  try {
    await page.evaluate(() => (window as unknown as { __over: (x: object) => void }).__over({
      成交钱: { contractAmount: null, contractCurrency: null, depositAmount: 0, depositCurrency: "USD", dealDemand: null }, expectedDealAt: null, 项目来源: null }));
    const 卡 = page.locator(".proj-side .ant-card").filter({ hasText: "定金金额" }).first();
    await 卡.locator('[data-empty="合同金额"]').waitFor();
    const 字 = await 卡.innerText();
    expect(字.indexOf("定金金额")).toBeLessThan(字.indexOf("合同金额"));
    expect(字).toMatch(/定金金额\s*US\$\s*0\b/);
    expect(await 卡.locator('[data-empty="定金金额"]').count()).toBe(0);
    for (const 名 of ["合同金额", "居间费", "其他费用", "可开票金额", "需求描述", "预计成交日期", "项目来源"]) {
      const 格 = 卡.locator(`[data-empty="${名}"]`);
      expect(await 格.innerText()).toBe("—");
      expect(await 格.getAttribute("title")).toBe(`未填：${名}`);
    }
    expect(字).toMatch(/合同金额\s*—/);
    expect(字).not.toMatch(/待填写|待选择|没填/);
    const 色 = await 卡.locator('[data-empty="合同金额"]').evaluate(e => getComputedStyle(e).color);
    // 空值「—」全站一个色 --empty-fg（D1 · 设计语言 11-21，D02；原来 faint）
    const 空色 = await page.evaluate(() => { const s = document.createElement("span"); s.style.color = "var(--empty-fg)"; document.body.append(s); const c = getComputedStyle(s).color; s.remove(); return c; });
    expect(色).toBe(空色);
    // 项目金额落库默认 0、分不出没填和填了 0：0 也写 —，不写 ¥ 0
    await page.evaluate(() => (window as unknown as { __over: (x: object) => void }).__over({ amount: 0, 成交钱: { contractAmount: null, contractCurrency: null, depositAmount: null, depositCurrency: null, dealDemand: null } }));
    await 展开合同与财务(page);
    await 卡.locator('[data-empty="金额"]').waitFor();
    expect(await 卡.innerText()).toMatch(/(^|\n)金额\s*—/);
    expect(await 卡.innerText()).not.toMatch(/¥\s*0\b/);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("10-31 必填 + 11-01 会议：这个进程配了必填、还没填的项目金额 / 预计成交也写「—」，悬停说是必填；没配必填的空格写 —、悬停「未填」", async () => {
  const { page, errors } = await open(true);
  try {
    await page.evaluate(() => (window as unknown as { __over: (x: object) => void }).__over({
      成交钱: { contractAmount: null, contractCurrency: null, depositAmount: null, depositCurrency: null, dealDemand: null }, expectedDealAt: null, 项目来源: null,
      必填: { 配了: ["金额", "预计成交日期"], 还差: ["金额", "预计成交日期"] } }));
    await 展开合同与财务(page);
    const 卡 = page.locator(".proj-side .ant-card").filter({ hasText: "定金金额" }).first();
    await 卡.locator("[data-required]").first().waitFor();
    expect(await 卡.locator("[data-required]").evaluateAll(es => es.map(e => e.getAttribute("data-empty")))).toEqual(["金额", "预计成交日期"]);
    expect(await 卡.locator('[data-empty="金额"]').innerText()).toBe("—");
    expect(await 卡.locator('[data-empty="金额"]').getAttribute("title")).toBe("必填：金额，填齐后自动往前推");
    const 字 = await 卡.innerText();
    expect(字).not.toMatch(/占位确认|待填写|待选择/);
    // 合同金额、定金这几格不在必填清单里（必填的「金额」是项目金额那一格），写 — 但不标必填
    for (const 名 of ["合同金额", "定金金额", "需求描述", "项目来源"]) {
      const 格 = 卡.locator(`[data-empty="${名}"]`);
      expect(await 格.innerText()).toBe("—");
      expect(await 格.getAttribute("data-required")).toBeNull();
    }
    const 空色 = await page.evaluate(() => { const s = document.createElement("span"); s.style.color = "var(--empty-fg)"; document.body.append(s); const c = getComputedStyle(s).color; s.remove(); return c; });
    expect(await 卡.locator("[data-required]").first().evaluate(e => getComputedStyle(e).color)).toBe(空色);
    // 填上了就照常显示（__over 每次从底稿起，成交钱要再带上）
    await page.evaluate(() => (window as unknown as { __over: (x: object) => void }).__over({ 成交钱: { contractAmount: null, contractCurrency: null, depositAmount: null, depositCurrency: null, dealDemand: null }, 项目来源: null, expectedDealAt: "2026-12-01", 必填: { 配了: ["金额", "预计成交日期"], 还差: ["金额"] } }));
    await 卡.getByText("2026-12-01").waitFor();
    expect(await 卡.locator("[data-required]").count()).toBe(1);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("所属联系人缺联系方式：黄框说明行名字一行省略号；联系人没留名字时说「请给这位联系人补一条」、不出「—」", async () => {
  const { page, errors } = await open(true);
  try {
    const 设 = (name: string | null) => page.evaluate((n) => (window as unknown as { __over: (x: object) => void }).__over({
      必填: { 配了: ["主联系人"], 还差: ["主联系人"], 缺联系方式: { id: "k1", name: n } } }), name);
    await 设("很长的联系人名字".repeat(10));
    await 展开缺项(page);
    const 帮 = page.getByTestId("node-required-miss").locator(".proj-miss-help");
    await 帮.waitFor();
    expect(await 帮.innerText()).toContain("所属联系人要至少有一条联系方式（比如手机、座机、微信），请给");
    expect(await 帮.locator(".proj-fill-contact-name").evaluate((e) => e.scrollWidth > e.clientWidth && getComputedStyle(e).textOverflow === "ellipsis")).toBe(true);
    await 设(null);
    await expect.poll(() => 帮.locator(".proj-fill-contact-name").count()).toBe(0);
    const 字 = await 帮.innerText();
    expect(字).toContain("请给这位联系人补一条");
    expect(字).not.toContain("—");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("迁移 101：项目卡有合同状态、痛点标注（多行），左栏合同附件后面有「项目方案」附件格；编辑框能改这两格、交上去", async () => {
  const { page, errors } = await open(true);
  try {
    await page.route("http://proj.test/api/attachments**", r => r.fulfill({ contentType: "application/json", body: JSON.stringify({ 附件: [] }) }));
    const 钱 = { contractAmount: null, contractCurrency: null, depositAmount: null, depositCurrency: null, dealDemand: null };
    const 附 = { 合同: 0, 方案: 0, 其它: 0, 只读: false };
    // 老项目：合同状态、痛点标注都空着，都写「—」（11-04 用户：空值统一「—」）
    await page.evaluate(v => (window as unknown as { __over: (x: object) => void }).__over(v), { 成交钱: 钱, 项目附件: 附, 项目新字段: { painPoints: null, contractStatus: null } });
    const 卡 = page.locator(".proj-side .ant-card").filter({ hasText: "合同状态" }).first();
    await 卡.waitFor();
    let 字 = await 卡.innerText();
    expect(await 卡.locator('[data-empty="合同状态"]').innerText()).toBe("—");
    expect(await 卡.locator('[data-empty="痛点标注"]').innerText()).toBe("—");
    expect(字.indexOf("合同金额")).toBeLessThan(字.indexOf("合同状态"));
    expect(字.indexOf("成交需求")).toBeLessThan(字.indexOf("痛点标注"));
    // F-项目-18：附件合成左栏一块「项目附件」，项目方案在前、合同附件紧跟（F-042 方案在上，合同格提示「放上面」指它），再是验收报告（M-必填-11），最后是沟通上的附件
    expect(await 卡标题(page, ".proj-main")).toContain("项目附件（0）");
    // 设计语言 D5 · M12：每格小标题一行带「上传」，格名在 .att-h-t
    expect(await page.locator(".proj-main .proj-att-h .att-h-t, .proj-main .proj-att-h:not(.att-h-row)").allInnerTexts()).toEqual(["项目方案（0）", "合同附件（0）", "验收报告（0）", "其它附件（0）", "沟通附件（0）"]);
    // 填了：一行显示（换行压成空格，放不下「…」），悬停浮层用 data-tip 里的原文、保住分段（11-04 用户：待定第 1 点按优化来）
    await page.evaluate(v => (window as unknown as { __over: (x: object) => void }).__over(v), { 成交钱: 钱, 项目附件: 附, 项目新字段: { painPoints: "交期总拖\n售后慢", contractStatus: "待我方确认" } });
    await 卡.getByText("待我方确认").waitFor();
    字 = await 卡.innerText();
    expect(字).toMatch(/痛点标注\s*交期总拖 售后慢/);
    expect(await 卡.locator(".proj-one[data-tip]").filter({ hasText: "交期总拖" }).getAttribute("data-tip")).toBe("交期总拖\n售后慢");
    // 编辑框：两格都在，改了交上去
    await 编辑钮(page).click();
    const 框 = page.locator(".ant-modal-container");
    const 痛点 = 框.getByRole("textbox", { name: "痛点标注" });
    await 痛点.waitFor();
    expect(await 痛点.inputValue()).toBe("交期总拖\n售后慢");
    await 痛点.fill("  交期总拖  ");
    await 框.getByRole("combobox", { name: "合同状态" }).click();
    const 下拉 = page.locator(".ant-select-dropdown:visible .ant-select-item-option");
    // 下拉是点开后才渲染的、还带进场动画，CI 机器慢时立刻读会是空的（等到「已终止」出现再读也空过一次）：轮询到对上为止
    await expect.poll(() => 下拉.allInnerTexts(), { timeout: 10_000 }).toEqual(["—", "起草中", "待对方确认", "待我方确认", "对方修改中", "我方修改中", "已生效", "已终止"]);
    await 选到(page, page.getByRole("combobox", { name: "合同状态" }), "已生效"); // 选中了再存（T-1666）
    await 框.getByRole("button", { name: /保\s*存/ }).click();
    await page.waitForFunction(() => ((window as unknown as { __编辑?: unknown[] }).__编辑 ?? []).length > 0);
    const 交 = await page.evaluate(() => ((window as unknown as { __编辑: [string, Record<string, unknown>][] }).__编辑).at(-1)![1]);
    expect(交).toMatchObject({ painPoints: "交期总拖", contractStatus: "已生效" });
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

for (const 宽 of [390, 1024, 1280, 1366]) {
  it(`${宽}px 迁移 154（客户 11-19）：交付卡里有备货状态、物流状态、物流单号，长值不溢出；就地改交到各自的列；不在订单阶段不摆`, async () => {
    const { page, errors } = await open(true, 宽);
    try {
      const 长单号 = "SF1234567890,".repeat(7);
      await page.evaluate(v => (window as unknown as { __over: (x: object) => void }).__over(v), {
        备货物流: { 备货状态: null, 物流状态: { 值: "客户已签收（超长的自定义物流状态名）", 选项: ["待发货", "运输中", "客户已签收（超长的自定义物流状态名）"] }, 物流单号: 长单号 },
        必填: { 配了: ["备货状态"], 还差: ["备货状态"] },
      });
      const 卡 = page.locator(".ant-card").filter({ has: page.locator(".ant-card-head-title", { hasText: /^交付$/ }) }).first();
      await 卡.locator(".proj-stock-rows").waitFor();
      const 字 = await 卡.innerText();
      expect(字.indexOf("备货状态")).toBeLessThan(字.indexOf("物流状态"));
      expect(字.indexOf("物流单号")).toBeLessThan(字.indexOf("尾款结清"));
      // 缺着的必填写「—」、悬停说是必填
      expect(await 卡.locator('[data-empty="备货状态"]').getAttribute("data-required")).toBe("");
      const 溢 = await 卡.evaluate((c) => {
        const r = c.getBoundingClientRect();
        // 值格（.proj-inline-val）自己裁掉、打省略号，里头的字不算出界；量行、键、值格、笔
        const 出 = [...c.querySelectorAll(".proj-stock-rows > div, .proj-stock-rows > div > *, .proj-stock-rows .proj-inline-val, .proj-stock-rows .proj-inline-pen")].filter((e) => { const x = e.getBoundingClientRect(); return x.width > 0 && (x.right > r.right + 1 || x.left < r.left - 1); }).map((e) => `${e.tagName}.${e.className}:${e.textContent?.slice(0, 20)}`);
        const 单号格 = [...c.querySelectorAll(".proj-stock-rows .proj-inline-val")].find((e) => e.textContent?.startsWith("SF"))!;
        return { 出, 横滚: document.documentElement.scrollWidth > innerWidth, 单号裁了: 单号格.scrollWidth > 单号格.clientWidth, 悬停全文: 单号格.querySelector("[title]")?.getAttribute("title")?.length };
      });
      expect(溢).toEqual({ 出: [], 横滚: false, 单号裁了: true, 悬停全文: 长单号.length });
      // 就地改：备货状态选一项，交 stockStatus
      await 卡.getByRole("button", { name: "改备货状态", exact: true }).click();
      await 卡.getByRole("combobox", { name: "备货状态" }).waitFor();
      const 下拉 = page.locator(".ant-select-dropdown:visible .ant-select-item-option");
      await expect.poll(() => 下拉.allInnerTexts(), { timeout: 10_000 }).toEqual(["—", "未生产", "生产中", "已备货"]);
      await 下拉.filter({ hasText: "生产中" }).click();
      await page.waitForFunction(() => ((window as unknown as { __编辑?: unknown[] }).__编辑 ?? []).length > 0);
      expect(await page.evaluate(() => ((window as unknown as { __编辑: [string, Record<string, unknown>][] }).__编辑).at(-1))).toEqual(["p1", { stockStatus: "生产中" }]);
      // 线索阶段：没有交付卡，这三格也不摆
      await page.evaluate(() => (window as unknown as { __over: (x: object) => void }).__over({ phase: "线索", node: "潜客培育", 备货物流: { 备货状态: null, 物流状态: { 值: null, 选项: ["待发货"] }, 物流单号: null } }));
      await expect.poll(() => page.locator(".proj-stock-rows").count()).toBe(0);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);
}

it("390px 交付卡「已备货」手上点不了（T-1414）：下拉里灰着，面板底下写现在该谁办，点了不发请求", async () => {
  const { page, errors } = await open(true, 390);
  try {
    const 话 = "等生产管理在「发货待办」点「货已备好」";
    await page.evaluate((v) => (window as unknown as { __over: (x: object) => void }).__over({ 备货物流: { 备货状态: "生产中", 备货选项: [{ value: "生产中", label: "生产中" }, { value: "已备货", label: "已备货", disabled: true }], 备货去哪: v, 物流状态: { 值: null, 选项: ["待发货"] }, 物流单号: null } }), 话);
    const 编辑们 = () => page.evaluate(() => ((window as unknown as { __编辑?: unknown[] }).__编辑 ?? []).length);
    const 卡 = page.locator(".ant-card").filter({ has: page.locator(".ant-card-head-title", { hasText: /^交付$/ }) }).first();
    const 前 = await 编辑们();
    await 卡.getByRole("button", { name: "改备货状态", exact: true }).click();
    const 面板 = page.locator(".ant-select-dropdown:visible");
    await 面板.locator(".stock-where", { hasText: 话 }).waitFor();
    const 项 = 面板.locator(".ant-select-item-option").filter({ hasText: "已备货" });
    expect(await 项.getAttribute("class")).toContain("ant-select-item-option-disabled");
    await 项.click({ force: true });
    expect(await 编辑们()).toBe(前);
    expect(await 面板.locator(".stock-where").evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

for (const 宽 of [390, 1366]) {
  it(`${宽}px 物流状态「运输中」时物流单号必填（审查 11-25）：单号空着选运输中不发请求、状态格回原值，焦点带到单号格，单号存时一起改运输中；Esc 不改；服务端拒了下拉回原值、原因看得到`, async () => {
    const { page, errors } = await open(true, 宽);
    try {
      const 摆 = (单号: string | null) => page.evaluate(v => (window as unknown as { __over: (x: object) => void }).__over({ 备货物流: { 备货状态: null, 物流状态: { 值: "待发货", 选项: ["待发货", "运输中"] }, 物流单号: v } }), 单号);
      const 编辑们 = () => page.evaluate(() => ((window as unknown as { __编辑?: unknown[] }).__编辑 ?? []).length);
      const 卡 = page.locator(".ant-card").filter({ has: page.locator(".ant-card-head-title", { hasText: /^交付$/ }) }).first();
      const 状态格 = 卡.locator('[data-inline-field="物流状态"]');
      const 单号框 = 卡.getByRole("textbox", { name: "物流单号" });
      const 选运输中 = async () => {
        await 卡.getByRole("button", { name: "改物流状态", exact: true }).click();
        await 卡.getByRole("combobox", { name: "物流状态" }).waitFor();
        await page.locator(".ant-select-dropdown:visible .ant-select-item-option").filter({ hasText: "运输中" }).click(); // 单号空着会退回原值，不能用 选到
      };
      await 摆(null);
      await 卡.locator(".proj-stock-rows").waitFor();
      const 前 = await 编辑们();
      await 选运输中();
      // 不发请求；状态格收起、还是原值；单号格打开、焦点在输入框、写清存上后一起改
      await 单号框.waitFor();
      await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute("aria-label"))).toBe("物流单号");
      expect(await 编辑们()).toBe(前);
      expect(await 卡.getByRole("combobox", { name: "物流状态" }).count()).toBe(0);
      expect((await 状态格.innerText()).trim()).toBe("待发货");
      expect(await 卡.locator('[data-inline-field="物流单号"]').innerText()).toContain("先填物流单号；存上后物流状态一起改成「运输中」");
      // Esc：不改了，运输中丢掉；再开单号格只交单号
      await 单号框.press("Escape");
      await expect.poll(() => 单号框.count()).toBe(0);
      expect(await 编辑们()).toBe(前);
      await 卡.getByRole("button", { name: "改物流单号", exact: true }).click();
      expect(await 卡.locator('[data-inline-field="物流单号"]').innerText()).not.toContain("运输中");
      await 单号框.fill("SF0");
      await 单号框.press("Enter");
      await expect.poll(编辑们).toBe(前 + 1);
      expect(await page.evaluate(() => ((window as unknown as { __编辑: unknown[] }).__编辑).at(-1))).toEqual(["p1", { trackingNo: "SF0" }]);
      // 再来：选运输中 → 敲单号 → 回车，一次请求交两列
      await 摆(null);
      await 选运输中();
      await 单号框.waitFor();
      await 单号框.fill(" SF123 ");
      await 单号框.press("Enter");
      await expect.poll(编辑们).toBe(前 + 2);
      expect(await page.evaluate(() => ((window as unknown as { __编辑: unknown[] }).__编辑).at(-1))).toEqual(["p1", { trackingNo: "SF123", logisticsStatus: "运输中" }]);
      await expect.poll(() => 单号框.count()).toBe(0);
      // 单号已有：照常交物流状态；服务端拒了（比如别人刚清了单号）——下拉回到原值，原因写在格子下面
      await page.evaluate(() => Reflect.set(window, "__编辑回", { ok: false, error: "物流状态是「运输中」时物流单号必填，填上单号再存" }));
      await 摆("SF9");
      await 选运输中();
      await expect.poll(编辑们).toBe(前 + 3);
      expect(await page.evaluate(() => ((window as unknown as { __编辑: unknown[] }).__编辑).at(-1))).toEqual(["p1", { logisticsStatus: "运输中" }]);
      await expect.poll(() => 状态格.getByRole("alert").innerText()).toBe("物流状态是「运输中」时物流单号必填，填上单号再存");
      expect((await 状态格.locator(".ant-select").filter({ has: page.getByRole("combobox", { name: "物流状态" }) }).innerText()).trim()).toBe("待发货");
      expect(errors).toEqual([]);
    } finally { await page.evaluate(() => Reflect.deleteProperty(window, "__编辑回")).catch(() => {}); await page.close(); }
  }, 60_000);
}

it("刚存完物流单号、页面还没刷新回来就选运输中（11-26）：认刚存上的单号，直接交运输中，不再被带去单号格；刷新回来单号空了照旧带去单号格", async () => {
  const { page, errors } = await open(true, 1366);
  try {
    const 摆 = (单号: string | null, 状态: string | null = "待发货") => page.evaluate(([v, z]) => (window as unknown as { __over: (x: object) => void }).__over({ 备货物流: { 备货状态: null, 物流状态: { 值: z, 选项: ["待发货", "运输中"] }, 物流单号: v } }), [单号, 状态] as const);
    const 编辑们 = () => page.evaluate(() => ((window as unknown as { __编辑?: unknown[] }).__编辑 ?? []).length);
    const 最后 = () => page.evaluate(() => ((window as unknown as { __编辑: unknown[] }).__编辑).at(-1));
    const 卡 = page.locator(".ant-card").filter({ has: page.locator(".ant-card-head-title", { hasText: /^交付$/ }) }).first();
    const 单号框 = 卡.getByRole("textbox", { name: "物流单号" });
    const 选运输中 = async () => {
      await 卡.getByRole("button", { name: "改物流状态", exact: true }).click();
      await 卡.getByRole("combobox", { name: "物流状态" }).waitFor();
      await page.locator(".ant-select-dropdown:visible .ant-select-item-option").filter({ hasText: "运输中" }).click(); // 单号空着会退回原值，不能用 选到
    };
    await 摆(null);
    await 卡.locator(".proj-stock-rows").waitFor();
    const 前 = await 编辑们();
    // 先存单号（页面不刷新：桩里的 router.refresh 什么都不做，页面拿到的单号还是空）
    await 卡.getByRole("button", { name: "改物流单号", exact: true }).click();
    await 单号框.fill("SF77");
    await 单号框.press("Enter");
    await expect.poll(编辑们).toBe(前 + 1);
    await expect.poll(() => 单号框.count()).toBe(0);
    // 紧接着选运输中：直接交，不开单号格
    await 选运输中();
    await expect.poll(编辑们).toBe(前 + 2);
    expect(await 最后()).toEqual(["p1", { logisticsStatus: "运输中" }]);
    expect(await 单号框.count()).toBe(0);
    // 刷新回来、单号是空的（比如别人刚清了单号、状态也退回没填）：只认页面，照旧带去单号格、不发请求
    await 摆(null, null);
    await 选运输中();
    await 单号框.waitFor();
    expect(await 编辑们()).toBe(前 + 2);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

for (const 宽 of [390, 1024, 1280, 1366]) {
  it(`${宽}px 交付结清只在尾款结算（客户 11-19 定稿，跟节点推进开关一起生效）：开关开着停在别的订单节点交付卡不摆按钮、写清先推到尾款结算；到了尾款结算两勾齐才能点；开关关着中间节点照旧能点；不溢出`, async () => {
    const { page, errors } = await open(true, 宽);
    try {
      const 卡 = page.locator(".ant-card").filter({ has: page.locator(".ant-card-head-title", { hasText: /^交付$/ }) }).first();
      const 钮 = 卡.getByRole("button", { name: "交付结清" });
      for (const node of ["生产备货", "交付验收"]) {
        await page.evaluate(v => (window as unknown as { __over: (x: object) => void }).__over(v), { phase: "订单", node, balanceSettled: true, acceptancePassed: true, 交付只在尾款: true });
        await expect.poll(() => 卡.innerText()).toContain("「交付结清」只能在「尾款结算」这一步点，先把进程推到「尾款结算」");
        expect(await 钮.count()).toBe(0);
      }
      await page.evaluate(() => (window as unknown as { __over: (x: object) => void }).__over({ phase: "订单", node: "尾款结算", balanceSettled: true, acceptancePassed: true, 交付只在尾款: true }));
      await 钮.waitFor();
      expect(await 钮.isDisabled()).toBe(false);
      expect(await 卡.innerText()).toContain("可以点交付结清");
      const 溢 = await 卡.evaluate((c) => {
        const r = c.getBoundingClientRect();
        return { 出: [...c.querySelectorAll("*")].filter((e) => { const x = e.getBoundingClientRect(); return x.width > 0 && (x.right > r.right + 1 || x.left < r.left - 1); }).length, 横滚: document.documentElement.scrollWidth > innerWidth };
      });
      expect(溢).toEqual({ 出: 0, 横滚: false });
      // 尾款结算上缺勾：按钮在、灰着，写还差哪样
      await page.evaluate(() => (window as unknown as { __over: (x: object) => void }).__over({ phase: "订单", node: "尾款结算", balanceSettled: false, acceptancePassed: true, 交付只在尾款: true }));
      await expect.poll(() => 钮.isDisabled()).toBe(true);
      expect(await 卡.innerText()).toContain("尾款结清");
      // 开关关着（交付只在尾款 = false）：停在安装实施照旧摆按钮、能点
      await page.evaluate(() => (window as unknown as { __over: (x: object) => void }).__over({ phase: "订单", node: "安装实施", balanceSettled: true, acceptancePassed: true, 交付只在尾款: false }));
      await expect.poll(() => 卡.innerText()).toContain("可以点交付结清");
      expect(await 钮.isDisabled()).toBe(false);
      expect(await 卡.innerText()).not.toContain("只能在「尾款结算」");
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);
}

it("必填齐了、下一格换阶段：当前进程卡写「必填齐了，点「完成节点」进商机」；同阶段照旧", async () => {
  const { page, errors } = await open(true, 1280);
  try {
    await page.evaluate(() => (window as unknown as { __over: (x: object) => void }).__over({ phase: "线索", node: "线索推进", 必填: { 配了: ["金额"], 还差: [] } }));
    await page.getByText("必填齐了，点「完成节点」进商机").waitFor();
    await page.evaluate(() => (window as unknown as { __over: (x: object) => void }).__over({ phase: "商机", node: "首款到账", 必填: { 配了: ["金额"], 还差: [] } }));
    await page.getByText("必填齐了，点「完成节点」进订单").waitFor();
    await page.evaluate(() => (window as unknown as { __over: (x: object) => void }).__over({ phase: "商机", node: "痛点挖掘", 必填: { 配了: ["金额"], 还差: [] } }));
    await page.getByText("这个节点的必填都齐了，可以点「完成节点」往前推").waitFor();
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("「完成节点」灰在不给推：必填齐了的说法写明该谁点（上级 / 销售管理或总管理 / 负责人），不叫他点；灰因是等复核时不写该谁点", async () => {
  const { page, errors } = await open(true, 1280);
  const 上级推 = "往前推进程要由你的直属上级来推";
  try {
    await page.evaluate((x) => (window as unknown as { __over: (x: object) => void }).__over({ phase: "线索", node: "线索推进", 必填: { 配了: ["金额"], 还差: [] }, 不给推: x }), 上级推);
    await page.getByText("必填齐了，进商机要上级点「完成节点」").waitFor();
    expect(await page.getByText("必填齐了，点「完成节点」进商机").count()).toBe(0);
    await page.evaluate((x) => (window as unknown as { __over: (x: object) => void }).__over({ phase: "商机", node: "首款到账", 必填: { 配了: ["金额"], 还差: [] }, 不给推: x }), 上级推);
    await page.getByText("必填齐了，进订单要上级点「完成节点」").waitFor();
    expect(await page.getByText("必填齐了，点「完成节点」进订单").count()).toBe(0);
    await page.evaluate((x) => (window as unknown as { __over: (x: object) => void }).__over({ phase: "商机", node: "痛点挖掘", 必填: { 配了: ["金额"], 还差: [] }, 不给推: x }), 上级推);
    await page.getByText("这个节点的必填都齐了，往前推要上级点「完成节点」").waitFor();
    expect(await page.getByText("这个节点的必填都齐了，可以点「完成节点」往前推").count()).toBe(0);
    // 负责人可推下的组员：只有负责人能推（11-01 C2：上级只看、只转让），写负责人
    await page.evaluate((x) => (window as unknown as { __over: (x: object) => void }).__over({ phase: "商机", node: "首款到账", 必填: { 配了: ["金额"], 还差: [] }, 不给推: x, 不给推谁能推: "负责人" }), "只有负责人能往前推进程");
    await page.getByText("必填齐了，进订单要负责人点「完成节点」").waitFor();
    // 等复核先拦下（灰因不是不给推）：上级也推不了，不写该谁点，只说齐了
    await page.evaluate((x) => (window as unknown as { __over: (x: object) => void }).__over({ phase: "线索", node: "线索推进", 必填: { 配了: ["金额"], 还差: [] }, 不给推: x, 不给推谁能推: "上级",
      线索验证: { 判定: "初验无效", 待: "市场复核", 无效原因: null, 复核结果: null, 最终结果: null, 终验: null, 初判即终判: false, 叫法: "初验无效", 我能: null, 痕: [] } }), 上级推);
    await page.getByText("这个节点的必填都齐了", { exact: true }).waitFor();
    expect(await page.getByText("要上级点「完成节点」").count()).toBe(0);
    expect(await page.getByText("点「完成节点」进商机").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("仅上级推下停在已齐的节点（存一下就推）：当前进程卡写「已经填齐：改任一项（项目资料、画像都算，值没变不算）保存、或记一条沟通，就会自动推到下一步」；别的情况照旧", async () => {
  const { page, errors } = await open(true, 1280);
  try {
    await page.evaluate(() => (window as unknown as { __over: (x: object) => void }).__over({ phase: "订单", node: "物流运输", 必填: { 配了: ["物流单号"], 还差: [], 存一下就推: true } }));
    await page.getByText("已经填齐：改任一项（项目资料、画像都算，值没变不算）保存、或记一条沟通，就会自动推到下一步").waitFor();
    expect(await page.getByText("这个节点的必填都齐了，可以点「完成节点」往前推").count()).toBe(0);
    await page.evaluate(() => (window as unknown as { __over: (x: object) => void }).__over({ phase: "订单", node: "物流运输", 必填: { 配了: ["物流单号"], 还差: [] } }));
    await page.getByText("这个节点的必填都齐了，可以点「完成节点」往前推").waitFor();
    expect(await page.getByText("已经填齐：改任一项（项目资料、画像都算，值没变不算）保存、或记一条沟通，就会自动推到下一步").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

for (const 宽 of [390, 1366]) {
  it(`${宽}px 迁移 154 编辑项目框：订单阶段有三格；只改物流单号只交 trackingNo（停用了还存着的物流状态不带上）；没交的刷新后带回草稿`, async () => {
    const { page, errors } = await open(true, 宽);
    try {
      const 货 = { 备货状态: "生产中", 物流状态: { 值: "已停用的状态", 选项: ["待发货", "已签收", "已停用的状态"] }, 物流单号: "SF1" };
      const 摆 = () => page.evaluate(v => (window as unknown as { __over: (x: object) => void }).__over({ 备货物流: v }), 货);
      await 摆();
      await 编辑钮(page).click();
      const 框 = page.locator(".ant-modal-container");
      const 单号 = 框.getByRole("textbox", { name: "物流单号" });
      await 单号.waitFor();
      expect(await 框.getByRole("combobox", { name: "备货状态" }).count()).toBe(1);
      expect(await 框.getByRole("combobox", { name: "物流状态" }).count()).toBe(1);
      expect(await 框.locator(".ant-select").filter({ has: page.getByRole("combobox", { name: "物流状态" }) }).innerText()).toContain("已停用的状态");
      expect(await 单号.inputValue()).toBe("SF1");
      expect(await 框.evaluate(c => c.scrollWidth <= c.clientWidth + 1)).toBe(true);
      // 打了字没交：草稿留着，刷新后重开带回（物流单号是改过的那格，另两格照库里的）
      await 单号.fill("SF1, SF2");
      await page.reload();
      await page.addStyleTag({ content: 读全局样式() }); await page.addStyleTag({ path: path.resolve("src/app/(app)/projects/[id]/timeline.css") }); await page.addScriptTag({ content: bundle });
      await 摆();
      await 编辑钮(page).click();
      await 单号.waitFor();
      await expect.poll(() => 单号.inputValue()).toBe("SF1, SF2");
      await 框.getByRole("button", { name: /保\s*存/ }).click();
      await page.waitForFunction(() => ((window as unknown as { __编辑?: unknown[] }).__编辑 ?? []).length > 0);
      const [id, 交] = await page.evaluate(() => ((window as unknown as { __编辑: [string, Record<string, unknown>][] }).__编辑).at(-1)!);
      expect(id).toBe("p1");
      expect(交.trackingNo).toBe("SF1, SF2");
      expect(Object.keys(交).filter(k => ["stockStatus", "logisticsStatus", "trackingNo"].includes(k))).toEqual(["trackingNo"]);
      // 存上了草稿清掉：再开框是库里的值
      // 「已保存」对勾放完（SaveButton 成了留 1.4 秒）才关框、清草稿
      await 框.waitFor({ state: "hidden", timeout: 5000 });
      await expect.poll(() => page.evaluate(() => Object.keys(localStorage).filter(k => k.includes("编辑项目:p1"))), { timeout: 5000 }).toEqual([]);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);
}

it("编辑项目框：金额 / 定金金额敲了认不出的字（NaN），草稿里换回原值；刷新后带回不把金额清成 0 / 空，改过的合同金额照带回（审查 11-20）", async () => {
  const { page, errors } = await open(true);
  try {
    const 钱 = { contractAmount: 80000, contractCurrency: "CNY", depositAmount: 20000, depositCurrency: "CNY", dealDemand: null };
    const 摆 = () => page.evaluate(v => (window as unknown as { __over: (x: object) => void }).__over({ 成交钱: v }), 钱);
    await 摆();
    await 编辑钮(page).click();
    const 框 = page.locator(".ant-modal-container");
    const 金额框 = 框.getByRole("spinbutton", { name: "金额", exact: true });
    const 定金框 = 框.getByRole("spinbutton", { name: "定金金额" });
    const 合同框 = 框.getByRole("spinbutton", { name: "合同金额" });
    await 金额框.waitFor();
    await 金额框.fill("约5万");
    await 定金框.fill("约2万");
    await 合同框.fill("9万");
    // 认不出的两格挡住保存
    await expect.poll(() => 框.getByRole("button", { name: /保\s*存/ }).isDisabled()).toBe(true);
    const 稿们 = () => page.evaluate(() => Object.keys(localStorage).filter(k => k.includes("编辑项目:p1")).map(k => localStorage.getItem(k)!));
    await expect.poll(async () => (await 稿们()).length).toBe(1);
    const [稿] = await 稿们();
    // 草稿里没有 null 金额（NaN 被 JSON 写成 null 带回就把金额清了）
    expect(稿).toContain("90000");
    expect(稿).not.toMatch(/"(amount|depositAmount)":null/);
    // 刷新
    await page.reload();
    await page.addStyleTag({ content: 读全局样式() }); await page.addStyleTag({ path: path.resolve("src/app/(app)/projects/[id]/timeline.css") }); await page.addScriptTag({ content: bundle });
    await 摆();
    await 编辑钮(page).click();
    await 合同框.waitFor();
    await expect.poll(() => 合同框.inputValue()).toBe("90,000");
    expect(await 金额框.inputValue()).toBe("1,234,567.89");
    expect(await 定金框.inputValue()).toBe("20,000");
    await 框.getByRole("button", { name: /保\s*存/ }).click();
    await page.waitForFunction(() => ((window as unknown as { __编辑?: unknown[] }).__编辑 ?? []).length > 0);
    const 交 = await page.evaluate(() => ((window as unknown as { __编辑: [string, Record<string, unknown>][] }).__编辑).at(-1)![1]);
    // 只交改过的格（T-1222 防覆盖）：改过的合同金额连币种一起交，没改过的金额、定金不交（服务端沿用库里的，不会清）
    expect(交).toEqual({ contractAmount: 90000, contractCurrency: "CNY", 看到的: { contractAmount: 80000, contractCurrency: "CNY" } });
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("E-628：编辑项目框里合同金额后面有居间费、其他费用两格（非负、可空），保存交 brokerFee / otherFee；认不出的字挡住保存", async () => {
  const { page, errors } = await open(true);
  try {
    await page.evaluate(() => (window as unknown as { __over: (x: object) => void }).__over({
      成交钱: { contractAmount: 80000, contractCurrency: "CNY", depositAmount: null, depositCurrency: null, dealDemand: null, brokerFee: 500, otherFee: null } }));
    await 编辑钮(page).click();
    const 框 = page.locator(".ant-modal-container");
    const 居间 = 框.getByRole("spinbutton", { name: "居间费" });
    const 其他 = 框.getByRole("spinbutton", { name: "其他费用" });
    await 居间.waitFor();
    expect(await 居间.inputValue()).toBe("500");
    expect(await 其他.inputValue()).toBe("");
    // 币种固定跟合同金额：这两格旁边没有币种下拉
    expect(await 框.getByRole("combobox", { name: /居间费|其他费用/ }).count()).toBe(0);
    await 其他.fill("约3千");
    await expect.poll(() => 框.getByRole("button", { name: /保\s*存/ }).isDisabled()).toBe(true);
    await 其他.fill("300");
    await 居间.fill("");
    await expect.poll(() => 框.getByRole("button", { name: /保\s*存/ }).isDisabled()).toBe(false);
    await 框.getByRole("button", { name: /保\s*存/ }).click();
    await page.waitForFunction(() => ((window as unknown as { __编辑?: unknown[] }).__编辑 ?? []).length > 0);
    const 交 = await page.evaluate(() => ((window as unknown as { __编辑: [string, Record<string, unknown>][] }).__编辑).at(-1)![1]);
    // 只交改过的两格；没动的合同金额不交（T-1222 防覆盖）
    expect(交).toEqual({ brokerFee: null, otherFee: 300, 看到的: { brokerFee: 500, otherFee: null } });
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("迁移 101：没给项目新字段（不是企业版 / 藏了）就不摆这两行、编辑框也没有", async () => {
  const { page, errors } = await open(true);
  try {
    await page.evaluate(() => (window as unknown as { __over: (x: object) => void }).__over({
      成交钱: { contractAmount: null, contractCurrency: null, depositAmount: null, depositCurrency: null, dealDemand: null }, 项目新字段: { contractStatus: "已生效" } }));
    await 展开合同与财务(page);
    const 卡 = page.locator(".proj-side .ant-card").filter({ hasText: "定金金额" }).first();
    await 卡.getByText("已生效").waitFor();
    expect(await 卡.innerText()).not.toContain("痛点标注");
    await 编辑钮(page).click();
    const 框 = page.locator(".ant-modal-container");
    await 框.getByRole("combobox", { name: "合同状态" }).waitFor();
    expect(await 框.getByRole("textbox", { name: "痛点标注" }).count()).toBe(0);
    await page.keyboard.press("Escape");
    await page.evaluate(() => (window as unknown as { __over: (x: object) => void }).__over({
      成交钱: { contractAmount: null, contractCurrency: null, depositAmount: null, depositCurrency: null, dealDemand: null } }));
    await 卡.getByText("已生效").waitFor({ state: "detached" });
    const 字 = await 卡.innerText();
    expect(字).not.toContain("合同状态");
    expect(字).not.toContain("痛点标注");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

// 16a（11-11）：客户、项目详情一起回全站六档（原来大一号 26 / 18 / 16 / 16 / 14，和列表页不是一套）
it("10-31 改版 R7（16a 回六档）：和客户详情同一套字阶——标题 22、卡片标题 15、值 14 正文色、字段名 12 灰、辅助 13 灰、待填 14 浅灰；0 照正文色", async () => {
  const { page, errors } = await open(true);
  try {
    await page.evaluate(() => (window as unknown as { __over: (x: object) => void }).__over({
      成交钱: { contractAmount: null, contractCurrency: null, depositAmount: 0, depositCurrency: "USD", dealDemand: null } }));
    const 卡 = page.locator(".proj-side .ant-card").filter({ hasText: "定金金额" }).first();
    await 卡.waitFor();
    const 色 = (v: string) => page.evaluate(v => { const s = document.createElement("span"); s.style.color = `var(${v})`; document.querySelector(".proj-wrap")!.append(s); const c = getComputedStyle(s).color; s.remove(); return c; }, v);
    const 样 = (l: import("playwright").Locator) => l.evaluate(e => { const c = getComputedStyle(e); return { 字: c.fontSize, 色: c.color }; });
    const [墨, 灰, 浅] = [await 色("--ink"), await 色("--text-muted"), await 色("--text-faint")];
    expect(await 样(page.locator(".proj-wrap .page-head h1"))).toEqual({ 字: "22px", 色: 墨 });
    expect(await 样(卡.locator(".ant-card-head-title"))).toEqual({ 字: "15px", 色: 墨 });
    // 12-26 模块里的字段名一列 12 灰（和客户详情右栏项目资料同一条规则，ent-card-refine 同量 12）
    expect(await 样(卡.getByText("定金金额", { exact: true }))).toEqual({ 字: "12px", 色: 灰 });
    const 零 = 卡.locator("div").filter({ hasText: /^定金金额/ }).last();
    expect(await 零.evaluate(e => { const c = getComputedStyle(e); return { 字: c.fontSize, 色: c.color }; })).toEqual({ 字: "14px", 色: 墨 });
    expect(await 样(卡.locator('[data-empty="合同金额"]'))).toEqual({ 字: "14px", 色: await 色("--empty-fg") });
    expect(await 色("--empty-fg")).not.toBe(浅);
    // 「阶段 / 进程」两格企业版不显示了（F-项目-19），.proj-where-label 只在有回收日时出现，这里不再量
    // D4 · M7-a 起沟通条目头是一行灰字（谁 · 方式 · 发起 … 时间），时间换成列表那一套（今天 13:13 / 11 月 18 日）
    const 辅 = page.locator(".proj-main .proj-fu-t").first();
    expect(await 样(辅)).toEqual({ 字: "13px", 色: 灰 });
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

// 11-04 用户改了规矩：「尽量所有信息都在一行显示完整」「一行显示不下的用... 但是悬浮要做好，鼠标移上去可以看完整。」
// 所以超长项目名不再折行，改成一行 + 省略号；页面照旧不许横滚
it("10-31 改版 R7（11-04 改一行）：超长项目名、窄容器下字号放大后不横滚，放不下的一行带省略号", async () => {
  const { page, errors } = await open(true, 1024);
  try {
    await page.evaluate(() => (window as unknown as { __over: (x: object) => void }).__over({ name: "超长的项目名字没有空格".repeat(8) }));
    await page.getByText("超长的项目名字没有空格超长").first().waitFor();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const 溢 = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>(".proj-wrap .page-head h1, .proj-wrap .ant-card-head-title")]
      .filter(e => e.scrollWidth > e.clientWidth + 1)
      .filter(e => { const s = getComputedStyle(e); return !(s.textOverflow === "ellipsis" && s.whiteSpace === "nowrap"); })
      .map(e => e.className + " | " + e.innerText.slice(0, 12)));
    expect(溢).toEqual([]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("容器窄于 630（开着 AI 侧栏）：退成一栏，干活的在上", async () => {
  const { page } = await open(true, 1366, 600);
  try {
    const [主, 侧] = await Promise.all([page.locator(".proj-main").boundingBox(), page.locator(".proj-side").boundingBox()]);
    expect(侧!.y).toBeGreaterThan(主!.y + 主!.height - 1);
    expect(Math.abs(侧!.width - 主!.width)).toBeLessThan(2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  } finally { await page.close(); }
});

it("开关关闭：照原来一列摆、960 宽，没有两栏；没有提成卡、没有「记一条沟通」主按钮", async () => {
  const { page, errors } = await open(false);
  try {
    expect(await page.locator(".proj-2col, .proj-wrap").count()).toBe(0);
    expect(await page.locator("#root [style*=\"max-width\"]").first().evaluate(d => getComputedStyle(d).maxWidth)).toBe("960px");
    expect(await page.getByRole("button", { name: "记一条沟通" }).count()).toBe(0);
    expect(await page.getByRole("button", { name: "AI 录入" }).count()).toBe(0);
    expect(await page.getByText("项目来源").count()).toBe(0);
    expect(await page.getByText("提成", { exact: true }).count()).toBe(0);
    expect(await page.locator(".ant-card-head-title").allTextContents()).toEqual(["项目", "交付", "项目组（1）", "进程变更（1）", "沟通"]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it.each([1024, 1280, 1366])("P11 定稿 -2 版 %ipx：项目卡有级别（F-客户-01 起只显示字母不带星）、区域、地址（长地址折行不撑卡）；编辑框里有项目级别、所在地四格、详细地址，不横向溢出", async (w) => {
  const { page, errors } = await open(true, w);
  try {
    const 卡 = page.locator(".proj-side .ant-card").filter({ hasText: "项目来源" }).first();
    const 字 = await 卡.innerText();
    expect(字).not.toMatch(/[★☆]/);
    expect(字).toContain("A 重点");
    expect(字).toMatch(/区域\s*深圳市/);
    // 12-11 T-0251：地址摘要里和区域同名的段去掉，不写成「深圳市 · 广东省 深圳市」
    expect(字).toContain("广东省");
    expect(字).not.toContain("广东省 深圳市");
    expect(await 卡.evaluate(c => c.scrollWidth <= c.clientWidth + 1)).toBe(true);
    // 级别在金额前面
    expect(字.indexOf("级别")).toBeLessThan(字.indexOf("金额"));
    // 企业版「编辑项目」是项目卡标题右边一个小铅笔（U-项目-05），页头不再摆
    expect(await 卡.locator(".ant-card-extra button").evaluateAll(bs => bs.map(b => b.getAttribute("aria-label")))).toEqual(["编辑项目"]);
    await 编辑钮(page).click();
    const 框 = page.locator(".ant-modal-container"); // 这版 antd 的弹框外壳叫 container（没有 .ant-modal-content）
    await 框.getByText("项目级别").waitFor();
    for (const 名 of ["国家/地区", "省", "市", "区县", "详细地址"]) expect(await 框.getByLabel(名, { exact: true }).count()).toBeGreaterThan(0);
    expect(await 框.getByRole("textbox", { name: "详细地址" }).inputValue()).toContain("科技园");
    // 四格每格都在框里、不重叠出框
    const 框盒 = (await 框.boundingBox())!;
    for (const 名 of ["省", "市", "区县"]) {
      const b = (await 框.getByRole("textbox", { name: 名, exact: true }).boundingBox())!;
      expect(b.x).toBeGreaterThanOrEqual(框盒.x);
      expect(b.x + b.width).toBeLessThanOrEqual(框盒.x + 框盒.width);
      expect(b.width).toBeGreaterThanOrEqual(90);
    }
    expect(await 框.evaluate(c => c.scrollWidth <= c.clientWidth + 1)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    // 改成国外：省、区县两格收起来，只留城市
    const 国家 = 框.getByRole("combobox", { name: "国家/地区" });
    await 国家.fill("美国");
    await 框.getByRole("textbox", { name: "省", exact: true }).waitFor({ state: "detached" });
    expect(await 框.getByRole("textbox", { name: "区县", exact: true }).count()).toBe(0);
    expect(await 框.getByRole("textbox", { name: "市", exact: true }).getAttribute("placeholder")).toContain("城市");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

// 10-30 交互方案 P2：1366 及以下项目名单默认收进抽屉（lib/roster.ts 项目名单门槛），三栏从 1367 起
it.each([1367, 1440])("三栏 %ipx：应用导航 | 项目名单 | 详情三个竖条，详情里主区 + 右栏 280；超长项目名、客户名不横向溢出", async (w) => {
  const { page, errors } = await open(true, w, undefined, true);
  try {
    const [导航, 名单, 主, 主区, 侧] = await Promise.all(["nav.rail", ".pane-roster", "main.main", ".proj-main", ".proj-side"].map(s => page.locator(s).boundingBox()));
    expect(Math.round(名单!.width)).toBe(220);
    expect(名单!.x).toBeGreaterThanOrEqual(导航!.x + 导航!.width - 1);
    expect(主!.x).toBeGreaterThanOrEqual(名单!.x + 名单!.width - 1);
    expect(主区!.x).toBeGreaterThan(名单!.x + 名单!.width);
    expect(侧!.x).toBeGreaterThan(主区!.x + 主区!.width);
    // 右栏内容 280；滚动槽 14 伸进页边（14-cust-detail-d），整栏盒子 294
    expect(await page.locator(".proj-side").evaluate((e) => e.clientWidth)).toBe(280);
    expect(Math.round(侧!.width)).toBe(294);
    expect(侧!.x + 侧!.width).toBeLessThanOrEqual(w);
    // 名单顶上：项目 N、表格视图、收起中栏；页签 全部 / 本周要跟；搜索框
    expect(await page.locator(".pane-roster .pane-t").innerText()).toMatch(/项目\s*5/);
    expect(await page.locator(".pane-roster a[aria-label='项目表格']").getAttribute("href")).toBe("/projects");
    expect(await page.locator(".pane-roster").getByRole("button", { name: "隐藏项目列表" }).count()).toBe(1);
    expect(await page.locator(".pane-roster [role=tab]").allInnerTexts()).toEqual(["全部", "本周要跟"]);
    expect(await page.getByRole("textbox", { name: "搜索项目" }).getAttribute("placeholder")).toBe("搜项目名、客户、最近一句");
    // 名单摊开时，详情页头那颗「显示项目列表」不出现（同一个开关不摆两颗）；原来那条 184px 小列表没了
    expect(await page.getByRole("button", { name: "显示项目列表" }).count()).toBe(0);
    expect(await page.locator(".proj-shell, .proj-nav").count()).toBe(0);
    // 不搜时按当前阶段分组，三大阶段的顺序，空的归「未填写」排最后，一个都不少
    expect((await page.locator(".roster-sec").allInnerTexts()).map(t => t.replace("▾", "").replace(/\s+/g, " ").trim())).toEqual(["线索 1", "商机 2", "订单 1", "未填写 1"]);
    expect(await page.locator(".roster-row").count()).toBe(5);
    // 当前项目高亮、点得中；右边写当前进程（有结局写结局）
    const 当前 = page.locator(".roster-row.on");
    expect(await 当前.count()).toBe(1);
    expect(await 当前.getAttribute("href")).toBe("/projects/p1");
    expect(await 当前.locator(".roster-stage").innerText()).toContain("生产备货");
    expect(await page.locator(".roster-row[href='/projects/p3'] .roster-stage").innerText()).toBe("输单");
    const b = (await 当前.boundingBox())!;
    expect(b.x + b.width).toBeLessThanOrEqual(名单!.x + 名单!.width + 1);
    expect(await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest(".roster-row")?.getAttribute("href"), [b.x + b.width / 2, b.y + b.height / 2])).toBe("/projects/p1");
    // 溢出：整页、名单、每一行、详情的两栏、右栏每张卡
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(await 不伸出(page, ".pane-roster, .pane-roster .pane-rows, .roster-row, .roster-m, main.main, .proj-main, .proj-side, .proj-side .ant-card")).toEqual([]);
    // 组头能折叠，折了那组的行收起来，别的组不动
    await page.locator(".roster-sec").filter({ hasText: "商机" }).click();
    expect(await page.locator(".roster-row").count()).toBe(3);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it.each([1024, 1280, 1366])("三栏 %ipx：名单收成抽屉，页头最左边「显示项目列表」打开；抽屉里不横向溢出", async (w) => {
  const { page, errors } = await open(true, w, undefined, true);
  try {
    expect(await page.locator(".pane-roster").count()).toBe(0);
    const 开 = page.getByRole("button", { name: "显示项目列表" });
    expect(await 开.count()).toBe(1);
    // 开关在页头最左边、在正文里点得中
    const [开盒, 主区] = await Promise.all([开.boundingBox(), page.locator(".proj-main").boundingBox()]);
    expect(开盒!.x).toBeLessThanOrEqual(主区!.x + 4);
    expect(await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest("button")?.getAttribute("aria-label"), [开盒!.x + 开盒!.width / 2, 开盒!.y + 开盒!.height / 2])).toBe("显示项目列表");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(await 不伸出(page, "main.main, .proj-main, .proj-side, .proj-side .ant-card")).toEqual([]);
    await 开.click();
    const 抽屉 = page.locator(".pane-drawer .roster-row.on");
    await 抽屉.waitFor();
    expect(await page.locator(".pane-drawer .roster-row").count()).toBe(5);
    expect(await 不伸出(page, ".pane-drawer .pane-rows, .pane-drawer .roster-row, .pane-drawer .roster-m")).toEqual([]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

// 10-31 改版 R3：整页不滚、页头不动，两栏各自滚；只有右栏露滚动条。窄到一栏时那一栏整个滚；手机宽还是整页滚
it.each([1440, 1280, 1024])("三栏 %ipx：整页不滚，主区、右栏各自滚，滚一栏另一栏和页头不动；主区不露滚动条", async (w) => {
  const { page, errors } = await open(true, w, undefined, true);
  try {
    await page.setViewportSize({ width: w, height: 520 });
    const 量 = () => page.evaluate(() => {
      const 主 = document.querySelector(".proj-main") as HTMLElement, 侧 = document.querySelector(".proj-side") as HTMLElement;
      return { 页滚: document.documentElement.scrollHeight - window.innerHeight, 主顶: 主.scrollTop, 侧顶: 侧.scrollTop, 头: document.querySelector(".proj-head")!.getBoundingClientRect().top,
        主溢: 主.scrollHeight - 主.clientHeight, 侧溢: 侧.scrollHeight - 侧.clientHeight, 主底: 主.getBoundingClientRect().bottom, 侧底: 侧.getBoundingClientRect().bottom,
        主条: getComputedStyle(主).scrollbarWidth, 侧条: getComputedStyle(侧).scrollbarWidth, 主滚: getComputedStyle(主).overflowY, 侧滚: getComputedStyle(侧).overflowY };
    });
    const 起 = await 量();
    expect(起.页滚).toBeLessThanOrEqual(0);
    // 右栏写死 scroll：Safari 没有滚动条时不留槽，右边留白会忽宽忽窄
    expect([起.主滚, 起.侧滚]).toEqual(["auto", "scroll"]);
    expect(起.主溢).toBeGreaterThan(0);
    expect(起.侧溢).toBeGreaterThan(0);
    expect(起.主条).toBe("none");
    expect(起.侧条).not.toBe("none");
    // 两栏底边都在窗口里（不被裁、不顶出去）
    expect(起.主底).toBeLessThanOrEqual(520);
    expect(起.侧底).toBeLessThanOrEqual(520);
    await page.locator(".proj-side").evaluate(e => { e.scrollTop = 200; });
    const 滚侧 = await 量();
    expect(滚侧.侧顶).toBeGreaterThan(0);
    expect([滚侧.主顶, 滚侧.头, 滚侧.页滚]).toEqual([0, 起.头, 起.页滚]);
    await page.locator(".proj-main").evaluate(e => { e.scrollTop = 200; });
    const 滚主 = await 量();
    expect(滚主.主顶).toBeGreaterThan(0);
    expect([滚主.侧顶, 滚主.头]).toEqual([滚侧.侧顶, 起.头]);
    // 客户页「跟进」跳过来的落点 #project-follow 还能滚到眼前
    await page.locator(".proj-main").evaluate(e => { e.scrollTop = 0; });
    await page.locator("#project-follow").evaluate(e => { (e.parentElement as HTMLElement).scrollTop = 9999; e.scrollIntoView(); });
    const 落点 = (await page.locator("#project-follow").boundingBox())!;
    expect(落点.y).toBeGreaterThanOrEqual(0);
    expect(落点.y).toBeLessThan(520);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("三栏 800px（退成一栏）：整页不滚，那一栏整个滚、页头不动；390 手机宽还是整页滚", async () => {
  const { page, errors } = await open(true, 800, undefined, true);
  try {
    // UI-16：768–1120 左栏收成 64，800 宽正文不再窄于 630（单栏的容器门槛）；这条测的是单栏态的滚动，用样式把左栏撑回 192 还原当时的正文宽
    await page.addStyleTag({ content: ".shell { --rail-w: 192px; }" });
    await page.setViewportSize({ width: 800, height: 520 });
    const 栏 = await page.evaluate(() => getComputedStyle(document.querySelector(".proj-2col")!).gridTemplateColumns.split(" ").length);
    expect(栏).toBe(1);
    const 头 = (await page.locator(".proj-head").boundingBox())!.y;
    expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeLessThanOrEqual(0);
    await page.locator(".proj-2col").evaluate(e => { e.scrollTop = 300; });
    expect(await page.locator(".proj-2col").evaluate(e => e.scrollTop)).toBeGreaterThan(0);
    expect((await page.locator(".proj-head").boundingBox())!.y).toBe(头);
    await page.setViewportSize({ width: 390, height: 700 });
    expect(await page.evaluate(() => getComputedStyle(document.querySelector(".proj-2col")!).overflowY)).toBe("visible");
    expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeGreaterThan(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

/* 10-31 用户：「现在就是一开始就要往下滑才能看到。我要整个页面本来就有显示。」——真机 shell 带 has-ai-fab，正文底下给浮标让的 88 把两栏顶短。
   详情页不让：两栏铺到窗口底（只留正文原本的 22），滚到底最后一张卡停在浮标上面 */
it.each([1024, 1280, 1366, 1680])("带 AI 浮标 %ipx：两栏铺到窗口底，整页、横向都不滚；滚到底最后一张卡在浮标上面", async (w) => {
  const { page, errors } = await open(true, w, undefined, true, true);
  try {
    await page.setViewportSize({ width: w, height: 760 });
    const 起 = await page.evaluate(() => ({ 页滚: document.documentElement.scrollHeight - window.innerHeight, 横滚: document.documentElement.scrollWidth - window.innerWidth,
      主底: document.querySelector(".proj-main")!.getBoundingClientRect().bottom, 侧底: document.querySelector(".proj-side")!.getBoundingClientRect().bottom }));
    expect(起.页滚).toBeLessThanOrEqual(0);
    expect(起.横滚).toBeLessThanOrEqual(0);
    expect(起.主底).toBeGreaterThanOrEqual(760 - 24);
    expect(起.侧底).toBeGreaterThanOrEqual(760 - 24);
    for (const s of [".proj-main", ".proj-side"]) {
      const 留 = await page.locator(s).evaluate(e => { e.scrollTop = e.scrollHeight; return e.getBoundingClientRect().bottom - e.lastElementChild!.getBoundingClientRect().bottom; });
      expect(留, s).toBeGreaterThanOrEqual(60);
    }
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

for (const 宽 of [1280, 390]) {
  it(`节点卡「更多」退回上一步（${宽}）：确认框写明退到哪，确定后走改项目节点；没给可退到就不摆`, async () => {
    const { page } = await 覆盖(宽, { 可退到: "上一个节点甲" });
    try {
      const 更多 = page.locator(".proj-stage-acts").getByRole("button", { name: "更多进程操作" });
      await 更多.click();
      await page.getByRole("menuitem", { name: /退回上一步/ }).click();
      const 框 = page.getByRole("dialog").filter({ hasText: "退回「上一个节点甲」？" });
      await 框.waitFor();
      expect(await 改节点记录(page)).toBe("[]");
      await 框.getByRole("button", { name: /^退\s*回$/ }).click();
      await expect.poll(() => 改节点记录(page)).toContain("上一个节点甲");
    } finally { await page.close(); }
    const 无 = await 覆盖(宽, {});
    try {
      await 无.page.locator(".proj-stage-acts").getByRole("button", { name: "更多进程操作" }).click();
      await 无.page.getByRole("menuitem").first().waitFor();
      expect(await 无.page.getByRole("menuitem", { name: /退回上一步/ }).count()).toBe(0);
    } finally { await 无.page.close(); }
  });
}

it("订单停在「签订合同」终止后：改回进程第一项是「签订合同」；正常单不多这一项（T-1375）", async () => {
  const { page } = await open(true);
  try {
    const 项 = async (node: string) => {
      await page.evaluate((n) => (window as unknown as { __over: (x: object) => void }).__over({ node: n, result: "异常状态" }), node);
      await page.getByRole("button", { name: "改回进程" }).click();
      await page.getByRole("menuitem").first().waitFor();
      return page.getByRole("menuitem").allInnerTexts();
    };
    const 正常 = await 项("生产备货");
    expect(正常.join()).not.toContain("签订合同");
    await page.keyboard.press("Escape");
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    const 停 = await 项("签订合同");
    expect(停[0]).toContain("签订合同");
    expect(停.length).toBe(正常.length + 1);
    await page.getByRole("menuitem").first().click();
    const 确认 = page.getByRole("dialog").getByRole("button", { name: /确\s*定|改\s*回|确\s*认/ });
    if (await 确认.count()) await 确认.first().click();
    await expect.poll(() => 改节点记录(page)).toContain("签订合同");
  } finally { await page.close(); }
});

it("改回进程框：改成了才关；被拒、断网、确认清约定金额点取消都留着，原因写在框里（T-1512）", async () => {
  const { page } = await open(true);
  try {
    const 框 = page.getByRole("dialog").filter({ hasText: "改到别的进程或结局" });
    const 设 = (回: string, 预检?: object) => page.evaluate(([v, y]) => {
      const w = window as unknown as { __改节点回?: unknown; __预检回?: unknown };
      w.__改节点回 = v === "断网" ? { then: (_: unknown, no: (e: Error) => void) => no(new TypeError("Failed to fetch")) } : v === "拒" ? { ok: false, error: "服务端说不行" } : { ok: true };
      w.__预检回 = y;
    }, [回, 预检] as const);
    await page.evaluate(() => (window as unknown as { __over: (x: object) => void }).__over({ node: "生产备货", result: "异常状态" }));
    await page.getByRole("button", { name: "改回进程" }).click();
    await 设("拒");
    await 框.getByRole("menuitem").first().click();
    await 框.getByRole("alert").filter({ hasText: "服务端说不行" }).waitFor();
    await 设("断网");
    await 框.getByRole("menuitem").first().click();
    await 框.getByRole("alert").filter({ hasText: "没连上网" }).waitFor();
    await 设("成", { ok: true, 还差: [], 清取消金额: true });
    await 框.getByRole("menuitem").first().click();
    const 问 = page.getByRole("dialog").filter({ hasText: "会清掉" });
    await 问.getByRole("button", { name: /取\s*消/ }).click();
    await 问.waitFor({ state: "hidden" });
    expect(await 框.isVisible()).toBe(true);
    await 框.getByRole("menuitem").first().click();
    await 问.getByRole("button", { name: /确\s*定/ }).click();
    await 框.waitFor({ state: "hidden" });
  } finally { await page.close(); }
});

/** 「将来的某一天」：以当下为基准加一年，不写死日历日期 */
const 将来日 = () => 北京日期(365);

// 9f（X-78）：线索验证中不参与超时回收，回收日那格写「验证中，不回收」，不写日期
it("验证中的线索：回收日写「验证中，不回收」；不在验证中照写日期", async () => {
  const 将来 = 将来日();
  const { page, errors } = await 覆盖(1280, { 回收日: 将来, 验证不收: true });
  try {
    expect(await page.getByTestId("proj-recycle-verifying").innerText()).toBe("验证中，不回收");
    expect(await page.locator(".proj-where-label").count()).toBe(1);
    expect(await page.locator(".proj-where-label").locator("..").innerText()).not.toContain("回公海");
    await page.evaluate(v => (window as unknown as { __over: (x: unknown) => void }).__over(v), { 回收日: 将来 });
    await page.locator(".proj-where-label").waitFor();
    expect(await page.getByTestId("proj-recycle-verifying").count()).toBe(0);
    expect(await page.locator(".proj-where-label").locator("..").innerText()).toContain("回公海");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

// 11-02 项目详情标清项目负责人、项目创建人：页头写各一次，负责人空着写「暂无」；项目卡不再摆一遍
it.each<[string, Record<string, unknown>, string]>([
  ["两个不同的人", { ownerName: "负责人乙", creatorName: "创建人丙" }, "项目负责人：负责人乙 · 项目创建人：创建人丙 · 创建于 "],
  ["负责人空着", { ownerId: "", ownerName: "", creatorName: "创建人丙" }, "项目负责人：— · 项目创建人：创建人丙 · 创建于 "],
  ["创建人是停用占位账号，照实写", { ownerName: "负责人乙", creatorName: "（无负责人）" }, "项目负责人：负责人乙 · 项目创建人：（无负责人） · 创建于 "],
  ["公海里，系统收回：ownerName 是原负责人，不算负责人", { pooled: true, ownerId: "", ownerName: "负责人乙", creatorName: "创建人丙", 进公海: { 方式: "超时", 谁: "系统" } }, "项目负责人：—（在公海里，原负责人 负责人乙 · 超时没跟进，系统自动收回） · 项目创建人：创建人丙 · 创建于 "],
  ["公海里，查不到原负责人", { pooled: true, ownerId: "", ownerName: "", creatorName: "创建人丙" }, "项目负责人：—（在公海里） · 项目创建人：创建人丙 · 创建于 "],
])("页头标清项目负责人、项目创建人：%s", async (_, x, 开头) => {
  const { page, errors } = await 覆盖(1280, x);
  try {
    expect(await page.locator(".proj-head .page-head p").innerText()).toContain(开头);
    // 项目卡只剩「历史」，负责人不写第二遍；空的也不写「没人」
    expect(await page.getByText("负责人", { exact: true }).count()).toBe(0);
    expect(await page.locator(".proj-main").innerText()).not.toContain("没人");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

// 11-20 c2 实操：管理员看别人退回公海的项目，提示条写「是你放回去的」——原来领不了又没给原因的一律这么说。只对真放回的那位说
it.each<[string, Record<string, unknown>, string]>([
  ["别人放回、我的账号领不了（如系统管理员没设业务角色）", { 放回的是我: false, 进公海: { 方式: "手动", 谁: "销售乙" } }, "你的账号不能领公海项目，请找销售或销售管理领取"],
  ["没给放回的是我（老数据）当不是", { 进公海: { 方式: "手动", 谁: "销售乙" } }, "你的账号不能领公海项目，请找销售或销售管理领取"],
  ["真是我放回的", { 放回的是我: true, 进公海: { 方式: "手动", 谁: "组长甲" } }, "是你退回去的，等同事领取"],
  ["我是原负责人、领不回", { 领取不给: "还在冷却期，原负责人暂时不能领回", 放回的是我: true }, "你是原负责人，还在冷却期，原负责人暂时不能领回，等同事领取"],
  ["已结束的项目：照原因说，不说「你是原负责人」", { 领取不给: "这个项目已经结束（输单），不能单独领取", 放回的是我: false }, "这个项目已经结束（输单），不能单独领取"],
  ["能领", { 能领取: true }, "领取了你就是负责人，可以接着推进程"],
])("公海提示条按实际情况说：%s", async (_, x, 话) => {
  const { page, errors } = await 覆盖(1280, { pooled: true, ownerId: "", ownerName: "销售乙", 能领取: false, 领取不给: null, ...x });
  try {
    const 条 = page.locator(".ant-alert").filter({ hasText: "这个项目在线索公海里" });
    expect((await 条.locator(".ant-alert-description").innerText()).trim()).toBe(话);
    if (!x.放回的是我) expect(await 条.innerText()).not.toMatch(/你[放退]回/);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it.each([1024, 1280, 1366])("%ipx：超长负责人、创建人名字在页头折行，不横向伸出，也不压住按钮", async (宽) => {
  const 长名 = "超长名字" + "Y".repeat(300); // 这里没有外壳，页头有整屏宽：90 个不够宽，去掉折行规则也量不出来
  const { page, errors } = await 覆盖(宽, { ownerName: 长名, creatorName: 长名 + "丙" });
  try {
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(await 不伸出(page, ".proj-head .page-head p")).toEqual([]);
    const 行 = page.locator(".proj-head .page-head p");
    expect(await 行.innerText()).toContain(长名 + "丙");
    const 框 = (await 行.boundingBox())!;
    expect(框.x + 框.width).toBeLessThanOrEqual(宽);
    expect(await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest("p")?.textContent?.startsWith("项目负责人：") ?? false, [框.x + 框.width / 2, 框.y + 框.height / 2])).toBe(true);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

for (const 宽 of [1280, 1024]) {
  it(`${宽}px：每条沟通有「…」，修改 / 删除菜单不出屏；修改弹窗带上原内容；删除先在这条下面出确认条（dt.talkdel）`, async () => {
    const { page, errors } = await 覆盖(宽, { 可改沟通: true, 可删沟通: true, followUps: [{ id: "f1", type: "PHONE", content: "沟通内容" + "X".repeat(90), occurredAt: "2026-10-03T00:00:00.000Z", who: "组长甲", node: "生产备货", code: "FUL0001", 提醒: null, 版本: "2026-10-03T00:00:00.000Z" }] });
    try {
      const 点 = page.getByRole("button", { name: "这条沟通的更多操作" });
      expect(await 点.count()).toBe(1);
      expect(await 不伸出(page, ".proj-main")).toEqual([]);
      await 点.click();
      const 菜单 = page.locator(".ant-dropdown:not(.ant-dropdown-hidden) .ant-dropdown-menu");
      await 菜单.waitFor();
      expect((await 菜单.locator(".ant-dropdown-menu-item").allInnerTexts()).map(t => t.trim())).toEqual(["新建卡点", "修改", "删除"]);
      const 盒 = (await 菜单.boundingBox())!;
      expect(盒.x).toBeGreaterThanOrEqual(0);
      expect(盒.x + 盒.width).toBeLessThanOrEqual(宽);
      await 菜单.getByText("修改").click();
      const 窗 = page.getByRole("dialog").filter({ hasText: "修改这条沟通" });
      await 窗.waitFor();
      expect(await 窗.getByRole("textbox").last().inputValue()).toContain("沟通内容");
      await 窗.getByRole("button", { name: "取 消" }).or(窗.getByRole("button", { name: "取消" })).first().click();
      await 窗.waitFor({ state: "hidden" });
      await 点.click();
      await page.locator(".ant-dropdown:not(.ant-dropdown-hidden) .ant-dropdown-menu").getByText("删除").click();
      // 原型 dt.talkdel：确认条长在这一条下面，写清进回收站 30 天、谁能恢复（和回收站权限口径一致）
      const 问 = page.getByRole("group", { name: "确认删除这条沟通" });
      await 问.waitFor();
      expect(await 问.innerText()).toContain("删了进回收站 30 天");
      expect(await 问.innerText()).toContain("系统管理员或回收站副手能恢复");
      const 问盒 = (await 问.boundingBox())!;
      const 行盒 = (await page.locator("#follow-f1").boundingBox())!;
      expect(问盒.y).toBeGreaterThanOrEqual(行盒.y);
      expect(问盒.y + 问盒.height).toBeLessThanOrEqual(行盒.y + 行盒.height + 1);
      expect(问盒.x + 问盒.width).toBeLessThanOrEqual(宽);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      // 「取消」先拿焦点（#402 复审：多按一下回车不误删）；取消 = 收起、没删
      expect(await 问.getByRole("button", { name: /取\s*消/ }).evaluate((b) => b === document.activeElement)).toBe(true);
      await 问.getByRole("button", { name: /取\s*消/ }).click();
      await 问.waitFor({ state: "hidden" });
      expect(await page.evaluate(() => (Reflect.get(window, "__删沟通") as unknown[] | undefined)?.length ?? 0)).toBe(0);
      // 再点删除 → Esc 也收起
      await 点.click();
      await page.locator(".ant-dropdown:not(.ant-dropdown-hidden) .ant-dropdown-menu").getByText("删除").click();
      await 问.waitFor();
      await page.keyboard.press("Escape");
      await 问.waitFor({ state: "hidden" });
      // 确认删除：调一次删项目沟通，条收起、这一条原地收走（不弹顶部提示）
      await 点.click();
      await page.locator(".ant-dropdown:not(.ant-dropdown-hidden) .ant-dropdown-menu").getByText("删除").click();
      await 问.getByRole("button", { name: "确认删除" }).click();
      await page.waitForFunction(() => ((Reflect.get(window, "__删沟通") as unknown[] | undefined)?.length ?? 0) === 1);
      expect(await page.evaluate(() => (Reflect.get(window, "__删沟通") as unknown[][])[0][1])).toBe("f1");
      await 问.waitFor({ state: "hidden" });
      expect(await page.locator("#follow-f1").getAttribute("class")).toContain("pd-follow-leave");
      expect(await page.locator(".ant-message-notice").count()).toBe(0);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
}
const 菜单项 = async (page: import("playwright").Page, n: number) => {
  await page.getByRole("button", { name: "这条沟通的更多操作" }).nth(n).click();
  const 菜单 = page.locator(".ant-dropdown:not(.ant-dropdown-hidden) .ant-dropdown-menu");
  await 菜单.waitFor();
  const 项 = (await 菜单.locator(".ant-dropdown-menu-item").allInnerTexts()).map(t => t.trim());
  await page.keyboard.press("Escape");
  await 菜单.waitFor({ state: "hidden" });
  return 项;
};
for (const 宽 of [1024, 1280, 1366]) {
  it(`${宽}px：本人 30 分钟内的那条「…」里有「修改（HH:mm 前可改）」，过了时限的没有；「已修改」小字、超长内容不横滚`, async () => {
    const 到 = Date.now() + 10 * 60_000;
    const { page, errors } = await 覆盖(宽, { 可改沟通: false, 可删沟通: false, followUps: [本人行("f1", 到, { 已修改: true }), 本人行("f2", Date.now() - 60_000)] });
    try {
      const 时 = new Date(到);
      const 写法 = `修改（${String(时.getHours()).padStart(2, "0")}:${String(时.getMinutes()).padStart(2, "0")} 前可改）`;
      await page.waitForFunction(() => document.querySelectorAll("[data-testid=follow-edited]").length === 1);
      expect(await 菜单项(page, 0)).toEqual(["新建卡点", 写法]);
      expect(await 菜单项(page, 1)).toEqual(["新建卡点"]);
      expect(await page.locator("#follow-f1").getByTestId("follow-edited").innerText()).toBe("已修改");
      expect(await page.locator("#follow-f2").getByTestId("follow-edited").count()).toBe(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      expect(await 不伸出(page, ".proj-main")).toEqual([]);
      const 小字 = (await page.locator("#follow-f1").getByTestId("follow-edited").boundingBox())!;
      expect(小字.x + 小字.width).toBeLessThanOrEqual(宽);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
}

it("本人限时改：到点「修改」自己收起；修改框带下一步两格（最近一条），交上去带下一步", async () => {
  const 将来 = 将来日();
  const 快到 = Date.now() + 6000;
  const { page, errors } = await 覆盖(1280, { 可改沟通: false, 可删沟通: false, 要下一步: true, followUps: [本人行("f1", Date.now() + 10 * 60_000, { content: "短内容", 下一步: { 文字: "周五前发报价单", 时间: 将来 } }), 本人行("f2", 快到, { content: "快到点的" })] });
  try {
    await page.waitForFunction(() => document.querySelectorAll("[aria-label=这条沟通的更多操作]").length === 2);
    expect((await 菜单项(page, 1)).some(t => t.startsWith("修改（"))).toBe(true);
    // 到点不用刷新，「修改」自己收起
    await page.waitForTimeout(Math.max(0, 快到 - Date.now()) + 700);
    expect(await 菜单项(page, 1)).toEqual(["新建卡点"]);
    await page.getByRole("button", { name: "这条沟通的更多操作" }).first().click();
    await page.locator(".ant-dropdown:not(.ant-dropdown-hidden) .ant-dropdown-menu").getByText(/^修改（/).click();
    const 窗 = page.getByRole("dialog").filter({ hasText: "修改这条沟通" });
    await 窗.waitFor();
    expect(await 窗.getByLabel("下一步计划").inputValue()).toBe("周五前发报价单");
    expect(await 窗.innerText()).toContain("改了会同步到项目上的下一步");
    expect(await 窗.getByLabel("下一步时间").inputValue()).toBe(`${将来} 08:30`); // F-062：回显带钟点，老日期 = 08:30
    await 窗.getByLabel("下一步计划").fill("改成周四打电话");
    await 窗.getByRole("button", { name: /保\s*存/ }).click();
    await page.waitForFunction(() => ((Reflect.get(window, "__改沟通") as unknown[] | undefined)?.length ?? 0) === 1);
    const 交 = await page.evaluate(() => (Reflect.get(window, "__改沟通") as unknown[][])[0]);
    expect(交[1]).toBe("f1");
    expect(交[2]).toMatchObject({ content: "短内容", 下一步: "改成周四打电话", 下一步时间: 将来 });
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("本人限时改：不是最近一条（没给下一步）的修改框不出下一步两格，交上去也不带", async () => {
  const { page, errors } = await 覆盖(1280, { 可改沟通: false, 可删沟通: false, followUps: [本人行("f1", Date.now() + 10 * 60_000, { content: "老一条" })] });
  try {
    await page.waitForFunction(() => !!document.querySelector("[aria-label=这条沟通的更多操作]"));
    await page.getByRole("button", { name: "这条沟通的更多操作" }).first().click();
    await page.locator(".ant-dropdown:not(.ant-dropdown-hidden) .ant-dropdown-menu").getByText(/^修改（/).click();
    const 窗 = page.getByRole("dialog").filter({ hasText: "修改这条沟通" });
    await 窗.waitFor();
    expect(await 窗.getByLabel("下一步计划").count()).toBe(0);
    await 窗.getByRole("button", { name: /保\s*存/ }).click();
    await page.waitForFunction(() => ((Reflect.get(window, "__改沟通") as unknown[] | undefined)?.length ?? 0) === 1);
    expect(await page.evaluate(() => (Reflect.get(window, "__改沟通") as unknown[][])[0][2])).not.toHaveProperty("下一步");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("本人限时改（审核中-1 / 低-2）：下一步两格人没动就不交下一步、不逼填时间；沟通时间没动原样交回 ISO（带秒不截）", async () => {
  const { page, errors } = await 覆盖(1280, { 可改沟通: false, 可删沟通: false, 要下一步: true, followUps: [本人行("f1", Date.now() + 10 * 60_000, { content: "短内容", occurredAt: "2026-10-03T00:00:42.000Z", 下一步: { 文字: "周五前发报价单", 时间: null } })] });
  try {
    await page.waitForFunction(() => !!document.querySelector("[aria-label=这条沟通的更多操作]"));
    await page.getByRole("button", { name: "这条沟通的更多操作" }).first().click();
    await page.locator(".ant-dropdown:not(.ant-dropdown-hidden) .ant-dropdown-menu").getByText(/^修改（/).click();
    const 窗 = page.getByRole("dialog").filter({ hasText: "修改这条沟通" });
    await 窗.waitFor();
    expect(await 窗.getByLabel("下一步计划").inputValue()).toBe("周五前发报价单");
    await 窗.getByLabel("沟通内容").fill("只改内容");
    // 下一步时间空着、要下一步开着：人没动下一步，照样能存
    expect(await 窗.getByRole("button", { name: /保\s*存/ }).isDisabled()).toBe(false);
    await 窗.getByRole("button", { name: /保\s*存/ }).click();
    await page.waitForFunction(() => ((Reflect.get(window, "__改沟通") as unknown[] | undefined)?.length ?? 0) === 1);
    const 交 = await page.evaluate(() => (Reflect.get(window, "__改沟通") as unknown[][])[0][2] as Record<string, unknown>);
    expect(交).not.toHaveProperty("下一步");
    expect(交).not.toHaveProperty("下一步时间");
    expect(交).toMatchObject({ content: "只改内容", occurredAt: "2026-10-03T00:00:42.000Z" });
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("设计语言 E1（D03）：修改这条沟通——保存一直能点，清空内容 / 下一步再点，各格下面报红、焦点到第一处，不交；* 在标签前", async () => {
  const { page, errors } = await 覆盖(1280, { 可改沟通: false, 可删沟通: false, 要下一步: true, followUps: [本人行("f1", Date.now() + 10 * 60_000, { content: "短内容", occurredAt: "2026-10-03T00:00:42.000Z", 下一步: { 文字: "周五前发报价单", 时间: null } })] });
  try {
    await page.waitForFunction(() => !!document.querySelector("[aria-label=这条沟通的更多操作]"));
    await page.getByRole("button", { name: "这条沟通的更多操作" }).first().click();
    await page.locator(".ant-dropdown:not(.ant-dropdown-hidden) .ant-dropdown-menu").getByText(/^修改（/).click();
    const 窗 = page.getByRole("dialog").filter({ hasText: "修改这条沟通" });
    await 窗.waitFor();
    expect(await 窗.locator(".fm-label:has(.fm-req)").allInnerTexts()).toEqual(["*沟通方式", "*沟通内容", "*下一步计划", "*下一步时间"]);
    await 窗.getByLabel("沟通内容").fill("");
    await 窗.getByLabel("下一步计划").fill("");
    const 存 = 窗.getByRole("button", { name: /保\s*存/ });
    expect(await 存.isDisabled()).toBe(false);
    await 存.click();
    expect(await 窗.locator(".fm-err").allInnerTexts()).toEqual(["请填写这次沟通的内容", "请写下一步计划", "请填下一步时间"]);
    await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute("aria-label"))).toBe("沟通内容");
    expect(await page.evaluate(() => (Reflect.get(window, "__改沟通") as unknown[] | undefined)?.length ?? 0)).toBe(0);
    // 填上一格，那格红字当场消失
    await 窗.getByLabel("沟通内容").fill("补上内容");
    expect(await 窗.locator(".fm-err").allInnerTexts()).toEqual(["请写下一步计划", "请填下一步时间"]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("本人限时改（低-1）：按服务器钟算——本机钟快了 20 分钟，服务器说还能改就照样出「修改」", async () => {
  const 服务器 = Date.now() - 20 * 60_000;
  const { page, errors } = await 覆盖(1280, { 可改沟通: false, 可删沟通: false, 服务器现在: new Date(服务器).toISOString(), followUps: [本人行("f1", 服务器 + 10 * 60_000)] });
  try {
    await page.waitForFunction(() => !!document.querySelector("[aria-label=这条沟通的更多操作]"));
    await page.waitForTimeout(300);
    expect((await 菜单项(page, 0)).some(t => t.startsWith("修改（"))).toBe(true);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("本人限时改（低-1）：弹窗开着到点，框里说一句、草稿清掉、保存灰掉", async () => {
  const 快到 = Date.now() + 5000;
  const { page, errors } = await 覆盖(1280, { 可改沟通: false, 可删沟通: false, followUps: [本人行("f1", 快到, { content: "快到点的" })] });
  try {
    await page.waitForFunction(() => !!document.querySelector("[aria-label=这条沟通的更多操作]"));
    await page.getByRole("button", { name: "这条沟通的更多操作" }).first().click();
    await page.locator(".ant-dropdown:not(.ant-dropdown-hidden) .ant-dropdown-menu").getByText(/^修改（/).click();
    const 窗 = page.getByRole("dialog").filter({ hasText: "修改这条沟通" });
    await 窗.waitFor();
    await 窗.getByLabel("沟通内容").fill("打了一半的字");
    await page.waitForTimeout(Math.max(0, 快到 - Date.now()) + 800);
    expect(await 窗.innerText()).toContain("已经超过提交后 30 分钟，这条不能再改了");
    expect(await 窗.getByRole("button", { name: /保\s*存/ }).isDisabled()).toBe(true);
    expect(await page.evaluate(() => Object.keys(localStorage).filter(k => k.includes("改项目沟通:f1")).length)).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
