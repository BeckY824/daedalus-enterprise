/**
 * PR9 设置页按登录身份（P-界面-46，原型 st.role / st.lock / st.perm / st.find）和设置各页签的确认替换（P-界面-40，PR5a 组件）：
 *   - 各身份看到的页签、分组：系统管理员全有；销售管理、市场管理只有「我自己 / 带团队 / 全公司规则」，看不到团队成员、操作日志
 *   - 只读管理员：仍只有个人页签（P-全局-02 不放宽），顶上写明只读
 *   - 全公司规则：灰着写「只有总管理能改」，「找总管理开通」原地变「已发给 xx」
 *   - 搜一项：搜说明里没有的具体项（「分配」→ 线索配额），结果写明在哪个页签，回车直达
 *   - 确认项不确认不生效：设系统管理员（后果框）、字典停用（原地确认）
 *   - Windows 1024 / 1280 / 1366 + 超长名字不溢出
 * 认元素用 role 和文字，不认 antd 内部类名
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { chromium, type Browser, type Page } from "playwright";
import { 打包, 开页, 调用们 } from "./settings-ui-kit";

let browser: Browser, 页包: string, 卡包: string;
beforeAll(async () => {
  页包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import V from '@/app/(app)/settings/SettingsView';import {默认三态规则} from '@/lib/project/org-rules';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    window.__act=window.__act??((n)=>n==='设系统管理员'||n==='找总管理开通'?{ok:true}:(()=>{throw new Error('不测')})()); // 一页连续后别的段（开关总览、回收站、导入记录…）滚近了也会挂、会去读数据：只放行本文件要测的动作，其余抛错（各段的读取都有 catch → 读不到），别拿 {ok:true} 当列表
    window.__render=(p)=>createRoot(document.getElementById('root')).render(<App><V business={DEFAULT_BUSINESS} {...p} 客户回收={p.客户回收===true?{三态:默认三态规则,挡:p.只读?'只有系统管理员能改':null,占位词:null}:null}/></App>);`);
  卡包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import C from '@/app/(app)/settings/ProjectSettingsTab';
    window.__render=()=>createRoot(document.getElementById('root')).render(<App><C 成员={[]} value={{角色们:[{id:'r1',name:'技术负责人',active:true,用的人:2}],类别们:[],组织规则:null,企业选项:null,持有:{},提成比例:null,能改提成比例:false,挡:{字典:null,持有上限:null,节点时限:null,必填字段:null,阶段规则:null}}}/></App>);`);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 长名 = "欧阳上官慕容诸葛司马长孙宇文东方皇甫尉迟公孙轩辕令狐钟离";
const 人 = (id: string, name: string, extra: Record<string, unknown> = {}) => ({ id, name, email: id, title: "", role: "SALES", active: true, customerCount: 0, oppCount: 0, followCount: 0, ...extra });
const props = (身份: "系统管理员" | "只读管理员" | "成员", extra: Record<string, unknown> = {}) => ({
  users: 身份 !== "系统管理员" ? [] : [人("u1", "周宁", { 业务角色: ["director"] }), 人("u2", "李想", { 业务角色: ["director"], 系统管理员: { on: false, 有线: true } })],
  me: { id: "u1", name: "周宁", email: "u1", role: "SALES", title: "" },
  isAdmin: 身份 === "系统管理员", 只读: 身份 === "只读管理员", 只个人: 身份 !== "系统管理员", 身份, 企业版: true,
  我的角色: 身份 === "系统管理员" ? ["director"] : 身份 === "只读管理员" ? ["admin"] : ["sales_mgr"],
  logs: [], llm: { source: null, baseUrl: "", model: "", keyMasked: null, options: [] }, aiUsage: [], 机器: null,
  ...extra,
});
const 页签们 = async (page: Page) => (await page.getByRole("tab").allInnerTexts()).map((t) => t.split("\n")[0].trim());
// 12-07 单 2a：6 组一组一页，左栏只在当前组底下摆它的段。切组按钮 = 组名；各身份「看得到哪些段」要逐组点过去合起来看
const 组们表: [string, string][] = [["me", "我的"], ["people", "成员与部门"], ["lead", "线索分配"], ["project", "项目与公海"], ["biz", "业务与 AI"], ["data", "数据与记录"]];
const 切到组 = async (page: Page, key: string) => {
  await page.locator(`[data-set-group="${key}"] .set-nav-grp`).click();
  await page.locator(`[data-set-group="${key}"] .set-nav-grp[aria-current="true"]`).waitFor();
};
const 全页签 = async (page: Page) => {
  const 全: string[] = [];
  for (const [key] of 组们表) {
    if ((await page.locator(`[data-set-group="${key}"]`).count()) === 0) continue; // 这个身份在该组没有可见段，组就不列
    await 切到组(page, key);
    全.push(...(await 页签们(page)));
  }
  return 全;
};

it("各身份看到的页签：系统管理员全有、按「我要做什么」分组；销售管理只有个人几项、我能做什么、全公司规则", async () => {
  const a = await 开页(browser, 页包, props("系统管理员", { 客户回收: true }));
  try {
    await a.page.getByRole("tab", { name: /个人资料/ }).waitFor();
    const 有 = await 全页签(a.page);
    expect(有).toEqual(expect.arrayContaining(["个人资料", "我能做什么", "成员与部门", "公海与回收", "操作日志"]));
    expect(有).not.toContain("全公司规则"); // 并进「我能做什么」
    // 「线索分配」组的两段（线索配额、线索分配栏）要传各自的数据才挂，这份 props 没传，组就不列；其余 5 组都在
    for (const [, g] of 组们表.filter(([k]) => k !== "lead")) await a.page.getByRole("button", { name: g, exact: true }).waitFor();
    expect(a.errors).toEqual([]);
  } finally { await a.page.close(); }

  const b = await 开页(browser, 页包, props("成员"));
  try {
    await b.page.getByRole("tab", { name: /个人资料/ }).waitFor();
    expect(await 页签们(b.page)).toEqual(["个人资料", "登录与密码", "外观与快捷键", "我能做什么"]);
    await b.page.getByText("销售管理 · 灰掉的只能看", { exact: false }).waitFor();
    // 我能做什么：按身份列，进后台设置是「不能」
    await b.page.getByRole("tab", { name: /我能做什么/ }).click();
    const 表 = b.page.getByRole("region", { name: "我能做什么" });
    await 表.getByText("给下属设线索配额").waitFor();
    expect(await 表.getByRole("listitem").filter({ hasText: "进后台设置" }).getByLabel("不能").count()).toBe(1);
    expect(b.errors).toEqual([]);
  } finally { await b.page.close(); }
});

it("销售管理看日志（E-490 B）：只个人身份多「操作日志」「必填拦截记录」两栏，只看不导出；别的成员没有这两栏", async () => {
  const 日志 = [{ id: "l1", at: "2026-11-28T09:00:00.000Z", userName: "下属甲", action: "update", entity: "Project", summary: "改了项目甲", detail: null }];
  const 拦 = [{ id: "b1", at: "2026-11-28T09:30:00.000Z", 操作人: "下属甲", 项目: "项目甲", 节点: "线索·潜客培育", 拦法: "节点必填", 缺: "预算、决策人", 入口: "完成节点" }];
  const { page, errors } = await 开页(browser, 页包, props("成员", { 销管看日志: true, logs: 日志, 拦截记录: 拦 }), 1366, "?tab=audit");
  try {
    await page.getByText("改了项目甲").waitFor();
    // ?tab=audit 落在「数据与记录」组，这一组只有这两栏；其余个人栏、全公司规则在「我的」组
    expect(await 页签们(page)).toEqual(["操作日志", "必填拦截记录"]);
    await 切到组(page, "me");
    expect(await 页签们(page)).toEqual(["个人资料", "登录与密码", "外观与快捷键", "我能做什么"]);
    await 切到组(page, "data");
    await page.getByText("只显示你和你的下属的操作", { exact: false }).waitFor();
    await page.getByRole("tab", { name: /必填拦截记录/ }).click();
    await page.getByText("预算、决策人").waitFor();
    expect(await page.getByRole("button", { name: /导出/ }).count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
  const b = await 开页(browser, 页包, props("成员"));
  try {
    await b.page.getByRole("tab", { name: /个人资料/ }).waitFor();
    const 有 = await 全页签(b.page);
    expect(有).not.toContain("操作日志");
    expect(有).not.toContain("必填拦截记录");
  } finally { await b.page.close(); }
});

it("市场管理的「我能做什么」：查重撞上公海客户时领取是能、删客户是不能", async () => {
  const { page } = await 开页(browser, 页包, props("成员", { 我的角色: ["marketing_mgr"] }), 1366, "?tab=perm");
  try {
    const 表 = page.getByRole("region", { name: "我能做什么" });
    await 表.getByText("建线索、分配线索").waitFor();
    expect(await 表.getByRole("listitem").filter({ hasText: "查重撞上公海客户时领取" }).getByLabel("能", { exact: true }).count()).toBe(1);
    expect(await 表.getByRole("listitem").filter({ hasText: "建线索、分配线索" }).getByLabel("能", { exact: true }).count()).toBe(1);
  } finally { await page.close(); }
});

it("渠道运营的「我能做什么」：查重撞上公海客户时领取是能、进后台设置是不能", async () => {
  const { page } = await 开页(browser, 页包, props("成员", { 我的角色: ["channel_ops"] }), 1366, "?tab=perm");
  try {
    const 表 = page.getByRole("region", { name: "我能做什么" });
    await 表.getByText("成熟后转出给销售").waitFor();
    expect(await 表.getByRole("listitem").filter({ hasText: "查重撞上公海客户时领取" }).getByLabel("能", { exact: true }).count()).toBe(1);
    expect(await 表.getByRole("listitem").filter({ hasText: "进后台设置" }).getByLabel("不能").count()).toBe(1);
  } finally { await page.close(); }
});

it("市场管理单有一栏「线索分配」（客户 11-21 选 A）：只能暂停 / 允许，禁止的人那格灰着；别的后台设置页签照旧没有", async () => {
  const 行 = [
    { userId: "u9", name: "陈默", line: "内贸", 已分: 1, 配额: 10, 设的配额: 10, 加额: 0, 待补: 0, 另补: 0, 持有: 1, 参与: true, 参与状态: "允许", 能设配额: false, 能改参与: true, 参与可选: ["允许", "暂停"], 轮到: null },
    { userId: "u8", name: "林立", line: "外贸", 已分: 0, 配额: 10, 设的配额: 10, 加额: 0, 待补: 0, 另补: 0, 持有: 0, 参与: false, 参与状态: "禁止", 能设配额: false, 能改参与: false, 参与可选: [], 轮到: null },
  ];
  const { page, errors } = await 开页(browser, 页包, props("成员", { 我的角色: ["marketing_mgr"], 线索分配栏: { 行, 不限额: false } }), 1366, "?tab=assign");
  try {
    await page.getByTestId("org-lead-pause-only").waitFor();
    const 有 = await 页签们(page);
    expect(有).toContain("线索分配");
    for (const 没 of ["成员与部门", "谁能看什么", "阶段与推进", "公海与回收", "操作日志", "导入", "AI 与录音点评", "业务基础"]) expect(有).not.toContain(没);
    // 允许那一行只有允许 / 暂停两态，点暂停就调 设自动分配参与
    const 段 = page.getByTestId("org-lead-auto-u9");
    expect((await 段.locator(".ant-segmented-item").allInnerTexts()).map((t) => t.trim())).toEqual(["允许", "暂停"]);
    await 段.locator(".ant-segmented-item", { hasText: "暂停" }).click();
    await page.waitForFunction(() => ((window as unknown as { __calls?: [string][] }).__calls ?? []).some(([n]) => n === "设自动分配参与"));
    expect((await 调用们(page)).filter(([n]) => n === "设自动分配参与").map(([, a]) => a)).toEqual([["u9", "暂停"]]);
    // 禁止那一行：三态摆着、整格灰
    const 禁 = page.getByTestId("org-lead-auto-u8");
    expect(await 禁.evaluate((el) => el.className.includes("disabled"))).toBe(true);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("全公司规则：灰着写只有总管理能改；「找总管理开通」原地变成已发给谁", async () => {
  const { page, errors } = await 开页(browser, 页包, props("成员"), 1366, "?tab=rules");
  try {
    await page.evaluate(() => { (window as unknown as { __act: unknown }).__act = (n: string) => (n === "找总管理开通" ? { ok: true, 发给: ["周宁"] } : { ok: true }); });
    const 行 = page.getByRole("listitem").filter({ hasText: "客户回收天数" });
    // 「只有总管理能改」整块只写一条，不再每行重复（T-1100）
    const 块 = page.getByRole("region", { name: "全公司规则" });
    await 块.getByText("只有总管理能改").waitFor();
    expect(await 块.getByText("只有总管理能改").count()).toBe(1);
    await 行.getByRole("button", { name: "找总管理开通" }).click();
    await 行.getByRole("status").filter({ hasText: "已发给 周宁" }).waitFor();
    expect((await 调用们(page)).filter(([n]) => n === "找总管理开通").map(([, a]) => a)).toEqual([["recycle"]]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("只读管理员：仍只有个人页签（不扩大可见范围），顶上写明只读", async () => {
  const { page } = await 开页(browser, 页包, props("只读管理员"));
  try {
    await page.getByRole("note").filter({ hasText: "只读管理员" }).waitFor();
    expect(await 页签们(page)).toEqual(["个人资料", "登录与密码", "外观与快捷键", "我能做什么"]);
    await page.getByRole("tab", { name: /我能做什么/ }).click();
    expect(await page.getByRole("region", { name: "我能做什么" }).getByRole("listitem").filter({ hasText: "改任何数据" }).getByLabel("不能").count()).toBe(1);
  } finally { await page.close(); }
});

it("搜一项：「分配」搜到线索配额（写明在哪个页签），回车直达", async () => {
  const 行 = [{ userId: "u9", name: "陈默", line: "内贸", 已分: 1, 配额: 10, 设的配额: 10, 加额: 0, 持有: 1, 参与: true, 参与状态: "允许", 能设配额: true, 能改参与: false, 参与可选: [] }];
  const { page } = await 开页(browser, 页包, props("成员", { 线索配额: { 行, 不限额: false } }));
  try {
    const 搜 = page.getByRole("searchbox", { name: "搜索设置" });
    await 搜.fill("分配");
    await page.getByRole("tab", { name: /线索分配/ }).waitFor();
    expect(await page.getByRole("tab", { name: /个人资料/ }).count()).toBe(0);
    // 说明里没「分配」的（全公司规则）不该出来；说明里有的照常
    await 搜.fill("持有上限");
    await page.getByRole("tab", { name: /我能做什么/ }).filter({ hasText: "我能做什么 › 持有上限" }).waitFor();
    await 搜.press("Enter");
    await page.getByRole("tab", { name: /我能做什么/, selected: true }).waitFor();
    // 「全公司规则」并在「我能做什么」段下半（T-1089）：是带自己小标题的唯一同名 region
    await page.getByRole("region", { name: "全公司规则" }).waitFor();
  } finally { await page.close(); }
});

it("搜「教练」（系统管理员）：命中团队成员、AI 接入、业务配置（主管工作台开关别名「教练台」）、操作日志 4 栏（组织架构栏要整份组织数据，这里不挂）", async () => {
  const { page } = await 开页(browser, 页包, props("系统管理员"));
  try {
    const 搜 = page.getByRole("searchbox", { name: "搜索设置" });
    await 搜.fill("教练");
    await page.getByRole("tab", { name: /成员与部门/ }).filter({ hasText: "成员与部门 › 销售教练" }).waitFor();
    expect(await page.getByText("没有匹配的设置项").count()).toBe(0);
    const 命中们 = (await page.getByRole("tab").allInnerTexts()).map((t) => t.replace("\n", " "));
    expect(命中们).toEqual(["成员与部门 成员与部门 › 销售教练", "AI 与录音点评 AI 与录音点评 › 教练点评", "操作日志 操作日志 › 教练主题"]);
    await 搜.fill("销售教练");
    await page.getByRole("tab", { name: /成员与部门/ }).waitFor();
    await 搜.press("Enter");
    await page.getByRole("tab", { selected: true }).filter({ hasText: "成员与部门" }).waitFor();
  } finally { await page.close(); }
});

it("设系统管理员：先弹后果框；取消不提交，确认了才提交", async () => {
  const { page } = await 开页(browser, 页包, props("系统管理员"));
  try {
    // 一页连续、段懒挂载（12-07）：团队成员段离页顶远，点左栏「团队成员」滚过去并挂上它才有开关
    await 切到组(page, "people");
    await page.getByRole("tab", { name: /成员与部门/ }).click();
    await page.getByRole("switch", { name: "李想 系统管理员" }).waitFor();
    await page.getByRole("switch", { name: "李想 系统管理员" }).click();
    const 框 = page.getByRole("dialog", { name: "把「李想」设为系统管理员" });
    await 框.waitFor();
    expect(await 框.innerText()).toContain("后台设置、成员管理");
    await 框.getByRole("button", { name: /^取\s?消$/ }).click();
    await 框.waitFor({ state: "detached" });
    expect((await 调用们(page)).filter(([n]) => n === "设系统管理员")).toEqual([]);
    await page.getByRole("switch", { name: "李想 系统管理员" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "设为系统管理员" }).click();
    await page.getByRole("dialog").waitFor({ state: "detached" });
    expect((await 调用们(page)).filter(([n]) => n === "设系统管理员").map(([, a]) => a)).toEqual([["u2", true, true]]);
  } finally { await page.close(); }
});

it("字典停用：原地问一句；不点确认不停用", async () => {
  const { page } = await 开页(browser, 卡包, null);
  try {
    await page.getByRole("button", { name: /^停\s?用$/ }).first().click();
    await page.getByText("停用后不能再选；已经用着它的组员不变").waitFor();
    await page.waitForTimeout(300);
    expect((await 调用们(page)).filter(([n]) => n === "改组员角色")).toEqual([]);
    await page.getByRole("button", { name: /^停\s?用$/ }).last().click();
    await page.waitForFunction(() => ((window as unknown as { __calls?: [string][] }).__calls ?? []).some(([n]) => n === "改组员角色"));
    expect((await 调用们(page)).filter(([n]) => n === "改组员角色").map(([, a]) => a)).toEqual([["r1", { active: false }]]);
  } finally { await page.close(); }
});

it("Windows 1024 / 1280 / 1366 + 超长名字：页面不横滚，页签名、规则行、我能做什么不溢出", async () => {
  const 行 = [{ userId: "u9", name: 长名, line: "内贸", 已分: 1, 配额: 10, 设的配额: 10, 加额: 0, 持有: 1, 参与: true, 参与状态: "允许", 能设配额: true, 能改参与: false, 参与可选: [] }];
  for (const w of [1024, 1280, 1366]) {
    for (const tab of ["rules", "perm", "quota"]) {
      const { page } = await 开页(browser, 页包, props("成员", { me: { id: "u1", name: 长名, email: "u1", role: "SALES", title: "" }, 我的角色: ["sales_mgr", "marketing_mgr", "channel_ops"], 线索配额: { 行, 不限额: false } }), w, `?tab=${tab}`);
      try {
        // 一页连续（12-07）：没有 tabpanel，每栏是 section#<key>；?tab= 进页会强挂并滚到那段
        // 旧链接 ?tab=rules 落在「我能做什么」段（T-1089），量的是段里「全公司规则」那一块
        const 段 = tab === "rules" ? "perm" : tab;
        const 框 = tab === "rules" ? '#perm [aria-labelledby="set-rules-h"]' : `#${tab}`;
        await page.locator(`#${段} .set-sec-ph`).waitFor({ state: "detached" });
        expect(await page.locator(`${框} :is(li, table, .ant-card)`).count(), `${w} ${tab} 有内容`).toBeGreaterThan(0);
        // 线索配额那段是表格，不是列表
        await page.locator(`${框} :is(li, tr)`).first().evaluate((el) => el.scrollIntoView({ block: "center" }));
        await page.waitForTimeout(500);
        const r = await page.evaluate((k) => {
          const 体 = document.querySelector(k)!.getBoundingClientRect();
          const 超 = [...document.querySelectorAll(`${k} li, ${k} section, ${k} .ant-card`)].filter((el) => el.getBoundingClientRect().right > 体.right + 1).length;
          const 第一项 = document.querySelector(`${k} li, ${k} tr`);
          let 盖住 = false;
          if (第一项) { const b = 第一项.getBoundingClientRect(); const hit = document.elementFromPoint(b.left + 8, b.top + b.height / 2); 盖住 = !!hit && !第一项.contains(hit); }
          return { 横滚: document.documentElement.scrollWidth > window.innerWidth + 1, 超, 盖住 };
        }, 框);
        expect(r, `${w} ${tab}`).toEqual({ 横滚: false, 超: 0, 盖住: false });
      } finally { await page.close(); }
    }
  }
}, 90_000);

it("离开提示条：改了卡后点别组，提示条吸顶在视口内、焦点在第一个按钮；「去保存」滚到真正脏的那张卡", async () => {
  const { page } = await 开页(browser, 页包, props("系统管理员", { 客户回收: true }), 1280);
  try {
    await 切到组(page, "project");
    const 格 = page.getByRole("spinbutton", { name: "内贸客户进入沉睡待定的天数" });
    await 格.scrollIntoViewIfNeeded();
    await 格.fill("45");
    await 格.blur();
    await page.waitForFunction(() => document.querySelector("[data-dirty-key]") !== null);
    await page.locator('[data-set-group="me"] .set-nav-grp').click();
    const 条 = page.getByTestId("set-leave-guard");
    await 条.waitFor();
    const 框 = await 条.boundingBox();
    const 视 = page.viewportSize()!;
    expect(框 && 框.y >= 0 && 框.y + 框.height <= 视.height).toBe(true);
    expect(await page.evaluate(() => document.activeElement?.getAttribute("data-testid"))).toBe("set-leave-back");
    expect((await page.getByTestId("set-leave-back").innerText()).trim()).toBe("去保存");
    await page.getByTestId("set-leave-back").click();
    await 条.waitFor({ state: "detached" });
    expect(await page.evaluate(() => document.querySelector("[data-dirty-key]")?.contains(document.querySelector('input[aria-label="内贸客户进入沉睡待定的天数"]')))).toBe(true);
  } finally { await page.close(); }
}, 60_000);

/** 先在「项目与公海」改一个天数让页面有没存的改动 */
async function 弄脏(page: Page) {
  await 切到组(page, "project");
  const 格 = page.getByRole("spinbutton", { name: "内贸客户进入沉睡待定的天数" });
  await 格.scrollIntoViewIfNeeded();
  await 格.fill("45");
  await 格.blur();
  await page.waitForFunction(() => document.querySelector("[data-dirty-key]") !== null);
}

