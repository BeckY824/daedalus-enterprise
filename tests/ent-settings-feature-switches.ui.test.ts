/**
 * 设置 · 功能开关卡（组织架构栏，12-09 补回）：市场判定、扫库检测、重复咨询沉睡分配、待认领提醒
 * 这四个单键开关原来只在「开关总览」里有入口，单 2b 删总览后设置页里找不到；补在 OrgTab「组织规则」下面。
 *   - 四个开关都在、值跟着服务端给的开关现状
 *   - 市场判定：打开先弹后果框（取消不调、确认才调 设市场判定(true)）；关掉一步完成（关不问）
 *   - 扫库检测：只多一个入口的，一步完成不弹框
 *   - 重复咨询沉睡分配：线索分配规则关着、本开关关着时打不开；开着的能关
 *   - 不能改的身份（能改 = false）：四个开关都是灰的；没给 功能开关（别的身份 / 团队版）整张卡不出
 *   - 注册表：搜「市场判定」搜得到，且锚在页面上
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { chromium, type Browser, type Page } from "playwright";
import { 打包, 开页, 调用们 } from "./settings-ui-kit";
import { 搜设置 } from "@/lib/enterprise/settings-registry";

let browser: Browser, 包: string;
beforeAll(async () => {
  包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import OrgTab from '@/app/(app)/settings/OrgTab';
    window.__act=(n)=>n==='通讯录概况'||n==='飞书表概况'?{ok:false,error:'不测'}:{ok:true};
    window.__render=(x)=>createRoot(document.getElementById('root')).render(<App><OrgTab value={{
      部门:[],成员:x.成员||[],新建限角色待拦ids:x.待拦,能改:x.能改!==false,是老板:true,线索不设配额:null,
      功能开关:x.没给?undefined:{market_judge:!!x.判,scan_detect:x.扫!==false,repeat_sleep_assign:!!x.沉睡,pending_claim_remind:!!x.待,pool_by_line:!!x.公海线,create_roles:!!x.建限,paste_direct_write:!!x.直写,paste_confirm_first:!!x.确认,paste_autofill:x.填入!==false,paste_autoadvance:x.推进!==false,feishu_inbound:!!x.飞书},直写授权未含:!!x.授权未含,
      规则开着:{按组织看客户:false,线索分配:!!x.分配,字段权限:false,市场复核:true,超时自动转:true,主动放弃:false,无意义沟通拦:true,免打扰:true},字段权限:{},字段权限挡:null,改权限:{},线索分配:null}}/></App>);`);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 调的 = async (page: Page, 名: string) => (await 调用们(page)).filter(([n]) => n === 名).map(([, a]) => a[0]);

it("四个开关都在设置页里，值跟着服务端", async () => {
  const { page, errors } = await 开页(browser, 包, { 判: true, 扫: false, 沉睡: false, 待: true });
  try {
    await page.getByTestId("org-feature-switches").waitFor();
    expect(await page.getByTestId("feat-switch-market-judge").isChecked()).toBe(true);
    expect(await page.getByTestId("feat-switch-scan-detect").isChecked()).toBe(false);
    expect(await page.getByTestId("feat-switch-repeat-sleep").isChecked()).toBe(false);
    expect(await page.getByTestId("feat-switch-pending-claim").isChecked()).toBe(true);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("市场判定：打开先弹后果框，取消不调、确认才调；关掉一步完成", async () => {
  const { page } = await 开页(browser, 包, { 判: false });
  try {
    const 开关 = page.getByRole("switch", { name: "市场建线索按去向记合格 / 不合格（MQL）" });
    await 开关.click();
    const 框 = page.getByRole("dialog", { name: "打开「市场建线索按去向记合格 / 不合格（MQL）」？" });
    await 框.waitFor();
    expect(await 框.innerText()).toContain("之前建的线索不回溯");
    await 框.getByRole("button", { name: /^取\s*消$/ }).click();
    await 框.waitFor({ state: "hidden" });
    expect(await 调的(page, "设市场判定")).toEqual([]);
    await 开关.click();
    await page.getByRole("dialog", { name: "打开「市场建线索按去向记合格 / 不合格（MQL）」？" }).getByRole("button", { name: "确认打开" }).click();
    await expect.poll(() => 调的(page, "设市场判定")).toEqual([true]);
  } finally { await page.close(); }
  const b = await 开页(browser, 包, { 判: true });
  try {
    await b.page.getByTestId("feat-switch-market-judge").click();
    await expect.poll(() => 调的(b.page, "设市场判定")).toEqual([false]);
    expect(await b.page.getByRole("dialog").count()).toBe(0);
  } finally { await b.page.close(); }
});

it("扫库检测、待认领提醒：扫库一步完成；待认领打开先弹框", async () => {
  const { page } = await 开页(browser, 包, { 扫: true, 待: false });
  try {
    await page.getByTestId("feat-switch-scan-detect").click();
    await expect.poll(() => 调的(page, "设扫库检测")).toEqual([false]);
    expect(await page.getByRole("dialog").count()).toBe(0);
    await page.getByTestId("feat-switch-pending-claim").click();
    const 框 = page.getByRole("dialog", { name: "打开「待认领提醒」？" });
    await 框.waitFor();
    await 框.getByRole("button", { name: "确认打开" }).click();
    await expect.poll(() => 调的(page, "设待认领提醒")).toEqual([true]);
  } finally { await page.close(); }
});

it("重复咨询沉睡分配：线索分配规则关着、本开关关着时打不开；开着的能关；规则开着能打开", async () => {
  const a = await 开页(browser, 包, { 沉睡: false, 分配: false, 填入: false, 推进: false });
  try {
    expect(await a.page.getByTestId("feat-switch-repeat-sleep").isDisabled()).toBe(true);
    expect(await a.page.getByTestId("org-feature-switches").innerText()).not.toContain("不起作用");
  } finally { await a.page.close(); }
  const b = await 开页(browser, 包, { 沉睡: true, 分配: false });
  try {
    // 父关着、自己开着：说清不起作用、可以关掉（旧开关总览同款话）
    expect(await b.page.getByTestId("org-feature-switches").innerText()).toContain("现在开着不起作用，可以关掉");
    await b.page.getByTestId("feat-switch-repeat-sleep").click();
    await expect.poll(() => 调的(b.page, "设重复咨询沉睡自动分配")).toEqual([false]);
  } finally { await b.page.close(); }
  const c = await 开页(browser, 包, { 沉睡: false, 分配: true });
  try {
    await c.page.getByTestId("feat-switch-repeat-sleep").click();
    await c.page.getByRole("dialog", { name: "打开「重复咨询遇沉睡客户自动分配」？" }).getByRole("button", { name: "确认打开" }).click();
    await expect.poll(() => 调的(c.page, "设重复咨询沉睡自动分配")).toEqual([true]);
  } finally { await c.page.close(); }
});

it("不能改的身份四个开关都灰；没给功能开关整张卡不出", async () => {
  const a = await 开页(browser, 包, { 能改: false });
  try {
    for (const id of ["market-judge", "scan-detect", "repeat-sleep", "pending-claim", "pool-by-line"]) expect(await a.page.getByTestId(`feat-switch-${id}`).isDisabled()).toBe(true);
  } finally { await a.page.close(); }
  const b = await 开页(browser, 包, { 没给: true });
  try { expect(await b.page.getByTestId("org-feature-switches").count()).toBe(0); } finally { await b.page.close(); }
});

/** 搜索按页面上在场的段过滤；T-1089 / T-1090 起开关和组织规则分在「线索分配」「回收」两段（settings-groups.ts），不再是 org；T-1106 起没有明细的开关搬到「功能开关」页 */
const 在场 = new Set(["lead", "recycle", "switches"]);

