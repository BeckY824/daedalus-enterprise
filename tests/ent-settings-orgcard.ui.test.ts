/**
 * 设置 · 组织规则原卡的开关与起算时刻行（原为「开关总览」的用例；12-07 单 2b 起「开关总览」一栏删除，
 * 开关只在各自的原卡上拨，搜设置时用「开关」筛选找）：
 *   - 原卡「主动放弃」在线索分配关着时关着的打不开、开着的能关（OrgTab）
 *   - 起算时刻只读行：组织规则「超时自动转」下方只有起算超时一行；存坏 / 历史起算将来 / 关着的提示
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { chromium, type Browser } from "playwright";
import { 打包, 开页, 调用们 } from "./settings-ui-kit";
import { 北京日期 } from "./helpers/beijing-date";

let browser: Browser, 组织包: string;
beforeAll(async () => {
  组织包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import OrgTab from '@/app/(app)/settings/OrgTab';
    window.__act=(n)=>n==='通讯录概况'||n==='飞书表概况'?{ok:false,error:'不测'}:n==='设豁免次数'&&window.__豁免回?window.__豁免回:n==='设免打扰时段'&&window.__免扰回?window.__免扰回:{ok:true};
    window.__render=(x)=>createRoot(document.getElementById('root')).render(<App><OrgTab value={{
      部门:[],成员:[],能改:true,是老板:true,线索不设配额:null,
      起算时刻:x.起算,规则开着:{按组织看客户:false,线索分配:false,字段权限:false,市场复核:true,超时自动转:x.超时开!==false,主动放弃:x.放弃},豁免:x.豁免,免打扰时段:x.时段,字段权限:{},字段权限挡:null,改权限:{},线索分配:null}}/></App>);`);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

/** 起算时刻样例（北京时间字符串，只是显示用的固定输入） */
// 按现在往前推算出的显示串（不写死日历日期）：组件只原样显示这串
const 北京串 = (天前: number, 时分: string) => `${北京日期(-天前)} ${时分}（北京）`;
const 起算 = { 超时转: 北京串(9, "00:30"), 历史起算: null, 验证时限: 北京串(8, "09:05"), 存坏: [] as string[] };

it("原卡「主动放弃」：线索分配关着时关着的打不开、开着的能关", async () => {
  for (const 放弃 of [false, true]) {
    const { page } = await 开页(browser, 组织包, { 放弃 });
    try {
      const 开关 = page.getByTestId("org-rule-lead-giveup");
      await 开关.waitFor();
      expect(await 开关.isDisabled()).toBe(!放弃);
      expect(await page.getByTestId("org-rules").innerText()).toContain("先打开「线索分配和配额」才起作用");
    } finally { await page.close(); }
  }
});

it("起算时刻只读行（#5）：组织规则原卡「超时自动转」下方只有起算超时一行（历史起算由可改的 HistoryFromRow 负责）；没给起算时刻（别的身份）不出", async () => {
  for (const 宽 of [390, 1280]) {
    const { page } = await 开页(browser, 组织包, { 放弃: false, 起算 }, 宽);
    try {
      const 行 = page.locator("[data-testid^=since-]");
      expect(await 行.allInnerTexts()).toEqual([`从这个时刻起算超时：${起算.超时转}`]);
      expect(await page.evaluate(() => [...document.querySelectorAll(".since-line")].every((e) => e.getBoundingClientRect().right <= window.innerWidth + 0.5 && getComputedStyle(e).whiteSpace === "nowrap"))).toBe(true);
    } finally { await page.close(); }
  }
  const { page } = await 开页(browser, 组织包, { 放弃: false, 起算: undefined });
  try { expect(await page.locator("[data-testid^=since-]").count()).toBe(0); } finally { await page.close(); }
});

it("起算时刻只读行（#5 r2）：存坏了写「读不出」、历史起算将来带（未到）、超时自动转关着加一句；开着没有", async () => {
  const 坏 = { 超时转: null, 历史起算: `${北京日期(365)} 08:00（北京）（未到）`, 验证时限: null, 存坏: ["超时转", "验证时限"] };
  for (const 宽 of [390, 1280]) {
    const { page } = await 开页(browser, 组织包, { 放弃: false, 起算: 坏, 超时开: false }, 宽);
    try {
      expect(await page.locator("[data-testid^=since-]").allInnerTexts()).toEqual([
        "从这个时刻起算超时：存的值读不出，请联系我们", "关着不计时，再打开会重记超时起算时刻"]);
      // 类名理顺：不再叠 org-rule-say，间距由 .org-rule > .since-line 统一，单行省略号生效
      expect(await page.evaluate(() => [...document.querySelectorAll(".since-line")].every((e) => !e.classList.contains("org-rule-say") && getComputedStyle(e).whiteSpace === "nowrap" && getComputedStyle(e).marginTop === "0px"))).toBe(true);
    } finally { await page.close(); }
  }
  const { page } = await 开页(browser, 组织包, { 放弃: false, 起算: 坏, 超时开: true });
  try { expect(await page.getByTestId("since-off").count()).toBe(0); } finally { await page.close(); }
});