it("离开提示（单 2b）：有没存的改动时，?tab= 软导航切到别组也拦；留下 = 不切", async () => {
  const { page } = await 开页(browser, 页包, props("系统管理员", { 客户回收: true }), 1280);
  try {
    await 弄脏(page);
    await page.evaluate(() => history.pushState(null, "", "?tab=audit"));
    await page.getByTestId("set-leave-guard").waitFor();
    await page.getByTestId("set-leave-stay").click();
    await page.getByTestId("set-leave-guard").waitFor({ state: "detached" });
    expect(await page.locator('[data-set-group="project"] .set-nav-grp[aria-current="true"]').count()).toBe(1);
    await page.evaluate(() => history.pushState(null, "", "?tab=members"));
    await page.getByTestId("set-leave-drop").click();
    await page.locator('[data-set-group="people"] .set-nav-grp[aria-current="true"]').waitFor();
  } finally { await page.close(); }
}, 60_000);

it("离开提示（单 2b）：有没存的改动时，改地址栏 #锚点 指到别组的项也拦", async () => {
  const { page } = await 开页(browser, 页包, props("系统管理员", { 客户回收: true }), 1280);
  try {
    await 弄脏(page);
    await page.evaluate(() => { window.location.hash = "business.currency"; });
    await page.getByTestId("set-leave-guard").waitFor();
    expect(await page.locator('[data-set-group="project"] .set-nav-grp[aria-current="true"]').count()).toBe(1);
  } finally { await page.close(); }
}, 60_000);

