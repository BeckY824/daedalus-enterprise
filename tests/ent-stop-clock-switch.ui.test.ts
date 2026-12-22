/**
 * T-0701 设置 · 功能开关卡里的「按人停表」总开关和它的子开关「接收日历」（真浏览器渲 OrgTab，动作用桩）：
 *   - 总开关关着：接收日历打不开，旁边写「先打开「按人停表」才起作用」，点它不调动作
 *   - 打开总开关先弹后果框，写明「在途计时从此刻起按各人设置算，之前已走的分钟保留」；取消不调、确认才调 设停表总开关(true)
 *   - 总开关开着：接收日历能点开、不再有提示
 *   - 关掉总开关也先说后果（影响全员的计时）；接收日历库里开着、总开关关着：标「现在开着不起作用」、能关
 *   - 不能改的身份（能改 = false）：两个开关都灰
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { chromium, type Browser, type Page } from "playwright";
import { 打包, 开页, 调用们 } from "./settings-ui-kit";

let browser: Browser, 包: string;
beforeAll(async () => {
  包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import OrgTab from '@/app/(app)/settings/OrgTab';
    window.__act=(n)=>n==='通讯录概况'||n==='飞书表概况'?{ok:false,error:'不测'}:{ok:true};
    window.__render=(x)=>createRoot(document.getElementById('root')).render(<App><OrgTab value={{
      部门:[],成员:[],能改:x.能改!==false,是老板:true,线索不设配额:null,
      功能开关:{market_judge:false,scan_detect:true,repeat_sleep_assign:false,pending_claim_remind:false,pool_by_line:false,create_roles:false,paste_direct_write:false,paste_confirm_first:false,paste_autofill:true,paste_autoadvance:true,feishu_inbound:false,stop_clock:!!x.停表,receive_calendar:!!x.日历},
      规则开着:{按组织看客户:false,线索分配:false,字段权限:false,市场复核:true,超时自动转:true,主动放弃:false,无意义沟通拦:true,免打扰:true},字段权限:{},字段权限挡:null,改权限:{},线索分配:null}}/></App>);`);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 调的 = async (page: Page, 名: string) => (await 调用们(page)).filter(([n]) => n === 名).map(([, a]) => a[0]);
const 日历块 = (page: Page) => page.locator("#org\\.switch\\.receive_calendar");

it("总开关关着：接收日历打不开并写明先开按人停表；总开关在日历前面", async () => {
  const { page, errors } = await 开页(browser, 包, {});
  try {
    await page.getByTestId("org-feature-switches").waitFor();
    expect(await page.getByTestId("feat-switch-stop-clock").isChecked()).toBe(false);
    const 日历 = page.getByTestId("feat-switch-receive-calendar");
    expect(await 日历.isDisabled()).toBe(true);
    const 字 = await 日历块(page).innerText();
    expect(字).toContain("先打开「按人停表」才起作用");
    expect(字).toContain("现在打不开");
    const 序 = await page.locator("#org\\.switch\\.stop_clock, #org\\.switch\\.receive_calendar").evaluateAll((els) => els.map((e) => e.id));
    expect(序).toEqual(["org.switch.stop_clock", "org.switch.receive_calendar"]);
    expect(await 调的(page, "设停表总开关")).toEqual([]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("打开总开关先弹后果框，写明在途计时按各人设置算、已走分钟保留；取消不调、确认才调；之后日历才能点", async () => {
  const { page } = await 开页(browser, 包, {});
  try {
    const 开关 = page.getByTestId("feat-switch-stop-clock");
    await 开关.click();
    const 框 = page.getByRole("dialog", { name: "打开「按人停表」？" });
    await 框.waitFor();
    const 话 = await 框.innerText();
    expect(话).toContain("在途计时从此刻起按各人设置算，之前已走的分钟保留");
    await 框.getByRole("button", { name: /^取\s*消$/ }).click();
    await 框.waitFor({ state: "hidden" });
    expect(await 调的(page, "设停表总开关")).toEqual([]);
    await 开关.click();
    await page.getByRole("dialog", { name: "打开「按人停表」？" }).getByRole("button", { name: "确认打开" }).click();
    await expect.poll(() => 调的(page, "设停表总开关")).toEqual([true]);
    // 拨完以后页面刷新前先按拨的显示：开着，日历解锁、提示消失
    await expect.poll(() => page.getByTestId("feat-switch-stop-clock").isChecked()).toBe(true);
    expect(await page.getByTestId("feat-switch-receive-calendar").isDisabled()).toBe(false);
    expect(await 日历块(page).innerText()).not.toContain("现在打不开");
  } finally { await page.close(); }
});

it("总开关开着：关掉也先说后果；日历能直接打开", async () => {
  const { page } = await 开页(browser, 包, { 停表: true });
  try {
    expect(await page.getByTestId("feat-switch-receive-calendar").isDisabled()).toBe(false);
    await page.getByTestId("feat-switch-stop-clock").click();
    const 框 = page.getByRole("dialog", { name: "关掉「按人停表」？" });
    await 框.waitFor();
    expect(await 框.innerText()).toContain("接收日历也跟着不起作用");
    await 框.getByRole("button", { name: /^取\s*消$/ }).click();
    expect(await 调的(page, "设停表总开关")).toEqual([]);
  } finally { await page.close(); }
});

it("日历库里开着、总开关关着：标现在开着不起作用、能关；不能改的身份两个开关都灰", async () => {
  const a = await 开页(browser, 包, { 日历: true });
  try {
    expect(await a.page.getByTestId("feat-switch-receive-calendar").isDisabled()).toBe(false);
    expect(await 日历块(a.page).innerText()).toContain("现在开着不起作用，可以关掉");
  } finally { await a.page.close(); }
  const b = await 开页(browser, 包, { 能改: false });
  try {
    expect(await b.page.getByTestId("feat-switch-stop-clock").isDisabled()).toBe(true);
    expect(await b.page.getByTestId("feat-switch-receive-calendar").isDisabled()).toBe(true);
  } finally { await b.page.close(); }
});