it("每人每月豁免次数：填超出 1–10、小数、空着（离开或回车）都提示并还原原值、不保存；填对了才存；没存成也还原", async () => {
  const { page } = await 开页(browser, 组织包, { 放弃: true, 豁免: { 可用: true, 次数: 3 } });
  try {
    const 框 = page.getByRole("spinbutton", { name: "每人每月豁免次数" });
    const 存过 = async () => (await 调用们(page)).filter(([n]) => n === "设豁免次数").map(([, a]) => a);
    for (const 填 of ["15", "0", "1.5", ""]) for (const 回车 of [false, true]) {
      await 框.fill(填);
      if (回车) await 框.press("Enter");
      await 框.blur();
      await expect.poll(() => 框.inputValue(), { message: `填「${填}」` }).toBe("3");
      expect(await page.getByText("每人每月次数填 1 到 10 的整数").count(), `填「${填}」`).toBeGreaterThan(0);
      expect(await 存过()).toEqual([]);
    }
    await page.evaluate(() => { (window as unknown as { __豁免回: unknown }).__豁免回 = { ok: false, error: "刚被别人改过了，刷新看看再改" }; });
    await 框.fill("5"); await 框.blur();
    await page.getByText("刚被别人改过了").first().waitFor();
    await expect.poll(() => 框.inputValue()).toBe("3");
    await page.evaluate(() => { (window as unknown as { __豁免回: unknown }).__豁免回 = null; });
    await 框.fill("4"); await 框.blur();
    await expect.poll(存过).toEqual([[5, 3], [4, 3]]);
    expect(await 框.inputValue()).toBe("4");
  } finally { await page.close(); }
});

it("免打扰时段（T-0469）：没改不能存；起止相同就地说明、不能存；改好了带着原值存，服务端的提示照显示；说明里的钟点照现在设的写；390 宽不顶出", async () => {
  for (const 宽 of [390, 1280]) {
    const { page } = await 开页(browser, 组织包, { 放弃: false, 时段: { 起: 23, 止: 7 } }, 宽);
    try {
      const 块 = page.getByTestId("org-quiet-hours");
      const 选 = async (名: string, 值: string) => {
        await 块.getByRole("combobox", { name: 名 }).click();
        // 虚拟列表开着时会滚动重画，点选项会点空：用键盘走到那一项再回车
        const 亮 = page.locator(".ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option-active");
        // 展开动画走完（类名里没有 ant-slide-up）、列表滚到位了再按键
        await page.waitForFunction(() => { const d = document.querySelector(".ant-select-dropdown:not(.ant-select-dropdown-hidden)"); return !!d && !/ant-slide-up/.test(d.className) && !!d.querySelector(".ant-select-item-option-active"); });
        for (let i = 0; i < 50 && (await 亮.getAttribute("title")) !== 值; i++) await page.keyboard.press("ArrowDown");
        expect(await 亮.getAttribute("title")).toBe(值);
        await page.keyboard.press("Enter");
        await page.waitForFunction(() => !document.querySelector(".ant-select-dropdown:not(.ant-select-dropdown-hidden)")); // 等收起动画完，下一次别点到这一层
      };
      const 保存 = 块.getByRole("button", { name: /保\s*存/ });
      expect(await 保存.isDisabled()).toBe(true);
      const 灰因 = () => 保存.locator("xpath=ancestor::*[contains(@class,'why-off')]").getAttribute("aria-description");
      expect(await 灰因()).toBe("还没改动，改了才能保存"); // T-0843：灰着要说为什么
      expect(await page.getByTestId("org-rules").innerText()).toContain("北京时间 23:00–07:00：07:00 先提醒一次、07:30");
      expect(await page.evaluate(() => document.querySelector(".quiet-hours-row")!.getBoundingClientRect().right <= window.innerWidth)).toBe(true);
      await 选("免打扰开始", "07:00");
      await 块.getByRole("alert").waitFor();
      expect(await 块.getByRole("alert").innerText()).toContain("不能相同");
      expect(await 保存.isDisabled()).toBe(true);
      expect(await 灰因()).toBe(await 块.getByRole("alert").innerText());
      await 选("免打扰开始", "21:30");
      expect(await 灰因()).toBeNull();
      expect(await 块.getByTestId("quiet-late").count()).toBe(0);
      await 选("免打扰结束", "09:30");
      expect(await 块.getByTestId("quiet-late").innerText()).toBe("早间提醒和「即将回收」预告也会推到 09:30 才发；到期提醒和项目下一步提醒不跟着推迟");
      await 选("免打扰结束", "07:00");
      expect(await 块.getByTestId("quiet-late").count()).toBe(0);
      await page.evaluate(() => { (window as unknown as { __免扰回: unknown }).__免扰回 = { ok: true, 提示: "刚才别人已把免打扰改成 22:30–08:00" }; });
      await 保存.click();
      await page.getByText("刚才别人已把免打扰改成").first().waitFor();
      expect((await 调用们(page)).filter(([n]) => n === "设免打扰时段").map(([, a]) => a)).toEqual([[{ 起: 21.5, 止: 7 }, { 起: 23, 止: 7 }]]);
    } finally { await page.close(); }
  }
});