it("离开提示（单 2b）：有没存的改动时点站内别的页面的链接（左栏同理）先拦；放弃并离开才去；没改动时不拦", async () => {
  const { page } = await 开页(browser, 页包, props("系统管理员", { 客户回收: true }), 1280);
  const 放链接 = () => page.evaluate(() => {
    const a = document.createElement("a");
    a.href = "/customers"; a.id = "fake-rail-link"; a.textContent = "客户";
    a.addEventListener("click", (e) => e.preventDefault()); // 只看有没有被设置页先拦：真跳转交给 router.push 的记录
    document.body.appendChild(a);
  });
  try {
    await 放链接();
    await page.locator("#fake-rail-link").click();
    expect(await page.getByTestId("set-leave-guard").count()).toBe(0); // 没改动不拦
    await 弄脏(page);
    await page.locator("#fake-rail-link").click();
    await page.getByTestId("set-leave-guard").waitFor();
    expect(await page.evaluate(() => (window as unknown as { __pushed?: string[] }).__pushed ?? [])).toEqual([]);
    await page.getByTestId("set-leave-drop").click();
    expect(await page.evaluate(() => (window as unknown as { __pushed?: string[] }).__pushed)).toEqual(["/customers"]);
  } finally { await page.close(); }
}, 60_000);