it("搜「市场判定」搜得到功能开关，且跳到的锚在页面上", async () => {
  const 项们 = 搜设置("市场判定", 在场, { 企业版: true });
  const 中 = 项们.find((x) => x.项.id === "org.switch.market_judge");
  expect(中).toBeTruthy();
  for (const 词 of ["扫库", "重复咨询", "待认领"]) expect(搜设置(词, 在场, { 企业版: true }).some((x) => x.项.id.startsWith("org.switch.")), 词).toBe(true);
  const { page } = await 开页(browser, 包, {});
  try {
    for (const 锚 of ["market_judge", "scan_detect", "repeat_sleep", "pending_claim", "pool_by_line"]) expect(await page.locator(`[data-set-id="org.switch.${锚}"]`).count(), 锚).toBe(1);
  } finally { await page.close(); }
});

it("12-09 3703：开关行外层带与搜索结果一致的 id；每条组织规则（含「免打扰」）搜得到、锚在页面上", async () => {
  expect(搜设置("免打扰", 在场, { 企业版: true }).some((x) => x.项.id === "org.rule.quiet_hours")).toBe(true);
  const { page } = await 开页(browser, 包, {});
  try {
    for (const 锚 of ["market_judge", "scan_detect", "repeat_sleep", "pending_claim"]) {
      expect(await page.locator(`[id="org.switch.${锚}"] [data-set-id="org.switch.${锚}"]`).count(), 锚).toBe(1);
    }
    // 每条规则的外层 div 带 org.rule.<末段>，注册表里都有同 id 的项
    for (const 后缀 of ["org_scope", "lead_assign", "field_perm", "market_review", "reply_overdue", "quiet_hours", "weekend_clock", "share_confirm", "return_judge", "lead_giveup", "block_meaningless"]) {
      expect(await page.locator(`.org-rule[data-set-id="org.rule.${后缀}"]`).count(), 后缀).toBe(1);
    }
  } finally { await page.close(); }
});