it("搜索框「只看开关」（单 2b）：没写词列出全部开关项，写了词只留开关；设置里不再有「开关总览」一栏", async () => {
  const { page } = await 开页(browser, 页包, props("系统管理员", { 客户回收: true }), 1280);
  try {
    await page.getByTestId("set-only-switch").click();
    expect(await page.getByTestId("set-only-switch").getAttribute("aria-checked")).toBe("true");
    const 全 = await page.locator("[data-set-hit]").evaluateAll((els) => els.map((e) => e.getAttribute("data-set-hit")));
    expect(全).toContain("appearance.theme");
    expect(全).toContain("recycle.switch"); // 组织规则开关在「组织架构」段，本例没给组织架构数据，不在可见段里；换同样是开关的「客户回收」
    expect(全).not.toContain("ai.key");
    expect(全).not.toContain("org.rule.switch"); // 不可见段（没给组织架构数据）的开关不列出
    await page.getByRole("searchbox", { name: "搜索设置" }).fill("教练");
    const 词后 = await page.locator("[data-set-hit]").evaluateAll((els) => els.map((e) => e.getAttribute("data-set-hit")));
    // 话术库开关（别名带「教练」）归「AI 与录音点评」段，系统管理员看得见（T-1089）
    expect(词后).toEqual(["ai.coach_review", "asr.switch", "business.coach_desk", "business.coach_desk_no_contact_on", "business.coach_desk_next_overdue_on", "business.coach_desk_node_stuck_on", "business.coach_desk_topic_no_reply_on", "business.coach_desk_blocker_over_on", "org.switch.script_library"]); // 02 主管工作台开关别名含「教练」，搜「教练」会多命中这六项；另有「录音点评（语音转文字）」开关，别名含「教练 销售教练」（开关表 coach_rec → asr.switch，设置页搜索认开关表登记的词），也命中
    await page.getByTestId("set-only-switch").click();
    expect(await page.getByRole("tab", { name: /开关总览/ }).count()).toBe(0);
  } finally { await page.close(); }
}, 60_000);

it("隐藏潜客培育（10.1 审后）：写「潜客培育」，「只看开关」下也能搜到它", async () => {
  const { page } = await 开页(browser, 页包, props("系统管理员", { 项目设置: { 角色们: [], 类别们: [], 组织规则: null, 企业选项: null, 持有: {}, 提成比例: null, 能改提成比例: false, 挡: { 字典: null, 持有上限: null, 节点时限: null, 必填字段: null, 阶段规则: null } } }), 1280);
  try {
    await page.getByTestId("set-only-switch").click();
    await page.getByRole("searchbox", { name: "搜索设置" }).fill("潜客培育");
    const 词后 = await page.locator("[data-set-hit]").evaluateAll((els) => els.map((e) => e.getAttribute("data-set-hit")));
    expect(词后).toContain("project.stage.hide_nurture");
  } finally { await page.close(); }
}, 60_000);

it("旧链接 ?tab=switches（单 2b 审后）：系统管理员打开「只看开关」按下；销售落回默认不按下", async () => {
  // 旧链接落在「线索分配」组（T-1089、T-1090），系统管理员在企业版里一定带组织架构数据
  const 管 = await 开页(browser, 页包, props("系统管理员", { 客户回收: true, 组织架构: 组织架构带开关 }), 1280, "?tab=switches");
  try {
    expect(await 管.page.getByTestId("set-only-switch").getAttribute("aria-checked")).toBe("true");
  } finally { await 管.page.close(); }
  const 销 = await 开页(browser, 页包, props("成员"), 1280, "?tab=switches");
  try {
    expect(await 销.page.getByTestId("set-only-switch").getAttribute("aria-checked")).toBe("false");
  } finally { await 销.page.close(); }
}, 60_000);