it("粘贴聊天 4 项 + 飞书入站：五个开关各点一次，写同一个键；系统管理员可改", async () => {
  // 直写打开、写前确认打开、飞书打开会弹后果框（确认才调）；自动填入 / 自动推进关掉是「关不问」或先问，统一按「有框就确认」处理
  const 键们: [string, string][] = [["paste-direct-write", "paste_direct_write"], ["paste-confirm-first", "paste_confirm_first"], ["paste-autofill", "paste_autofill"], ["paste-autoadvance", "paste_autoadvance"], ["feishu-inbound", "feishu_inbound"]];
  for (const [id, 键] of 键们) {
    // 直写开着，自动填入 / 自动推进的父才开着；其余起始全关，点一下 = 打开
    const { page, errors } = await 开页(browser, 包, { 直写: 键 !== "paste_direct_write", 确认: false, 填入: false, 推进: false, 飞书: false });
    try {
      const sw = page.getByTestId(`feat-switch-${id}`);
      expect(await sw.isDisabled(), 键).toBe(false);
      const 起 = await sw.isChecked();
      await sw.click();
      const 框 = page.getByRole("dialog");
      if (await 框.count()) await 框.getByRole("button", { name: /确认/ }).click();
      await expect.poll(async () => (await 调用们(page)).filter(([n]) => n === "设粘贴开关").map(([, a]) => a)).toEqual([[键, !起]]);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

it("粘贴直写：库里开着但授权未含 = 显示关并标「授权未含」，不是「开」", async () => {
  const { page } = await 开页(browser, 包, { 直写: false, 授权未含: true });
  try {
    expect(await page.getByTestId("feat-switch-paste-direct-write").isChecked()).toBe(false);
    expect(await page.getByTestId("feat-switch-paste-license-note").innerText()).toContain("授权未含");
  } finally { await page.close(); }
  const b = await 开页(browser, 包, { 直写: true });
  try {
    expect(await b.page.getByTestId("feat-switch-paste-direct-write").isChecked()).toBe(true);
    expect(await b.page.getByTestId("feat-switch-paste-license-note").count()).toBe(0);
  } finally { await b.page.close(); }
});

it("直写关着：自动填入 / 自动推进关着的打不开并提示；开着的能关、标不起作用", async () => {
  const a = await 开页(browser, 包, { 直写: false, 填入: false, 推进: false });
  try {
    for (const id of ["paste-autofill", "paste-autoadvance"]) expect(await a.page.getByTestId(`feat-switch-${id}`).isDisabled(), id).toBe(true);
    const 字 = await a.page.getByTestId("org-feature-switches").innerText();
    expect(字).toContain("先打开「粘贴聊天自动写跟进」才起作用");
    expect(字).toContain("现在打不开");
  } finally { await a.page.close(); }
  const b = await 开页(browser, 包, { 直写: false, 填入: true, 推进: true });
  try {
    expect(await b.page.getByTestId("feat-switch-paste-autofill").isDisabled()).toBe(false);
    expect(await b.page.getByTestId("org-feature-switches").innerText()).toContain("现在开着不起作用，可以关掉");
  } finally { await b.page.close(); }
  const c = await 开页(browser, 包, { 直写: true, 填入: false, 推进: false });
  try { expect(await c.page.getByTestId("feat-switch-paste-autofill").isDisabled()).toBe(false); } finally { await c.page.close(); }
});

it("公海按业务线：值跟着服务端；打开先弹后果框、确认才调 设公海按业务线(true)；关着的取消不调；开着的关掉一步完成", async () => {
  const a = await 开页(browser, 包, { 公海线: false });
  try {
    expect(await a.page.getByTestId("feat-switch-pool-by-line").isChecked()).toBe(false);
    await a.page.getByTestId("feat-switch-pool-by-line").click();
    const 框 = a.page.getByRole("dialog", { name: "打开「公海按业务线」？" });
    await 框.waitFor();
    await 框.getByRole("button", { name: /^取\s*消$/ }).click();
    await 框.waitFor({ state: "hidden" });
    expect(await 调的(a.page, "设公海按业务线")).toEqual([]);
    await a.page.getByTestId("feat-switch-pool-by-line").click();
    await a.page.getByRole("dialog", { name: "打开「公海按业务线」？" }).getByRole("button", { name: "确认打开" }).click();
    await expect.poll(() => 调的(a.page, "设公海按业务线")).toEqual([true]);
  } finally { await a.page.close(); }
  const b = await 开页(browser, 包, { 公海线: true });
  try {
    expect(await b.page.getByTestId("feat-switch-pool-by-line").isChecked()).toBe(true);
    await b.page.getByTestId("feat-switch-pool-by-line").click();
    await expect.poll(() => 调的(b.page, "设公海按业务线")).toEqual([false]);
  } finally { await b.page.close(); }
});

it("新建客户限角色（1212A-71）：开关旁写「打开后会有 N 位在用成员不能新建」，点开是名单；打开先弹后果框、确认才调 设新建限角色(true)", async () => {
  const 成员 = [
    { id: "m1", name: "甲", deptId: null, bizRole: "sales_mgr", line: null, managerId: null, dottedManagerId: null },
    { id: "m2", name: "乙", deptId: null, bizRole: "marketing_mgr", line: null, managerId: null, dottedManagerId: null },
    { id: "m3", name: "丙", deptId: null, bizRole: "sales", line: null, managerId: null, dottedManagerId: null },
  ];
  const a = await 开页(browser, 包, { 建限: false, 成员, 待拦: ["m1", "m2"] });
  try {
    expect(await a.page.getByTestId("create-roles-blocked-count").innerText()).toBe("打开后会有 2 位在用成员不能新建");
    await a.page.getByTestId("create-roles-blocked-list").locator("summary").click();
    const 名单 = await a.page.getByTestId("create-roles-blocked-list").innerText();
    expect(名单).toContain("甲（销售管理）");
    expect(名单).toContain("乙（市场管理）");
    expect(名单).not.toContain("丙");
    expect(await a.page.getByTestId("feat-switch-create-roles").isChecked()).toBe(false);
    await a.page.getByTestId("feat-switch-create-roles").click();
    await a.page.getByRole("dialog", { name: "打开「新建客户、线索限销售和运营」？" }).getByRole("button", { name: "确认打开" }).click();
    await expect.poll(() => 调的(a.page, "设新建限角色")).toEqual([true]);
  } finally { await a.page.close(); }
  const b = await 开页(browser, 包, { 建限: true, 成员, 待拦: [] });
  try {
    expect(await b.page.getByTestId("create-roles-blocked-count").innerText()).toBe("现在有 0 位在用成员不能新建");
    expect(await b.page.getByTestId("create-roles-blocked-list").count()).toBe(0);
    await b.page.getByTestId("feat-switch-create-roles").click();
    await expect.poll(() => 调的(b.page, "设新建限角色")).toEqual([false]);
  } finally { await b.page.close(); }
});