it("E-1026 审后必改：带 ?tab=project#project.dict_tabs 进页、项目模式开着：# 说了算，最后落在「业务与 AI」组（业务配置段），不被 ?tab= 的 project 跳回去", async () => {
  const 项目设置 = { 角色们: [{ id: "r1", name: "技术负责人", active: true, 用的人: 2 }], 类别们: [], 组织规则: null, 企业选项: null, 持有: {}, 提成比例: null, 能改提成比例: false, 挡: { 字典: null, 持有上限: null, 节点时限: null, 必填字段: null, 阶段规则: null } };
  const { page, errors } = await 开页(browser, 页包, props("系统管理员", { 项目设置 }), 1280, "?tab=project#project.dict_tabs");
  try {
    await page.locator('[data-set-group="biz"] .set-nav-grp[aria-current="true"]').waitFor();
    // 等两个 effect 都跑完再看：最后选中的仍是业务与 AI 组，项目组没亮
    await page.waitForTimeout(300);
    expect(await page.locator('[data-set-group="biz"] .set-nav-grp[aria-current="true"]').count()).toBe(1);
    expect(await page.locator('[data-set-group="project"] .set-nav-grp[aria-current="true"]').count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

// 1214A-p4（U-15 / T-0162）：目录只亮一处、段标题不重复、旧链接 ?tab=switches 滚到「功能开关」卡
it("U-15：左侧目录同时只有一处带底色；当前组名不铺底色、只加粗", async () => {
  for (const 宽 of [1280, 1440, 390]) {
    const { page, errors } = await 开页(browser, 页包, props("系统管理员", { 客户回收: true }), 宽);
    try {
      await page.getByRole("tab", { name: /个人资料/ }).waitFor();
      expect(await page.locator(".set-nav .set-nav-i.on").count(), `宽 ${宽}`).toBe(1);
      expect(await page.locator(".set-nav .set-nav-grp.on").count()).toBe(0);
      expect(await page.locator('.set-nav .set-nav-grp[aria-current="true"]').count()).toBe(1);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
}, 60_000);

it("U-15：「我能做什么」段里标题只出现一次（外层 h2），不再在卡里写第二遍", async () => {
  const { page, errors } = await 开页(browser, 页包, props("成员"), 1280, "?tab=perm");
  try {
    const 段 = page.locator('[data-set-sec="perm"]');
    await 段.waitFor();
    expect(await 段.getByText("我能做什么", { exact: true }).count()).toBe(1);
    // 下半并进了「全公司规则」（T-1089）：它的小标题也只写一次；两块各一条副说明，卡里不再写加粗标题
    expect(await 段.getByText("全公司规则", { exact: true }).count()).toBe(1);
    expect(await 段.locator(".set-id-who").count()).toBe(2);
    expect(await 段.locator(".set-id-h b").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

const 组织架构带开关 = {
  部门: [], 成员: [], 新建限角色待拦ids: [], 能改: true, 是老板: true, 线索不设配额: null,
  功能开关: { market_judge: false, scan_detect: true, repeat_sleep_assign: false, pending_claim_remind: false, pool_by_line: false, create_roles: false },
  规则开着: { 按组织看客户: false, 线索分配: false, 字段权限: false, 市场复核: true, 超时自动转: true, 主动放弃: false, 无意义沟通拦: true, 免打扰: true }, 字段权限: {}, 字段权限挡: null, 改权限: {}, 线索分配: null,
};
it("T-0162：旧链接 ?tab=switches（系统管理员）：滚到「功能开关」里第一个开关，在屏内、「只看开关」按下", async () => {
  const { page, errors } = await 开页(browser, 页包, props("系统管理员", { 客户回收: true, 组织架构: 组织架构带开关 }), 1280, "?tab=switches");
  try {
    const 行 = page.locator('[data-set-id="org.switch.market_judge"]').first();
    await 行.waitFor();
    await expect.poll(async () => { const b = await 行.boundingBox(); return !!b && b.y >= 0 && b.y + b.height <= 800; }, { timeout: 5000 }).toBe(true);
    expect(await page.getByTestId("set-only-switch").getAttribute("aria-checked")).toBe("true"); // 只看开关筛选打开时目录不摆组，所以不查组高亮
    expect(errors.filter((e) => !e.includes("不测"))).toEqual([]); // 成员与部门段挂上后会去问通讯录概况，夹具里这类动作统一抛「不测」
  } finally { await page.close(); }
}, 60_000);
